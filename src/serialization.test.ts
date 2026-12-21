import { describe, expect, test } from "vitest";

import { readTimelineEditorDocument, TimelineEditorParseError } from "./serialization";

describe("timeline input diagnostics", () => {
  const track = { id: "track", label: "Track", items: [] };
  test.each([
    [{ tracks: [{ ...track, items: null }] }, "tracks[0].items", "Expected array."],
    [{ tracks: [{ ...track, locked: 0 }] }, "tracks[0].locked", "Expected boolean."],
    [{ tracks: [{ ...track, kind: "" }] }, "tracks[0].kind", "Expected non-empty string."],
    [{ tracks: [], currentTimeMs: Infinity }, "currentTimeMs", "Expected finite number."],
    [{ tracks: [], durationMs: null }, "durationMs", "Expected finite number."],
    [
      { tracks: [], groups: [{ id: "group", label: "Group", trackIds: ["track", ""] }] },
      "groups[0].trackIds[1]",
      "Expected non-empty string.",
    ],
    [
      { tracks: [], itemGroups: [{ id: "group", label: "Group", itemIds: [false] }] },
      "itemGroups[0].itemIds[0]",
      "Expected non-empty string.",
    ],
  ] as const)("preserves the path and message for %s", (input, field, message) => {
    expect.assertions(2);
    try {
      readTimelineEditorDocument(input, "project.timeline");
    } catch (error) {
      expect(error).toBeInstanceOf(TimelineEditorParseError);
      expect(error).toMatchObject({ issues: [{ path: `project.timeline.${field}`, message }] });
    }
  });

  test("preserves whitespace and accepts omitted optional fields", () => {
    const result = readTimelineEditorDocument(
      { tracks: [{ ...track, label: " ", locked: false }] },
      "",
    );
    expect(result.tracks[0]).toMatchObject({ label: " ", locked: false });
    expect(result.durationMs).toBeUndefined();
  });
});
