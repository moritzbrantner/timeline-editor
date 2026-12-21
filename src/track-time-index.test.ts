import { describe, expect, test } from "vitest";

import { createTimelineEditorDocumentIndex } from "./document-index";
import {
  applyTimelineEditorCommandWithHistory,
  createTimelineEditorHistory,
  redoTimelineEditorHistory,
  undoTimelineEditorHistory,
} from "./history";
import {
  duplicateTimelineEditorItem,
  getTimelineEditorTrackTimeIndex,
  groupTimelineEditorItems,
  insertTimelineEditorItem,
  moveTimelineEditorItem,
  queryTimelineEditorTrackTimeIndex,
  removeTimelineEditorItem,
  resizeTimelineEditorItem,
  rippleMoveTimelineEditorItems,
  splitTimelineEditorItem,
  type TimelineEditorDocument,
  type TimelineEditorItem,
  type TimelineEditorTrack,
} from "./core";

type Range = { startMs: number; endMs: number };

function linearQuery(
  items: readonly TimelineEditorItem[],
  range: Range,
  pinned = new Set<string>(),
) {
  return items.filter(
    (item) =>
      pinned.has(item.id) ||
      (item.startMs <= range.endMs && item.startMs + item.durationMs >= range.startMs),
  );
}

function createRandom(seed: number) {
  let state = seed >>> 0;

  return () => {
    state = (state * 1_664_525 + 1_013_904_223) >>> 0;
    return state / 2 ** 32;
  };
}

function createRandomItems(count: number, seed: number): TimelineEditorItem[] {
  const random = createRandom(seed);

  return Array.from({ length: count }, (_, index) => {
    const long = random() < 0.05;

    return {
      id: `item-${index}`,
      trackId: "track",
      label: `Item ${index}`,
      // Unsorted, with ties, zero-length, and long items that overlap many short ones.
      startMs: Math.floor(random() * 50) * 200,
      durationMs: long ? 4_000 + Math.floor(random() * 6_000) : Math.floor(random() * 4) * 100,
    };
  });
}

function expectIndexMatchesLinearScan(items: readonly TimelineEditorItem[], seed: number) {
  const index = getTimelineEditorTrackTimeIndex(items);
  const random = createRandom(seed);

  for (let query = 0; query < 200; query += 1) {
    const startMs = Math.floor(random() * 12_000) - 1_000;
    const range = { startMs, endMs: startMs + Math.floor(random() * 3_000) };

    expect(queryTimelineEditorTrackTimeIndex(index, range).map((item) => item.id)).toEqual(
      linearQuery(items, range).map((item) => item.id),
    );
  }
}

function createDocument(): TimelineEditorDocument {
  return {
    durationMs: 60_000,
    tracks: Array.from({ length: 3 }, (_, trackIndex) => ({
      id: `track-${trackIndex}`,
      label: `Track ${trackIndex}`,
      items: Array.from({ length: 20 }, (_, itemIndex) => ({
        id: `track-${trackIndex}-item-${itemIndex}`,
        trackId: `track-${trackIndex}`,
        label: `Item ${itemIndex}`,
        startMs: itemIndex * 2_000,
        durationMs: 1_000,
      })),
    })),
  };
}

describe("timeline track time index", () => {
  test("matches a linear scan for unsorted, overlapping, and degenerate items", () => {
    for (const seed of [1, 2, 3, 4]) {
      expectIndexMatchesLinearScan(createRandomItems(500, seed), seed + 100);
    }

    expectIndexMatchesLinearScan([], 1);
    expectIndexMatchesLinearScan(createRandomItems(1, 9), 9);
  });

  test("adds pinned items outside the range in track order", () => {
    const items = createRandomItems(200, 5);
    const range = { startMs: 2_000, endMs: 2_500 };
    const pinned = new Set(["item-199", "item-0", "not-in-track"]);

    expect(
      queryTimelineEditorTrackTimeIndex(getTimelineEditorTrackTimeIndex(items), range, pinned).map(
        (item) => item.id,
      ),
    ).toEqual(linearQuery(items, range, pinned).map((item) => item.id));

    const manyPinned = new Set(items.map((item) => item.id).concat(["a", "b"]));
    expect(
      queryTimelineEditorTrackTimeIndex(getTimelineEditorTrackTimeIndex(items), range, manyPinned),
    ).toEqual(items);
  });

  test("caches indexes by item array identity", () => {
    const items = createRandomItems(10, 1);

    expect(getTimelineEditorTrackTimeIndex(items)).toBe(getTimelineEditorTrackTimeIndex(items));
    expect(getTimelineEditorTrackTimeIndex([...items])).not.toBe(
      getTimelineEditorTrackTimeIndex(items),
    );
  });

  test("editing one track keeps the other tracks' indexes and stays deterministic", () => {
    const document = createDocument();
    const options = { durationMs: document.durationMs };
    const edits: Array<
      [string, (tracks: TimelineEditorTrack[]) => TimelineEditorTrack[], string[]]
    > = [
      [
        "add",
        (tracks) =>
          insertTimelineEditorItem(
            tracks,
            { id: "added", trackId: "track-1", label: "Added", startMs: 1_200, durationMs: 500 },
            options,
          ),
        ["track-1"],
      ],
      ["delete", (tracks) => removeTimelineEditorItem(tracks, "track-1-item-3"), ["track-1"]],
      [
        "move",
        (tracks) =>
          moveTimelineEditorItem(tracks, { itemId: "track-1-item-4", startMs: 9_100 }, options),
        ["track-1"],
      ],
      [
        "move across tracks",
        (tracks) =>
          moveTimelineEditorItem(
            tracks,
            { itemId: "track-1-item-5", trackId: "track-2", startMs: 41_000 },
            options,
          ),
        ["track-1", "track-2"],
      ],
      [
        "resize",
        (tracks) =>
          resizeTimelineEditorItem(
            tracks,
            { itemId: "track-1-item-6", edge: "end", durationMs: 1_500 },
            options,
          ),
        ["track-1"],
      ],
      [
        "split",
        (tracks) =>
          splitTimelineEditorItem(tracks, { itemId: "track-1-item-7", timeMs: 14_500 }, options),
        ["track-1"],
      ],
      [
        "duplicate",
        (tracks) =>
          duplicateTimelineEditorItem(
            tracks,
            { itemId: "track-1-item-8", startMs: 50_500 },
            options,
          ),
        ["track-1"],
      ],
      [
        "ripple",
        (tracks) => rippleMoveTimelineEditorItems(tracks, ["track-1-item-10"], 300, options),
        ["track-1"],
      ],
    ];

    let tracks = document.tracks;

    for (const [label, edit, changedTrackIds] of edits) {
      const before = new Map(
        tracks.map((track) => [track.id, getTimelineEditorTrackTimeIndex(track.items)]),
      );
      tracks = edit(tracks);

      for (const track of tracks) {
        const index = getTimelineEditorTrackTimeIndex(track.items);

        if (changedTrackIds.includes(track.id)) {
          expect(index, `${label} rebuilds ${track.id}`).not.toBe(before.get(track.id));
        } else {
          expect(index, `${label} keeps ${track.id}`).toBe(before.get(track.id));
        }

        expectIndexMatchesLinearScan(track.items, label.length);
      }
    }
  });

  test("grouping and undo/redo restore the original cached indexes", () => {
    const document = createDocument();
    const originalIndexes = document.tracks.map((track) =>
      getTimelineEditorTrackTimeIndex(track.items),
    );
    const grouped = groupTimelineEditorItems(document, ["track-0-item-1", "track-1-item-1"], {
      id: "pair",
    });

    expect(getTimelineEditorTrackTimeIndex(grouped.tracks[2]!.items)).toBe(originalIndexes[2]);

    const moved = applyTimelineEditorCommandWithHistory(
      grouped,
      { itemIds: [] },
      createTimelineEditorHistory(),
      { type: "move-items", itemIds: ["track-0-item-2"], deltaMs: 500 },
    );
    expect(moved.changed).toBe(true);
    expectIndexMatchesLinearScan(moved.document.tracks[0]!.items, 7);

    const undone = undoTimelineEditorHistory(moved.history);
    expect(undone.transaction?.before.tracks[0]!.items).toBe(grouped.tracks[0]!.items);

    const redone = redoTimelineEditorHistory(undone.history);
    expect(getTimelineEditorTrackTimeIndex(redone.transaction!.after.tracks[0]!.items)).toBe(
      getTimelineEditorTrackTimeIndex(moved.document.tracks[0]!.items),
    );
    expect(createTimelineEditorDocumentIndex(moved.document).itemById.size).toBe(60);
  });
});
