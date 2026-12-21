import type { TimelineEditorItem, TimelineEditorTimeRange } from "./types";

type TimelineEditorTimedItem = Pick<TimelineEditorItem<unknown>, "id" | "startMs" | "durationMs">;

/**
 * Immutable temporal index over one track's items.
 *
 * Items are sorted by start time and arranged as an implicit balanced search tree where every
 * node stores the maximum end time of its subtree, so range queries visit `O(log n + k)` nodes
 * even when long items overlap many short ones. Indexes are a pure function of the item array
 * and are cached by array identity: an edit that keeps a track's `items` array reuses its index.
 */
export type TimelineEditorTrackTimeIndex<TItem extends TimelineEditorTimedItem> = {
  readonly items: readonly TItem[];
  /** Positions in `items`, sorted by `startMs` (ties keep array order). */
  readonly order: Int32Array;
  readonly starts: Float64Array;
  readonly ends: Float64Array;
  /** Maximum end time of the implicit subtree rooted at each sorted position. */
  readonly subtreeMaxEnds: Float64Array;
  readonly positionById: ReadonlyMap<string, number>;
};

export type TimelineEditorTrackTimeIndexQueryStats = {
  visitedNodes: number;
};

const trackTimeIndexCache = new WeakMap<
  readonly TimelineEditorTimedItem[],
  TimelineEditorTrackTimeIndex<TimelineEditorTimedItem>
>();

export function createTimelineEditorTrackTimeIndex<TItem extends TimelineEditorTimedItem>(
  items: readonly TItem[],
): TimelineEditorTrackTimeIndex<TItem> {
  const count = items.length;
  const positions: number[] = [];
  let sorted = true;

  for (let position = 0; position < count; position += 1) {
    positions.push(position);
    sorted &&= position === 0 || items[position - 1]!.startMs <= items[position]!.startMs;
  }

  // Normalized tracks are already in start order; only sort when they are not.
  if (!sorted) {
    positions.sort((left, right) => items[left]!.startMs - items[right]!.startMs || left - right);
  }

  const order = Int32Array.from(positions);
  const starts = new Float64Array(count);
  const ends = new Float64Array(count);
  const positionById = new Map<string, number>();

  for (let rank = 0; rank < count; rank += 1) {
    const item = items[order[rank]!]!;
    starts[rank] = item.startMs;
    ends[rank] = item.startMs + item.durationMs;
  }

  for (let position = 0; position < count; position += 1) {
    positionById.set(items[position]!.id, position);
  }

  const subtreeMaxEnds = new Float64Array(count);
  fillSubtreeMaxEnds(ends, subtreeMaxEnds, 0, count);

  return { items, order, starts, ends, subtreeMaxEnds, positionById };
}

/** Returns the cached index for an item array, building it once per array identity. */
export function getTimelineEditorTrackTimeIndex<TItem extends TimelineEditorTimedItem>(
  items: readonly TItem[],
): TimelineEditorTrackTimeIndex<TItem> {
  const cached = trackTimeIndexCache.get(items);

  if (cached) {
    return cached as TimelineEditorTrackTimeIndex<TItem>;
  }

  const index = createTimelineEditorTrackTimeIndex(items);
  trackTimeIndexCache.set(items, index as TimelineEditorTrackTimeIndex<TimelineEditorTimedItem>);

  return index;
}

/**
 * Returns the items that intersect `range` (inclusive on both ends, matching
 * `item.startMs <= range.endMs && itemEnd >= range.startMs`) plus any `pinnedIds` that belong
 * to the track, in the track's original item order.
 */
export function queryTimelineEditorTrackTimeIndex<TItem extends TimelineEditorTimedItem>(
  index: TimelineEditorTrackTimeIndex<TItem>,
  range: TimelineEditorTimeRange,
  pinnedIds?: ReadonlySet<string>,
  stats?: TimelineEditorTrackTimeIndexQueryStats,
): TItem[] {
  const { items } = index;
  const positions: number[] = [];
  collectIntersecting(
    index.starts,
    index.ends,
    index.subtreeMaxEnds,
    index.order,
    range.startMs,
    range.endMs,
    0,
    index.order.length,
    positions,
    stats,
  );

  // Pinned items inside the range were already collected above.
  const addPinned = (position: number) => {
    const item = items[position]!;

    if (item.startMs > range.endMs || item.startMs + item.durationMs < range.startMs) {
      positions.push(position);
    }
  };

  if (pinnedIds && pinnedIds.size > 0) {
    if (pinnedIds.size <= items.length) {
      for (const id of pinnedIds) {
        const position = index.positionById.get(id);

        if (position !== undefined) {
          addPinned(position);
        }
      }
    } else {
      for (let position = 0; position < items.length; position += 1) {
        if (pinnedIds.has(items[position]!.id)) {
          addPinned(position);
        }
      }
    }
  }

  // Tracks are usually stored in start order, so the collected positions are often sorted.
  for (let index = 1; index < positions.length; index += 1) {
    if (positions[index - 1]! > positions[index]!) {
      positions.sort((left, right) => left - right);
      break;
    }
  }

  return positions.map((position) => items[position]!);
}

function fillSubtreeMaxEnds(
  ends: Float64Array,
  subtreeMaxEnds: Float64Array,
  low: number,
  high: number,
): number {
  if (low >= high) {
    return Number.NEGATIVE_INFINITY;
  }

  const middle = (low + high) >>> 1;
  const maxEnd = Math.max(
    ends[middle]!,
    fillSubtreeMaxEnds(ends, subtreeMaxEnds, low, middle),
    fillSubtreeMaxEnds(ends, subtreeMaxEnds, middle + 1, high),
  );
  subtreeMaxEnds[middle] = maxEnd;

  return maxEnd;
}

function collectIntersecting(
  starts: Float64Array,
  ends: Float64Array,
  subtreeMaxEnds: Float64Array,
  order: Int32Array,
  startMs: number,
  endMs: number,
  low: number,
  high: number,
  positions: number[],
  stats: TimelineEditorTrackTimeIndexQueryStats | undefined,
) {
  // Recurse into left subtrees and loop over right subtrees.
  while (low < high) {
    const middle = (low + high) >>> 1;

    if (stats) {
      stats.visitedNodes += 1;
    }

    // Nothing in this subtree ends at or after the range start.
    if (subtreeMaxEnds[middle]! < startMs) {
      return;
    }

    if (low < middle) {
      collectIntersecting(
        starts,
        ends,
        subtreeMaxEnds,
        order,
        startMs,
        endMs,
        low,
        middle,
        positions,
        stats,
      );
    }

    // Starts are sorted, so this node and its right subtree begin after the range.
    if (starts[middle]! > endMs) {
      return;
    }

    if (ends[middle]! >= startMs) {
      positions.push(order[middle]!);
    }

    low = middle + 1;
  }
}
