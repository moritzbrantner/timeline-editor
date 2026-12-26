"use client";

import { getVisibleTimelineEditorItems } from "./viewport";
import { TimelineEditorContextMenuTarget } from "./context-menu";
import { TimelineEditorClip } from "./clip";
import { TimelineEditorRangeOverlay } from "./overlays";
import { isTimelineEditorPrimaryPointerButton } from "./pointer";
import { useTimelineEditor, useTimelineEditorRefusedDrop } from "./provider";
import { TimelineEditorTrackGrid } from "./track-grid";
import type { TimelineEditorTrackLaneProps } from "./types";

export function TimelineEditorTrackLane<
  TTrackData extends Record<string, unknown> = Record<string, unknown>,
  TItemData = Record<string, unknown>,
>({ components, entry }: TimelineEditorTrackLaneProps<TTrackData, TItemData>) {
  const editor = useTimelineEditor<TTrackData, TItemData>();
  const refusedDrop = useTimelineEditorRefusedDrop();
  const Grid = components?.TrackGrid ?? TimelineEditorTrackGrid;
  const Clip = components?.Clip ?? TimelineEditorClip;
  const RangeOverlay = components?.RangeOverlay ?? TimelineEditorRangeOverlay;
  const trackLane = (
    <div
      data-slot="timeline-editor-track-lane"
      className="relative"
      onPointerDown={(event) => {
        if (
          entry.locked ||
          event.defaultPrevented ||
          !isTimelineEditorPrimaryPointerButton(event) ||
          (event.target instanceof Element &&
            (event.target.closest("[data-slot='timeline-editor-clip']") ||
              event.target.closest("[data-slot='timeline-editor-track-header']")))
        ) {
          return;
        }

        if (event.shiftKey) {
          editor.beginRangeSelection(event, entry.track.id);
          return;
        }

        event.stopPropagation();
        editor.beginTimelineScrub(event);
        editor.commitSelection({ itemIds: [] });
      }}
      onFocus={(event) => {
        const itemId =
          event.target instanceof Element
            ? event.target
                .closest<HTMLElement>("[data-slot='timeline-editor-clip']")
                ?.getAttribute("data-item-id")
            : undefined;

        if (itemId) {
          editor.setFocusedItemId(itemId);
        }
      }}
      onBlur={() => {
        editor.setFocusedItemId(null);
      }}
    >
      <Grid />
      {editor.selection.range &&
      (!editor.selection.trackIds?.length || editor.selection.trackIds.includes(entry.track.id)) ? (
        <RangeOverlay range={editor.selection.range} />
      ) : null}
      {getVisibleTimelineEditorItems(
        entry.track.items,
        editor.visibleRange,
        editor.pinnedItemIds,
      ).map((item) => (
        <Clip key={item.id} item={item} locked={entry.locked} track={entry.track as never} />
      ))}
      {refusedDrop?.trackId === entry.track.id ? (
        <div
          data-slot="timeline-editor-refused-drop"
          className="pointer-events-none absolute inset-0 z-20 border-y border-destructive bg-destructive/10"
        >
          <span
            className="absolute top-1 whitespace-nowrap rounded border border-destructive bg-background px-1.5 py-0.5 text-xs font-medium text-destructive shadow-sm"
            style={{ left: refusedDrop.leftPx }}
          >
            {refusedDrop.message}
          </span>
        </div>
      ) : null}
    </div>
  );

  if (editor.getTimelineContextMenuItems) {
    return (
      <TimelineEditorContextMenuTarget
        contentProps={{ "data-slot": "timeline-editor-timeline-menu" }}
        getContext={(event) =>
          editor.getTimelineContextMenuContext("track-lane", event, entry.track, entry.locked)
        }
        getItems={editor.getTimelineContextMenuItems}
      >
        {trackLane}
      </TimelineEditorContextMenuTarget>
    );
  }

  return trackLane;
}
