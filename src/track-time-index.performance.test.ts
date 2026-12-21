import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, test } from "vitest";

import {
  createTimelineEditorTrackTimeIndex,
  queryTimelineEditorTrackTimeIndex,
  type TimelineEditorItem,
  type TimelineEditorTrack,
  type TimelineEditorTrackTimeIndexQueryStats,
} from "./core";

// Large-document visible-item benchmark (issue #3).
//
//   bun run bench:visible-items
//   UPDATE_VISIBLE_ITEMS_BASELINE=1 bun run bench:visible-items
//
// The committed baseline stores the number of index nodes each scenario visits. Visits are
// deterministic, so a material regression (more than `materialRegressionRatio` of the baseline)
// fails on any machine, including inside the parallel unit suite. Wall-clock timings are always
// reported; `bench:visible-items` (VISIBLE_ITEMS_BENCH_TIMING=1) also asserts them against a
// linear scan of the same items on the same machine, which a busy parallel run would make flaky.

const baselinePath = path.resolve(process.cwd(), "tests/performance/visible-items-baseline.json");
const updateBaseline = process.env.UPDATE_VISIBLE_ITEMS_BASELINE === "1";
const assertTiming = process.env.VISIBLE_ITEMS_BENCH_TIMING === "1";

type Baseline = {
  materialRegressionRatio: number;
  scenarios: Record<string, { items: number; visitedNodesPerQuery: number }>;
};

type Scenario = {
  name: string;
  tracks: TimelineEditorTrack[];
  durationMs: number;
  /** Visible window width, matching ~1000px at 80px/s plus the editor's 2s overscan each side. */
  windowMs: number;
};

const scenarios: Scenario[] = [
  createScenario("small", { trackCount: 5, itemsPerTrack: 20, spacingMs: 1_500 }),
  createScenario("uniform-100k", { trackCount: 200, itemsPerTrack: 500, spacingMs: 1_200 }),
  createScenario("single-dense-100k", { trackCount: 1, itemsPerTrack: 100_000, spacingMs: 60 }),
  createScenario("skewed-100k", {
    trackCount: 20,
    itemsPerTrack: (trackIndex) => (trackIndex < 2 ? 40_000 : 1_250),
    spacingMs: (trackIndex) => (trackIndex < 2 ? 15 : 480),
  }),
  createScenario("long-overlap-100k", {
    trackCount: 10,
    itemsPerTrack: 10_000,
    spacingMs: 60,
    longEvery: 20,
  }),
];

describe("visible item range query benchmark", () => {
  test("stays within the committed baseline and beats a linear scan", () => {
    const baseline = updateBaseline
      ? undefined
      : (JSON.parse(readFileSync(baselinePath, "utf8")) as Baseline);
    const nextBaseline: Baseline = {
      materialRegressionRatio: baseline?.materialRegressionRatio ?? 1.25,
      scenarios: {},
    };
    const report: Record<string, Record<string, number>> = {};

    for (const scenario of scenarios) {
      const itemCount = scenario.tracks.reduce((count, track) => count + track.items.length, 0);
      const buildStart = performance.now();
      const indexes = scenario.tracks.map((track) =>
        createTimelineEditorTrackTimeIndex(track.items),
      );
      const buildMs = performance.now() - buildStart;
      const windows = getPanWindows(scenario, 40);
      const stats: TimelineEditorTrackTimeIndexQueryStats = { visitedNodes: 0 };
      let indexedCount = 0;
      let linearCount = 0;

      const indexedMs = timeRepeated(() => {
        for (const window of windows) {
          for (const index of indexes) {
            indexedCount += queryTimelineEditorTrackTimeIndex(index, window).length;
          }
        }
      });
      const linearMs = timeRepeated(() => {
        for (const window of windows) {
          for (const track of scenario.tracks) {
            linearCount += linearQuery(track.items, window).length;
          }
        }
      });

      for (const window of windows) {
        for (const index of indexes) {
          queryTimelineEditorTrackTimeIndex(index, window, undefined, stats);
        }
      }

      const queries = windows.length * indexes.length;
      const visitedNodesPerQuery = Math.round((stats.visitedNodes / queries) * 100) / 100;

      expect(indexedCount).toBe(linearCount);
      nextBaseline.scenarios[scenario.name] = { items: itemCount, visitedNodesPerQuery };
      report[scenario.name] = {
        items: itemCount,
        buildMs: round(buildMs),
        indexedQueryMs: round(indexedMs),
        linearQueryMs: round(linearMs),
        visitedNodesPerQuery,
      };

      const expected = baseline?.scenarios[scenario.name];

      if (baseline) {
        expect(expected, `baseline for ${scenario.name}`).toBeDefined();
        expect(
          visitedNodesPerQuery,
          `${scenario.name} visits more index nodes than the committed baseline allows`,
        ).toBeLessThanOrEqual(expected!.visitedNodesPerQuery * baseline.materialRegressionRatio);
      }

      const largestTrackItems = Math.max(...scenario.tracks.map((track) => track.items.length));

      if (assertTiming && largestTrackItems >= 10_000) {
        // Same-machine comparison with a generous margin. Tracks with a few hundred items scan
        // in microseconds either way, so timing is only asserted where a full scan hurts.
        expect(indexedMs, `${scenario.name} indexed vs linear`).toBeLessThan(linearMs / 2);
      }
    }

    process.stdout.write(`visible item query benchmark ${JSON.stringify(report)}\n`);

    if (updateBaseline) {
      writeFileSync(baselinePath, `${JSON.stringify(nextBaseline, null, 2)}\n`);
    }
  }, 60_000);
});

function createScenario(
  name: string,
  {
    trackCount,
    itemsPerTrack,
    spacingMs,
    longEvery,
  }: {
    trackCount: number;
    itemsPerTrack: number | ((trackIndex: number) => number);
    spacingMs: number | ((trackIndex: number) => number);
    longEvery?: number;
  },
): Scenario {
  let durationMs = 0;
  const tracks = Array.from({ length: trackCount }, (_, trackIndex) => {
    const count = typeof itemsPerTrack === "number" ? itemsPerTrack : itemsPerTrack(trackIndex);
    const spacing = typeof spacingMs === "number" ? spacingMs : spacingMs(trackIndex);
    const items: TimelineEditorItem[] = Array.from({ length: count }, (_, itemIndex) => ({
      id: `${name}-${trackIndex}-${itemIndex}`,
      trackId: `track-${trackIndex}`,
      label: `Item ${itemIndex}`,
      startMs: itemIndex * spacing,
      durationMs:
        longEvery && itemIndex % longEvery === 0 ? spacing * 200 : Math.max(1, spacing * 0.8),
    }));
    durationMs = Math.max(durationMs, count * spacing);

    return { id: `track-${trackIndex}`, label: `Track ${trackIndex}`, items };
  });

  return { name, tracks, durationMs, windowMs: 16_500 };
}

function getPanWindows(scenario: Scenario, count: number) {
  return Array.from({ length: count }, (_, index) => {
    const startMs = ((scenario.durationMs - scenario.windowMs) * index) / Math.max(1, count - 1);

    return { startMs, endMs: startMs + scenario.windowMs };
  });
}

function linearQuery(
  items: readonly TimelineEditorItem[],
  range: { startMs: number; endMs: number },
) {
  return items.filter(
    (item) => item.startMs <= range.endMs && item.startMs + item.durationMs >= range.startMs,
  );
}

function timeRepeated(operation: () => void, repeats = 3) {
  let best = Number.POSITIVE_INFINITY;

  for (let repeat = 0; repeat < repeats; repeat += 1) {
    const start = performance.now();
    operation();
    best = Math.min(best, performance.now() - start);
  }

  return best;
}

function round(value: number) {
  return Math.round(value * 100) / 100;
}
