import { useEffect, useLayoutEffect, useState, type RefObject } from "react";

import { clampTimelineEditorTime } from "../../time";
import {
  getTimelineEditorTrackTimeIndex,
  queryTimelineEditorTrackTimeIndex,
} from "../../track-time-index";
import type { TimelineEditorItem, TimelineEditorViewport } from "../../types";
import {
  timelineEditorTrackHeaderWidthPx,
  timelineEditorMaxPixelsPerSecond,
  timelineEditorMinPixelsPerSecond,
  timelineEditorViewportOverscanMs,
} from "./constants";

export type TimelineEditorVisibleRange = {
  startMs: number;
  endMs: number;
};

export type TimelineEditorMeasuredViewport = {
  scrollLeftPx: number;
  scrollTopPx: number;
  widthPx: number;
  heightPx: number;
};

export function resolveTimelineEditorViewport(viewport?: TimelineEditorViewport) {
  return {
    pixelsPerSecond: viewport?.pixelsPerSecond ?? 80,
    scrollLeftMs: viewport?.scrollLeftMs,
    visibleStartMs: viewport?.visibleStartMs,
    visibleEndMs: viewport?.visibleEndMs,
  } satisfies TimelineEditorViewport;
}

export function getTimelineEditorVisibleRange(
  durationMs: number,
  viewport: TimelineEditorViewport,
  measuredViewport: Pick<TimelineEditorMeasuredViewport, "scrollLeftPx" | "widthPx">,
  timelineOffsetPx = 0,
): TimelineEditorVisibleRange {
  const pixelsPerSecond = Math.max(Number.EPSILON, viewport.pixelsPerSecond);
  const measuredStartPx = Math.max(0, measuredViewport.scrollLeftPx - timelineOffsetPx);
  const measuredEndPx = Math.max(
    measuredStartPx,
    measuredViewport.scrollLeftPx + measuredViewport.widthPx - timelineOffsetPx,
  );
  const measuredStartMs = (measuredStartPx / pixelsPerSecond) * 1_000;
  const measuredDurationMs =
    measuredViewport.widthPx > 0
      ? ((measuredEndPx - measuredStartPx) / pixelsPerSecond) * 1_000
      : durationMs;
  const rawStartMs = viewport.visibleStartMs ?? viewport.scrollLeftMs ?? measuredStartMs;
  const rawEndMs = viewport.visibleEndMs ?? rawStartMs + measuredDurationMs;

  return {
    startMs: clampTimelineEditorTime(rawStartMs - timelineEditorViewportOverscanMs, 0, durationMs),
    endMs: clampTimelineEditorTime(rawEndMs + timelineEditorViewportOverscanMs, 0, durationMs),
  };
}

export function isTimelineEditorTimeVisible(timeMs: number, range: TimelineEditorVisibleRange) {
  return timeMs >= range.startMs && timeMs <= range.endMs;
}

export function getVisibleTimelineEditorItems<TItemData>(
  items: Array<TimelineEditorItem<TItemData>>,
  range: TimelineEditorVisibleRange,
  pinnedIds: ReadonlySet<string>,
) {
  return queryTimelineEditorTrackTimeIndex(
    getTimelineEditorTrackTimeIndex(items),
    range,
    pinnedIds,
  );
}

export function getNextTimelineEditorPixelsPerSecond(
  pixelsPerSecond: number,
  direction: number,
  minPixelsPerSecond = timelineEditorMinPixelsPerSecond,
) {
  return clampTimelineEditorTime(
    pixelsPerSecond + direction * 16,
    minPixelsPerSecond,
    timelineEditorMaxPixelsPerSecond,
  );
}

export function getTimelineEditorScrollLeftMs(
  scrollLeftPx: number,
  pixelsPerSecond: number,
  durationMs: number,
) {
  return clampTimelineEditorTime(
    (Math.max(0, scrollLeftPx - timelineEditorTrackHeaderWidthPx) /
      Math.max(Number.EPSILON, pixelsPerSecond)) *
      1_000,
    0,
    durationMs,
  );
}

export function getTimelineEditorScrollLeftPx(
  scrollLeftMs: number,
  pixelsPerSecond: number,
  scroller: HTMLDivElement,
) {
  const targetPx =
    scrollLeftMs <= 0
      ? 0
      : timelineEditorTrackHeaderWidthPx + (scrollLeftMs / 1_000) * pixelsPerSecond;

  return clampTimelineEditorTime(
    targetPx,
    0,
    Math.max(0, scroller.scrollWidth - scroller.clientWidth),
  );
}

export function useTimelineEditorMeasuredViewport(
  scrollerRef: RefObject<HTMLDivElement | null>,
  pendingWheelZoomRef: RefObject<{ offsetX: number; timeMs: number } | null>,
  pixelsPerSecond: number,
  scrollLeftMs?: number,
) {
  const [measuredViewport, setMeasuredViewport] = useState({
    scrollLeftPx: 0,
    scrollTopPx: 0,
    widthPx: 1024,
    heightPx: 0,
  });

  useEffect(() => {
    const scroller = scrollerRef.current;

    if (!scroller) {
      return;
    }

    const updateMeasuredViewport = () => {
      setMeasuredViewport({
        scrollLeftPx: scroller.scrollLeft,
        scrollTopPx: scroller.scrollTop,
        widthPx: scroller.clientWidth,
        heightPx: scroller.clientHeight,
      });
    };

    updateMeasuredViewport();

    if (typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver(updateMeasuredViewport);
    observer.observe(scroller);

    return () => {
      observer.disconnect();
    };
  }, [scrollerRef]);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;

    if (!scroller || scrollLeftMs === undefined) {
      return;
    }

    const nextScrollLeft = getTimelineEditorScrollLeftPx(scrollLeftMs, pixelsPerSecond, scroller);

    if (Math.abs(scroller.scrollLeft - nextScrollLeft) < 1) {
      return;
    }

    scroller.scrollLeft = nextScrollLeft;
    setMeasuredViewport({
      scrollLeftPx: nextScrollLeft,
      scrollTopPx: scroller.scrollTop,
      widthPx: scroller.clientWidth,
      heightPx: scroller.clientHeight,
    });
  }, [pixelsPerSecond, scrollLeftMs, scrollerRef]);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const pendingWheelZoom = pendingWheelZoomRef.current;

    if (!scroller || !pendingWheelZoom) {
      return;
    }

    pendingWheelZoomRef.current = null;
    const nextScrollLeft = clampTimelineEditorTime(
      timelineEditorTrackHeaderWidthPx +
        (pendingWheelZoom.timeMs / 1_000) * pixelsPerSecond -
        pendingWheelZoom.offsetX,
      0,
      Math.max(0, scroller.scrollWidth - scroller.clientWidth),
    );
    scroller.scrollLeft = nextScrollLeft;
    setMeasuredViewport({
      scrollLeftPx: nextScrollLeft,
      scrollTopPx: scroller.scrollTop,
      widthPx: scroller.clientWidth,
      heightPx: scroller.clientHeight,
    });
  }, [pixelsPerSecond, pendingWheelZoomRef, scrollerRef]);

  return [measuredViewport, setMeasuredViewport] as const;
}
