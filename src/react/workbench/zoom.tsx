"use client";

import { Button, Slider } from "@moritzbrantner/ui";

import type { TimelineEditorDocument, TimelineEditorViewport } from "../../core";
import { getTimelineEditorDurationMs } from "../../core";
import {
  timelineEditorMaxPixelsPerSecond,
  timelineEditorTrackHeaderWidthPx,
} from "../timeline-editor/constants";

const zoomFactor = 1.25;
const fitMarginPx = 24;

type TimelineWorkbenchZoomProps<TTrackData, TItemData> = {
  document: TimelineEditorDocument<TTrackData, TItemData>;
  durationMs: number;
  minPixelsPerSecond: number;
  viewport: TimelineEditorViewport;
  onViewportChange: (viewport: TimelineEditorViewport) => void;
};

/** Zoom controls next to the timeline: smaller, larger, and everything in view. */
export function TimelineWorkbenchZoom<TTrackData, TItemData>({
  document,
  durationMs,
  minPixelsPerSecond,
  viewport,
  onViewportChange,
}: TimelineWorkbenchZoomProps<TTrackData, TItemData>) {
  const zoomTo = (pixelsPerSecond: number, patch: Partial<TimelineEditorViewport> = {}) =>
    onViewportChange({
      ...viewport,
      ...patch,
      pixelsPerSecond: Math.min(
        timelineEditorMaxPixelsPerSecond,
        Math.max(minPixelsPerSecond, pixelsPerSecond),
      ),
    });
  const fit = (button: HTMLElement) => {
    const scroller = button
      .closest("[data-slot='timeline-workbench']")
      ?.querySelector<HTMLElement>("[data-slot='timeline-editor']");
    const hasClips = document.tracks.some((track) => track.items.length > 0);
    const contentMs = hasClips ? getTimelineEditorDurationMs(document.tracks, 1) : durationMs;

    if (!scroller || contentMs <= 0) {
      return;
    }

    const widthPx = scroller.clientWidth - timelineEditorTrackHeaderWidthPx - fitMarginPx;
    zoomTo(widthPx / (contentMs / 1_000), { scrollLeftMs: 0 });
  };
  const buttonClassName = "h-7 min-w-7 px-2 text-xs pointer-coarse:h-10 pointer-coarse:min-w-10";

  return (
    <div role="group" aria-label="Zoom" className="flex shrink-0 items-center gap-1">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className={buttonClassName}
        aria-label="Zoom out"
        title="Zoom out"
        disabled={viewport.pixelsPerSecond <= minPixelsPerSecond}
        onClick={() => zoomTo(viewport.pixelsPerSecond / zoomFactor)}
      >
        −
      </Button>
      <Slider
        className="w-24 [[data-narrow=true]_&]:hidden"
        aria-label="Timeline zoom"
        title="Timeline zoom"
        value={[viewport.pixelsPerSecond]}
        min={minPixelsPerSecond}
        max={timelineEditorMaxPixelsPerSecond}
        step={4}
        onValueChange={(value) => zoomTo(value[0] ?? viewport.pixelsPerSecond)}
      />
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className={buttonClassName}
        aria-label="Zoom in"
        title="Zoom in"
        disabled={viewport.pixelsPerSecond >= timelineEditorMaxPixelsPerSecond}
        onClick={() => zoomTo(viewport.pixelsPerSecond * zoomFactor)}
      >
        +
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className={buttonClassName}
        aria-label="Fit all clips in view"
        title="Fit all clips in view"
        onClick={(event) => fit(event.currentTarget)}
      >
        Fit
      </Button>
    </div>
  );
}
