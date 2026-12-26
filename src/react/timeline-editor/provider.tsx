"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  createTimelineEditorDocumentIndex,
  getTimelineEditorGroupedItemIdsFromIndex,
} from "../../document-index";
import {
  createTimelineEditorSnapOptions,
  createTimelineEditorSnapResolver,
  getTimelineEditorFrameDurationMs,
  getTimelineEditorFrameDurationMsForMode,
  getTimelineEditorItemEndMs,
  clampTimelineEditorTime,
  resolveTimelineEditorTimeMode,
  snapTimelineEditorTime,
} from "../../time";
import {
  defaultTimelineEditorSelection,
  defaultTimelineEditorSnapMs,
  type TimelineEditorItem,
  type TimelineEditorMarker,
  type TimelineEditorTrack,
} from "../../types";
import {
  canPlaceTimelineEditorItemOnTrack,
  normalizeTimelineEditorDocument,
  setTimelineEditorCurrentTime,
  splitTimelineEditorItems,
  updateTimelineEditorMarker,
} from "../../core";
import {
  getTimelineEditorDurationForDocument,
  getTimelineEditorTimeFromDelta,
  getTimelineEditorWidthPx,
  getVisibleTimelineEditorTicksForRange,
} from "../timeline-rendering";
import {
  defaultTimelineEditorHotkeys,
  timelineEditorMinPixelsPerSecond,
  timelineEditorTrackHeaderWidthPx,
} from "./constants";
import { getTimelineEditorNudgeMs } from "./hotkeys";
import {
  canMoveTimelineEditorItemsByTrackDelta,
  getTimelineEditorDragCommitTracks,
  getTimelineEditorEventTrackId,
  getTimelineEditorMoveDragTracks,
  getTimelineEditorNativeEventTrackId,
  getTimelineEditorResizeDragTracks,
  getTimelineEditorTimeAtClientX,
  getTimelineEditorTrackIdAtClientY,
  getTimelineEditorWheelDeltaPx,
  normalizeTimelineEditorDragRange,
  type TimelineEditorSnapResolver,
} from "./interactions";
import { useTimelineEditorKeyboard } from "./keyboard";
import {
  captureTimelineEditorPointer,
  getTimelineEditorPointerClientX,
  isTimelineEditorPrimaryPointerButton,
} from "./pointer";
import { useTimelineEditorPreview } from "./preview";
import {
  getRangeSelectionIds,
  getSelectedTimelineEditorItems,
  getVisibleTracks,
} from "./selection";
import type {
  TimelineEditorContextValue,
  TimelineEditorDragState,
  TimelineEditorItemContextMenuItems,
  TimelineEditorItemRenderContext,
  TimelineEditorProviderProps,
  TimelineEditorTimelineContextMenuContext,
} from "./types";
import {
  getNextTimelineEditorPixelsPerSecond,
  getTimelineEditorScrollLeftMs,
  getTimelineEditorVisibleRange,
  resolveTimelineEditorViewport,
  useTimelineEditorMeasuredViewport,
} from "./viewport";

const TimelineEditorContext = createContext<unknown>(null);

/**
 * Internal, clip-only slice of the editor context. It holds only values that change when
 * the clips' rendered output can change, plus stable actions that read the latest editor
 * state when an event fires. Playhead-only (`currentTimeMs`) updates leave it untouched, so
 * the memoized `TimelineEditorClip` skips re-rendering while scrubbing or playing. Item
 * context menus are built lazily from these actions when the menu opens.
 */
export type TimelineEditorClipContextValue<TItemData = Record<string, unknown>> = {
  durationMs: number;
  hasItemContextMenu: boolean;
  pixelsPerSecond: number;
  readOnly: boolean;
  renderItem?: (context: TimelineEditorItemRenderContext<TItemData>) => React.ReactNode;
  selectedIds: ReadonlySet<string>;
  timelineWidthPx: number;
  beginClipMove: TimelineEditorContextValue<Record<string, unknown>, TItemData>["beginClipMove"];
  beginClipResize: TimelineEditorContextValue<
    Record<string, unknown>,
    TItemData
  >["beginClipResize"];
  getItemContextMenuItems: (input: {
    durationMs: number;
    item: TimelineEditorItem<TItemData>;
    locked: boolean;
    track: TimelineEditorTrack<Record<string, unknown>, TItemData>;
  }) => ReturnType<TimelineEditorItemContextMenuItems>;
  selectItemByKeyboard: (item: TimelineEditorItem<TItemData>, additive: boolean) => void;
  selectItemForContextMenu: (item: TimelineEditorItem<TItemData>) => void;
};

const TimelineEditorClipContext = createContext<unknown>(null);

/** Internal: the track under a dragged clip that cannot take it, and why. */
type TimelineEditorRefusedDrop = { trackId: string; leftPx: number; message: string };

const TimelineEditorRefusedDropContext = createContext<TimelineEditorRefusedDrop | null>(null);

export function useTimelineEditorRefusedDrop() {
  return useContext(TimelineEditorRefusedDropContext);
}

export function useOptionalTimelineEditorClipContext<TItemData = Record<string, unknown>>() {
  return useContext(TimelineEditorClipContext) as TimelineEditorClipContextValue<TItemData> | null;
}

export function useTimelineEditor<
  TTrackData extends Record<string, unknown> = Record<string, unknown>,
  TItemData = Record<string, unknown>,
>() {
  const context = useContext(TimelineEditorContext);

  if (!context) {
    throw new Error("useTimelineEditor must be used within a TimelineEditorProvider.");
  }

  return context as TimelineEditorContextValue<TTrackData, TItemData>;
}

export function useOptionalTimelineEditor<
  TTrackData extends Record<string, unknown> = Record<string, unknown>,
  TItemData = Record<string, unknown>,
>() {
  return useContext(TimelineEditorContext) as TimelineEditorContextValue<
    TTrackData,
    TItemData
  > | null;
}

export function TimelineEditorProvider<
  TTrackData extends Record<string, unknown> = Record<string, unknown>,
  TItemData = Record<string, unknown>,
>({
  children,
  document,
  selection = defaultTimelineEditorSelection,
  viewport,
  readOnly = false,
  frameRate,
  timeMode,
  tool = "select",
  minPixelsPerSecond = timelineEditorMinPixelsPerSecond,
  minItemDurationMs,
  editPolicy,
  snap,
  hotkeys,
  virtualization,
  followCurrentTime = "off",
  onDocumentChange,
  onSelectionChange,
  onViewportChange,
  onCurrentTimeChange,
  renderItem,
  renderTrackHeader,
  renderTrackGroupHeader,
  getItemContextMenuItems,
  getTrackGroupContextMenuItems,
  getTrackContextMenuItems,
  getTimelineContextMenuItems,
}: TimelineEditorProviderProps<TTrackData, TItemData>) {
  const durationMs = getTimelineEditorDurationForDocument(document);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const pendingWheelZoomRef = useRef<{ offsetX: number; timeMs: number } | null>(null);
  const {
    cancelScheduledPreview,
    clearPreview,
    previewTracks,
    schedulePreviewUpdate,
    snapGuideMs,
  } = useTimelineEditorPreview<TTrackData, TItemData>();
  const resolvedViewport = useMemo(() => resolveTimelineEditorViewport(viewport), [viewport]);
  const resolvedVirtualization = useMemo(
    () => ({
      rows: virtualization?.rows ?? "auto",
      rowOverscanPx: virtualization?.rowOverscanPx ?? 240,
    }),
    [virtualization],
  );
  const timelineWidthPx = getTimelineEditorWidthPx(durationMs, resolvedViewport.pixelsPerSecond);
  const editorWidthPx = timelineEditorTrackHeaderWidthPx + timelineWidthPx;
  const resolvedTimeMode = useMemo(
    () => resolveTimelineEditorTimeMode(timeMode, frameRate),
    [frameRate, timeMode],
  );
  const frameDurationMs = useMemo(
    () => getTimelineEditorFrameDurationMsForMode(resolvedTimeMode, frameRate),
    [frameRate, resolvedTimeMode],
  );
  const slotSnapMs = useMemo(() => getTimelineEditorFrameDurationMs(frameRate), [frameRate]);
  const resolvedSnap = useMemo(
    () => createTimelineEditorSnapOptions(slotSnapMs ?? defaultTimelineEditorSnapMs, snap),
    [slotSnapMs, snap],
  );
  const nudgeMs = useMemo(
    () => getTimelineEditorNudgeMs(slotSnapMs, resolvedSnap),
    [resolvedSnap, slotSnapMs],
  );
  const resolvedHotkeys = useMemo(
    () => ({ ...defaultTimelineEditorHotkeys, ...hotkeys }),
    [hotkeys],
  );
  const [measuredViewport, setMeasuredViewport] = useTimelineEditorMeasuredViewport(
    scrollerRef,
    pendingWheelZoomRef,
    resolvedViewport.pixelsPerSecond,
    resolvedViewport.scrollLeftMs,
  );
  const [dragState, setDragState] = useState<TimelineEditorDragState<
    TItemData,
    TimelineEditorSnapResolver
  > | null>(null);
  const [markerDragState, setMarkerDragState] = useState<{
    marker: TimelineEditorMarker;
    startX: number;
    originalTimeMs: number;
  } | null>(null);
  const [rangeDragState, setRangeDragState] = useState<{
    startTimeMs: number;
    trackId?: string;
  } | null>(null);
  const [scrubState, setScrubState] = useState<{ pointerId: number } | null>(null);
  const rangeDragStateRef = useRef<typeof rangeDragState>(null);
  const scrubStateRef = useRef<typeof scrubState>(null);
  const mouseRangeDragStateRef = useRef<typeof rangeDragState>(null);
  const mouseScrubbingRef = useRef(false);
  const panRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);
  const [refusedDrop, setRefusedDrop] = useState<TimelineEditorRefusedDrop | null>(null);
  // Keyed on the ids, not the array: hosts often rebuild an equal selection on every render.
  const selectedIdsKey = selection.itemIds.join("\u0000");
  const selectedIds = useMemo(() => new Set(selection.itemIds), [selectedIdsKey]);
  const [focusedItemId, setFocusedItemId] = useState<string | null>(null);
  const pinnedItemIds = useMemo(() => {
    const draggedIds =
      dragState?.type === "move"
        ? dragState.movingItemIds
        : dragState
          ? [dragState.item.id]
          : undefined;

    if (!focusedItemId && !draggedIds) {
      return selectedIds;
    }

    const ids = new Set(selectedIds);

    if (focusedItemId) {
      ids.add(focusedItemId);
    }

    for (const id of draggedIds ?? []) {
      ids.add(id);
    }

    return ids;
  }, [dragState, focusedItemId, selectedIds]);
  // Keyed on tracks, not document: the document changes on every playhead tick.
  const documentIndex = useMemo(
    () => createTimelineEditorDocumentIndex(document),
    [document.tracks],
  );
  const selectedItems = useMemo(
    () => getSelectedTimelineEditorItems(document, selectedIds, documentIndex),
    [selectedIds, documentIndex],
  );
  const renderDocument = useMemo(
    () => (previewTracks ? { ...document, tracks: previewTracks } : document),
    [document, previewTracks],
  );
  const renderDocumentIndex = useMemo(
    () =>
      renderDocument.tracks === document.tracks
        ? documentIndex
        : createTimelineEditorDocumentIndex(renderDocument),
    [documentIndex, renderDocument.tracks],
  );
  const visibleRange = useMemo(
    () =>
      getTimelineEditorVisibleRange(
        durationMs,
        resolvedViewport,
        measuredViewport,
        timelineEditorTrackHeaderWidthPx,
      ),
    [durationMs, resolvedViewport, measuredViewport],
  );
  const visibleTracks = useMemo(
    () => getVisibleTracks(renderDocument, renderDocumentIndex),
    [renderDocument.groups, renderDocument.tracks, renderDocumentIndex],
  );
  const ticks = useMemo(
    () =>
      getVisibleTimelineEditorTicksForRange(
        durationMs,
        resolvedViewport,
        visibleRange,
        frameDurationMs,
        { frameRate, timeMode: resolvedTimeMode },
      ),
    [durationMs, frameDurationMs, frameRate, resolvedTimeMode, resolvedViewport, visibleRange],
  );

  const commitDocument = onDocumentChange ?? (() => undefined);
  const commitSelection = onSelectionChange ?? (() => undefined);
  const handleKeyDown = useTimelineEditorKeyboard({
    document,
    durationMs,
    hotkeys: resolvedHotkeys,
    minPixelsPerSecond,
    editPolicy,
    nudgeMs,
    readOnly,
    selection,
    viewport: resolvedViewport,
    onDocumentChange: commitDocument,
    onSelectionChange: commitSelection,
    onCurrentTimeChange,
    onViewportChange,
  });

  const getTimeAtClientX = useCallback(
    (clientX: number) =>
      getTimelineEditorTimeAtClientX(
        clientX,
        scrollerRef.current,
        resolvedViewport.pixelsPerSecond,
        durationMs,
      ),
    [durationMs, resolvedViewport.pixelsPerSecond],
  );

  const selectItem = (
    item: TimelineEditorItem<TItemData>,
    track: TimelineEditorTrack<TTrackData, TItemData>,
    event: React.PointerEvent,
  ) => {
    const groupedItemIds = getTimelineEditorGroupedItemIdsFromIndex(documentIndex, [item.id]);

    if (event.metaKey || event.ctrlKey) {
      const groupedItemIdSet = new Set(groupedItemIds);
      const isGroupSelected = groupedItemIds.every((itemId) => selectedIds.has(itemId));
      const nextIds = isGroupSelected
        ? selection.itemIds.filter((itemId) => !groupedItemIdSet.has(itemId))
        : [...selection.itemIds, ...groupedItemIds.filter((itemId) => !selectedIds.has(itemId))];
      commitSelection({ itemIds: nextIds, anchorItemId: item.id });
      return;
    }

    if (event.shiftKey && selection.anchorItemId) {
      commitSelection({
        itemIds: getTimelineEditorGroupedItemIdsFromIndex(
          documentIndex,
          getRangeSelectionIds(track, selection.anchorItemId, item.id),
        ),
        anchorItemId: selection.anchorItemId,
      });
      return;
    }

    commitSelection({ itemIds: groupedItemIds, anchorItemId: item.id });
  };

  const beginTimelineScrub = (event: React.PointerEvent<Element>) => {
    const scroller = scrollerRef.current;

    if (
      event.defaultPrevented ||
      !isTimelineEditorPrimaryPointerButton(event) ||
      !scroller ||
      dragState ||
      markerDragState
    ) {
      return false;
    }

    event.preventDefault();
    captureTimelineEditorPointer(scroller, event.pointerId);
    const nextScrubState = { pointerId: event.pointerId };
    scrubStateRef.current = nextScrubState;
    setScrubState(nextScrubState);
    return true;
  };

  const commitCurrentTimeAtClientX = useCallback(
    (clientX: number) => {
      const timeMs = getTimeAtClientX(clientX);
      const nextDocument = setTimelineEditorCurrentTime(document, timeMs, {
        durationMs,
        snapMs: nudgeMs,
      });

      onCurrentTimeChange?.(nextDocument.currentTimeMs ?? 0);

      if (nextDocument !== document) {
        commitDocument(nextDocument);
      }
    },
    [commitDocument, document, durationMs, getTimeAtClientX, nudgeMs, onCurrentTimeChange],
  );

  const beginRangeSelection = (event: React.PointerEvent<Element>, trackId?: string) => {
    const scroller = scrollerRef.current;

    if (!scroller || event.defaultPrevented || !isTimelineEditorPrimaryPointerButton(event)) {
      return false;
    }

    event.preventDefault();
    event.stopPropagation();
    captureTimelineEditorPointer(scroller, event.pointerId);
    const startTimeMs = snapTimelineEditorTime(
      getTimeAtClientX(getTimelineEditorPointerClientX(event)),
      nudgeMs,
    );
    const nextRangeDragState = { startTimeMs, trackId };
    rangeDragStateRef.current = nextRangeDragState;
    setRangeDragState(nextRangeDragState);
    commitSelection({
      ...selection,
      itemIds: [],
      anchorItemId: undefined,
      trackIds: trackId ? [trackId] : undefined,
      range: { startMs: startTimeMs, endMs: startTimeMs },
    });
    return true;
  };

  const getTimelineContextMenuContext = (
    source: TimelineEditorTimelineContextMenuContext<TTrackData, TItemData>["source"],
    event: React.MouseEvent<Element>,
    track?: TimelineEditorTrack<TTrackData, TItemData>,
    locked = false,
  ): TimelineEditorTimelineContextMenuContext<TTrackData, TItemData> => {
    const scroller = scrollerRef.current;
    const scrollerRect = scroller?.getBoundingClientRect();
    const timelineOffsetPx =
      scroller && scrollerRect
        ? event.clientX - scrollerRect.left + scroller.scrollLeft - timelineEditorTrackHeaderWidthPx
        : 0;
    const timeMs = clampTimelineEditorTime(
      (timelineOffsetPx / Math.max(Number.EPSILON, resolvedViewport.pixelsPerSecond)) * 1_000,
      0,
      durationMs,
    );
    const snapResult = createTimelineEditorSnapResolver(
      document,
      resolvedSnap,
      resolvedViewport.pixelsPerSecond,
      { quantizeIntervalMs: slotSnapMs },
    )(timeMs);
    const snappedTimeMs = clampTimelineEditorTime(snapResult.timeMs, 0, durationMs);

    return {
      document,
      durationMs,
      frameRate,
      timeMode: resolvedTimeMode,
      readOnly,
      selection,
      selectedItems,
      source,
      timeMs,
      snappedTimeMs,
      snapped: snapResult.snapped,
      clientX: event.clientX,
      clientY: event.clientY,
      track,
      locked: Boolean(readOnly || locked),
      viewport: resolvedViewport,
    };
  };

  /** Why the track under the pointer cannot take the dragged clips, or null when it can. */
  const getRefusedDrop = (
    drag: Extract<typeof dragState, { type: "move" }>,
    clientX: number,
    clientY: number,
  ): TimelineEditorRefusedDrop | null => {
    const trackId = getTimelineEditorTrackIdAtClientY(visibleTracks, scrollerRef.current, clientY);
    const targetIndex = document.tracks.findIndex((track) => track.id === trackId);
    const sourceIndex = document.tracks.findIndex((track) => track.id === drag.sourceTrackId);
    const track = document.tracks[targetIndex];
    const scroller = scrollerRef.current;

    if (
      !track ||
      !scroller ||
      sourceIndex === -1 ||
      targetIndex === sourceIndex ||
      canMoveTimelineEditorItemsByTrackDelta(
        document.tracks,
        drag.movingItemIds,
        targetIndex - sourceIndex,
        visibleTracks,
      )
    ) {
      return null;
    }

    const kinds = [...new Set(drag.originalItems.map((item) => item.kind ?? "other"))].join(", ");
    const refusesKind = drag.originalItems.some(
      (item) => !canPlaceTimelineEditorItemOnTrack(item, track),
    );

    return {
      trackId: track.id,
      leftPx: Math.max(
        scroller.scrollLeft + 4,
        clientX -
          scroller.getBoundingClientRect().left +
          scroller.scrollLeft -
          timelineEditorTrackHeaderWidthPx +
          12,
      ),
      message: refusesKind
        ? `${track.label} does not take ${kinds} clips`
        : `The selected clips do not all fit here`,
    };
  };

  const beginPan = (event: React.PointerEvent<HTMLDivElement>) => {
    event.stopPropagation();

    // A finger already scrolls the timeline natively.
    if (event.pointerType === "touch") {
      return;
    }

    const scroller = event.currentTarget;
    event.preventDefault();
    captureTimelineEditorPointer(scroller, event.pointerId);
    scroller.dataset["panning"] = "true";
    panRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      scrollLeft: scroller.scrollLeft,
      scrollTop: scroller.scrollTop,
    };
  };

  const endPan = () => {
    panRef.current = null;
    delete scrollerRef.current?.dataset["panning"];
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;

    if (pan) {
      if (event.pointerId === pan.pointerId) {
        event.currentTarget.scrollLeft = pan.scrollLeft - (event.clientX - pan.startX);
        event.currentTarget.scrollTop = pan.scrollTop - (event.clientY - pan.startY);
      }

      return;
    }

    const activeRangeDragState = rangeDragStateRef.current ?? rangeDragState;
    const activeScrubState = scrubStateRef.current ?? scrubState;

    if (activeRangeDragState) {
      const timeMs = snapTimelineEditorTime(
        getTimeAtClientX(getTimelineEditorPointerClientX(event)),
        nudgeMs,
      );
      commitSelection({
        ...selection,
        itemIds: [],
        anchorItemId: undefined,
        trackIds: activeRangeDragState.trackId ? [activeRangeDragState.trackId] : undefined,
        range: normalizeTimelineEditorDragRange(activeRangeDragState.startTimeMs, timeMs),
      });
      return;
    }

    if (activeScrubState) {
      if (event.pointerId === activeScrubState.pointerId) {
        commitCurrentTimeAtClientX(getTimelineEditorPointerClientX(event));
      }

      return;
    }

    if (markerDragState || !dragState || readOnly) {
      return;
    }

    const deltaMs = getTimelineEditorTimeFromDelta(
      getTimelineEditorPointerClientX(event) - dragState.startX,
      resolvedViewport.pixelsPerSecond,
    );

    if (dragState.type === "move") {
      const activeItem = dragState.originalItems.find((item) => item.id === dragState.itemId);
      const snapResult = activeItem
        ? dragState.snapResolver(activeItem.startMs + deltaMs)
        : { timeMs: 0, snapped: false };
      const resolvedDeltaMs =
        activeItem && snapResult.snapped ? snapResult.timeMs - activeItem.startMs : deltaMs;
      const tracks = getTimelineEditorMoveDragTracks(
        document,
        visibleTracks,
        scrollerRef.current,
        event.clientY,
        dragState,
        resolvedDeltaMs,
        durationMs,
        editPolicy,
        slotSnapMs,
      );
      const nextRefusedDrop = getRefusedDrop(dragState, event.clientX, event.clientY);

      setRefusedDrop(nextRefusedDrop);
      schedulePreviewUpdate(
        tracks === document.tracks ? null : tracks,
        snapResult.snapped && !nextRefusedDrop ? snapResult.timeMs : null,
      );
      return;
    }

    const edge = dragState.type === "resize-start" ? "start" : "end";
    const nextTimeMs =
      edge === "start" ? dragState.originalStartMs + deltaMs : dragState.originalEndMs + deltaMs;
    const snapResult = dragState.snapResolver(nextTimeMs);
    const tracks = getTimelineEditorResizeDragTracks(
      document.tracks,
      dragState.item,
      edge,
      snapResult.timeMs,
      durationMs,
      editPolicy,
      slotSnapMs,
      dragState.trimMode,
    );

    schedulePreviewUpdate(
      tracks === document.tracks ? null : tracks,
      snapResult.snapped ? snapResult.timeMs : null,
    );
  };

  const commitDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    endPan();
    setRefusedDrop(null);

    if (markerDragState && !readOnly) {
      const deltaMs = getTimelineEditorTimeFromDelta(
        getTimelineEditorPointerClientX(event) - markerDragState.startX,
        resolvedViewport.pixelsPerSecond,
      );
      const snapResolver = createTimelineEditorSnapResolver(
        document,
        resolvedSnap,
        resolvedViewport.pixelsPerSecond,
        { quantizeIntervalMs: slotSnapMs },
      );
      const snapResult = snapResolver(markerDragState.originalTimeMs + deltaMs);
      if (snapResult.timeMs === markerDragState.originalTimeMs) {
        cancelScheduledPreview();
        setDragState(null);
        setMarkerDragState(null);
        clearPreview();
        return;
      }
      const nextDocument = updateTimelineEditorMarker(
        document,
        markerDragState.marker.id,
        { timeMs: snapResult.timeMs },
        { durationMs, snapMs: nudgeMs },
      );

      if (nextDocument !== document) {
        commitDocument(nextDocument);
      }
    }

    if (dragState && !readOnly) {
      const tracks = getTimelineEditorDragCommitTracks(
        document,
        visibleTracks,
        scrollerRef.current,
        event,
        dragState,
        resolvedViewport.pixelsPerSecond,
        durationMs,
        editPolicy,
        slotSnapMs,
      );

      if (tracks !== document.tracks) {
        commitDocument(normalizeTimelineEditorDocument({ ...document, tracks }, { durationMs }));
      }
    }

    cancelScheduledPreview();
    setDragState(null);
    setMarkerDragState(null);
    rangeDragStateRef.current = null;
    scrubStateRef.current = null;
    setRangeDragState(null);
    setScrubState(null);
    clearPreview();
  };

  const cancelDrag = () => {
    endPan();
    setRefusedDrop(null);
    cancelScheduledPreview();
    setDragState(null);
    setMarkerDragState(null);
    rangeDragStateRef.current = null;
    scrubStateRef.current = null;
    setRangeDragState(null);
    setScrubState(null);
    clearPreview();
  };

  const handleScroll = (event: React.UIEvent<HTMLDivElement>) => {
    setMeasuredViewport({
      scrollLeftPx: event.currentTarget.scrollLeft,
      scrollTopPx: event.currentTarget.scrollTop,
      widthPx: event.currentTarget.clientWidth,
      heightPx: event.currentTarget.clientHeight,
    });
    onViewportChange?.({
      ...resolvedViewport,
      scrollLeftMs: getTimelineEditorScrollLeftMs(
        event.currentTarget.scrollLeft,
        resolvedViewport.pixelsPerSecond,
        durationMs,
      ),
    });
  };

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;

    if (!scroller || followCurrentTime !== "keep-visible" || durationMs <= 0) {
      return;
    }

    const playheadX =
      timelineEditorTrackHeaderWidthPx +
      (clampTimelineEditorTime(document.currentTimeMs ?? 0, 0, durationMs) / durationMs) *
        timelineWidthPx;
    const marginPx = 64;
    const safeLeft = scroller.scrollLeft + marginPx;
    const safeRight = scroller.scrollLeft + scroller.clientWidth - marginPx;
    let nextScrollLeft = scroller.scrollLeft;

    if (playheadX < safeLeft) {
      nextScrollLeft = playheadX - marginPx;
    } else if (playheadX > safeRight) {
      nextScrollLeft = playheadX - scroller.clientWidth + marginPx;
    }

    nextScrollLeft = clampTimelineEditorTime(
      nextScrollLeft,
      0,
      Math.max(0, scroller.scrollWidth - scroller.clientWidth),
    );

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
    onViewportChange?.({
      ...resolvedViewport,
      scrollLeftMs: getTimelineEditorScrollLeftMs(
        nextScrollLeft,
        resolvedViewport.pixelsPerSecond,
        durationMs,
      ),
    });
  }, [
    document.currentTimeMs,
    durationMs,
    followCurrentTime,
    measuredViewport.widthPx,
    onViewportChange,
    resolvedViewport,
    setMeasuredViewport,
    timelineWidthPx,
  ]);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || !isTimelineEditorPrimaryPointerButton(event)) {
      return;
    }

    const target = event.target instanceof Element ? event.target : null;

    if (target?.closest("[data-slot='timeline-editor-ruler-lane']")) {
      return;
    }

    if (
      target?.closest("[data-slot='timeline-editor-track']") &&
      !target.closest("[data-slot='timeline-editor-clip']")
    ) {
      if (event.shiftKey) {
        const trackElement = target.closest<HTMLElement>("[data-slot='timeline-editor-track']");
        beginRangeSelection(event, trackElement?.dataset["trackId"]);
        return;
      }

      beginTimelineScrub(event);
      commitSelection(defaultTimelineEditorSelection);
    }
  };

  const handlePointerDownCapture = (event: React.PointerEvent<HTMLDivElement>) => {
    const target = event.target instanceof Element ? event.target : null;

    if (
      event.defaultPrevented ||
      !isTimelineEditorPrimaryPointerButton(event) ||
      target?.closest("[data-slot='timeline-editor-ruler']") ||
      target?.closest("[data-slot='timeline-editor-track-header']")
    ) {
      return;
    }

    if (tool === "pan") {
      if (!target?.closest("button, input, select, a")) {
        beginPan(event);
      }

      return;
    }

    if (target?.closest("[data-slot='timeline-editor-clip']")) {
      return;
    }

    const trackElement = target?.closest<HTMLElement>("[data-slot='timeline-editor-track']");
    const trackId = trackElement?.dataset["trackId"];

    if (!trackId) {
      return;
    }

    const visibleTrack = visibleTracks.find(
      (entry) => entry.type === "track" && entry.track.id === trackId,
    );

    if (!visibleTrack || visibleTrack.type !== "track" || visibleTrack.locked) {
      return;
    }

    if (event.shiftKey) {
      beginRangeSelection(event, trackId);
      return;
    }

    event.stopPropagation();
    beginTimelineScrub(event);
    commitSelection(defaultTimelineEditorSelection);
  };

  const handleMouseDownCapture = (event: React.MouseEvent<HTMLDivElement>) => {
    const trackId = getTimelineEditorEventTrackId(event);

    if (event.defaultPrevented || event.button !== 0 || !trackId || tool === "pan") {
      return;
    }

    const visibleTrack = visibleTracks.find(
      (entry) => entry.type === "track" && entry.track.id === trackId,
    );

    if (!visibleTrack || visibleTrack.type !== "track" || visibleTrack.locked) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    if (event.shiftKey) {
      const startTimeMs = snapTimelineEditorTime(getTimeAtClientX(event.clientX), nudgeMs);
      const nextRangeDragState = { startTimeMs, trackId };
      mouseRangeDragStateRef.current = nextRangeDragState;
      commitSelection({
        ...selection,
        itemIds: [],
        anchorItemId: undefined,
        trackIds: [trackId],
        range: { startMs: startTimeMs, endMs: startTimeMs },
      });
      return;
    }

    mouseScrubbingRef.current = true;
    commitCurrentTimeAtClientX(event.clientX);
    commitSelection(defaultTimelineEditorSelection);
  };

  const handleMouseMove = (event: React.MouseEvent<HTMLDivElement>) => {
    const mouseRangeDragState = mouseRangeDragStateRef.current;

    if (mouseRangeDragState) {
      const timeMs = snapTimelineEditorTime(getTimeAtClientX(event.clientX), nudgeMs);
      commitSelection({
        ...selection,
        itemIds: [],
        anchorItemId: undefined,
        trackIds: mouseRangeDragState.trackId ? [mouseRangeDragState.trackId] : undefined,
        range: normalizeTimelineEditorDragRange(mouseRangeDragState.startTimeMs, timeMs),
      });
      return;
    }

    if (mouseScrubbingRef.current) {
      commitCurrentTimeAtClientX(event.clientX);
    }
  };

  const clearMouseInteraction = () => {
    mouseRangeDragStateRef.current = null;
    mouseScrubbingRef.current = false;
  };

  const handleNativeWheel = useCallback(
    (event: WheelEvent) => {
      if (event.defaultPrevented || !event.cancelable) {
        return;
      }

      const scroller = scrollerRef.current;

      if (!scroller) {
        return;
      }

      if (!event.ctrlKey) {
        const deltaX = getTimelineEditorWheelDeltaPx(event.deltaX, event.deltaMode, scroller);
        const deltaY = getTimelineEditorWheelDeltaPx(event.deltaY, event.deltaMode, scroller);

        if (event.shiftKey) {
          const verticalDeltaPx = deltaY || deltaX;

          if (verticalDeltaPx === 0) {
            return;
          }

          event.preventDefault();
          scroller.scrollTop += verticalDeltaPx;
          return;
        }

        const horizontalDeltaPx = deltaX + deltaY;

        // With the whole duration in view there is nothing to scroll sideways, so the wheel
        // keeps its usual meaning: tracks first, then the page.
        if (horizontalDeltaPx === 0 || scroller.scrollWidth <= scroller.clientWidth) {
          return;
        }

        event.preventDefault();
        scroller.scrollLeft += horizontalDeltaPx;
        return;
      }

      event.preventDefault();
      const direction = event.deltaY < 0 ? 1 : -1;
      const nextPixelsPerSecond = getNextTimelineEditorPixelsPerSecond(
        resolvedViewport.pixelsPerSecond,
        direction,
        minPixelsPerSecond,
      );

      if (nextPixelsPerSecond === resolvedViewport.pixelsPerSecond) {
        return;
      }

      const scrollerRect = scroller.getBoundingClientRect();
      const offsetX = clampTimelineEditorTime(
        event.clientX - scrollerRect.left,
        0,
        scroller.clientWidth,
      );
      const timeMs = clampTimelineEditorTime(
        ((scroller.scrollLeft + offsetX - timelineEditorTrackHeaderWidthPx) /
          Math.max(Number.EPSILON, resolvedViewport.pixelsPerSecond)) *
          1_000,
        0,
        durationMs,
      );
      pendingWheelZoomRef.current = { offsetX, timeMs };
      onViewportChange?.({
        ...resolvedViewport,
        pixelsPerSecond: nextPixelsPerSecond,
      });
    },
    [durationMs, minPixelsPerSecond, onViewportChange, resolvedViewport],
  );

  useEffect(() => {
    const scroller = scrollerRef.current;

    if (!scroller) {
      return;
    }

    scroller.addEventListener("wheel", handleNativeWheel, { passive: false });

    return () => {
      scroller.removeEventListener("wheel", handleNativeWheel);
    };
  }, [handleNativeWheel]);

  useEffect(() => {
    const scroller = scrollerRef.current;

    if (!scroller) {
      return;
    }

    const handleNativeMouseDown = (event: MouseEvent) => {
      const trackId = getTimelineEditorNativeEventTrackId(event);

      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        !trackId ||
        tool === "pan" ||
        (event.target instanceof Element &&
          (event.target.closest("[data-slot='timeline-editor-clip']") ||
            event.target.closest("[data-slot='timeline-editor-track-header']")))
      ) {
        return;
      }

      const visibleTrack = visibleTracks.find(
        (entry) => entry.type === "track" && entry.track.id === trackId,
      );

      if (!visibleTrack || visibleTrack.type !== "track" || visibleTrack.locked) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();

      if (event.shiftKey) {
        const startTimeMs = snapTimelineEditorTime(getTimeAtClientX(event.clientX), nudgeMs);
        mouseRangeDragStateRef.current = { startTimeMs, trackId };
        commitSelection({
          ...selection,
          itemIds: [],
          anchorItemId: undefined,
          trackIds: [trackId],
          range: { startMs: startTimeMs, endMs: startTimeMs },
        });
        return;
      }

      mouseScrubbingRef.current = true;
      commitCurrentTimeAtClientX(event.clientX);
      commitSelection(defaultTimelineEditorSelection);
    };

    const handleNativeMouseMove = (event: MouseEvent) => {
      const mouseRangeDragState = mouseRangeDragStateRef.current;

      if (mouseRangeDragState) {
        const timeMs = snapTimelineEditorTime(getTimeAtClientX(event.clientX), nudgeMs);
        commitSelection({
          ...selection,
          itemIds: [],
          anchorItemId: undefined,
          trackIds: mouseRangeDragState.trackId ? [mouseRangeDragState.trackId] : undefined,
          range: normalizeTimelineEditorDragRange(mouseRangeDragState.startTimeMs, timeMs),
        });
        return;
      }

      if (mouseScrubbingRef.current) {
        commitCurrentTimeAtClientX(event.clientX);
      }
    };

    scroller.addEventListener("mousedown", handleNativeMouseDown, true);
    window.addEventListener("mousemove", handleNativeMouseMove);
    window.addEventListener("mouseup", clearMouseInteraction);

    return () => {
      scroller.removeEventListener("mousedown", handleNativeMouseDown, true);
      window.removeEventListener("mousemove", handleNativeMouseMove);
      window.removeEventListener("mouseup", clearMouseInteraction);
    };
  }, [
    commitSelection,
    commitCurrentTimeAtClientX,
    getTimeAtClientX,
    nudgeMs,
    selection,
    tool,
    visibleTracks,
  ]);

  const beginMarkerDrag = (
    marker: TimelineEditorMarker,
    event: React.PointerEvent<HTMLDivElement>,
  ) => {
    captureTimelineEditorPointer(event.currentTarget, event.pointerId);
    const nextDocument = setTimelineEditorCurrentTime(document, marker.timeMs, {
      durationMs,
      snapMs: nudgeMs,
    });
    onCurrentTimeChange?.(nextDocument.currentTimeMs ?? 0);
    if (nextDocument !== document) {
      commitDocument(nextDocument);
    }
    commitSelection({ ...selection, markerIds: [marker.id] });
    setMarkerDragState({
      marker,
      startX: getTimelineEditorPointerClientX(event),
      originalTimeMs: marker.timeMs,
    });
  };

  const beginClipMove = (
    item: TimelineEditorItem<TItemData>,
    track: TimelineEditorTrack<TTrackData, TItemData>,
    locked: boolean,
    event: React.PointerEvent<HTMLDivElement>,
  ) => {
    if (locked || event.button !== 0) {
      return;
    }

    event.stopPropagation();

    if (tool === "blade") {
      const timeMs = getTimeAtClientX(event.clientX);
      const tracks = splitTimelineEditorItems(
        document.tracks,
        getTimelineEditorGroupedItemIdsFromIndex(documentIndex, [item.id]),
        timeMs,
        {
          durationMs,
          editPolicy,
          minItemDurationMs,
          snapMs: nudgeMs,
        },
      );

      if (tracks !== document.tracks) {
        commitDocument(normalizeTimelineEditorDocument({ ...document, tracks }, { durationMs }));
      }

      return;
    }

    if (tool === "trim" || tool === "ripple-trim") {
      const bounds = event.currentTarget.getBoundingClientRect();
      const nearStart = event.clientX < bounds.left + bounds.width / 2;
      beginClipResize(tool === "trim" && nearStart ? "start" : "end", item, locked, event);
      return;
    }

    captureTimelineEditorPointer(event.currentTarget, event.pointerId);
    selectItem(item, track, event);
    const activeSelection = getTimelineEditorGroupedItemIdsFromIndex(
      documentIndex,
      selectedIds.has(item.id) ? selection.itemIds : [item.id],
    );
    const activeSelectionIds = new Set(activeSelection);
    const originalItems = activeSelection.flatMap((itemId) => {
      const selectedItem = documentIndex.itemById.get(itemId);
      return selectedItem ? [selectedItem] : [];
    });
    setDragState({
      type: "move",
      itemId: item.id,
      startX: getTimelineEditorPointerClientX(event),
      originalItems,
      movingItemIds: activeSelectionIds,
      sourceTrackId: documentIndex.trackByItemId.get(item.id)?.id ?? item.trackId,
      snapResolver: createTimelineEditorSnapResolver(
        document,
        resolvedSnap,
        resolvedViewport.pixelsPerSecond,
        { excludeItemIds: activeSelectionIds, quantizeIntervalMs: slotSnapMs },
      ),
    });
  };

  const beginClipResize = (
    edge: "start" | "end",
    item: TimelineEditorItem<TItemData>,
    locked: boolean,
    event: React.PointerEvent<HTMLElement>,
  ) => {
    // The blade also cuts close to an edge: leave the event to the clip.
    if (locked || event.button !== 0 || tool === "blade") {
      return;
    }

    event.stopPropagation();
    captureTimelineEditorPointer(event.currentTarget, event.pointerId);
    commitSelection({ itemIds: [item.id], anchorItemId: item.id });
    setDragState({
      type: edge === "start" ? "resize-start" : "resize-end",
      item,
      trackId: documentIndex.trackByItemId.get(item.id)?.id ?? item.trackId,
      startX: getTimelineEditorPointerClientX(event),
      originalStartMs: item.startMs,
      originalEndMs: getTimelineEditorItemEndMs(item),
      trimMode: tool === "ripple-trim" ? "ripple" : "normal",
      snapResolver: createTimelineEditorSnapResolver(
        document,
        resolvedSnap,
        resolvedViewport.pixelsPerSecond,
        { excludeItemIds: [item.id], quantizeIntervalMs: slotSnapMs },
      ),
    });
  };

  const value = useMemo(
    () =>
      ({
        beginClipMove,
        beginClipResize,
        beginMarkerDrag,
        beginRangeSelection,
        beginTimelineScrub,
        cancelDrag,
        clearMouseInteraction,
        clearPreview,
        commitCurrentTimeAtClientX,
        commitDocument,
        commitDrag,
        commitSelection,
        document,
        documentIndex,
        durationMs,
        editorWidthPx,
        frameDurationMs,
        getItemContextMenuItems,
        getTimelineContextMenuContext,
        getTimelineContextMenuItems,
        getTrackGroupContextMenuItems,
        getTrackContextMenuItems,
        handleKeyDown,
        handleMouseDownCapture,
        handleMouseMove,
        handlePointerDown,
        handlePointerDownCapture,
        handlePointerMove,
        handleScroll,
        measuredViewport,
        nudgeMs,
        previewTracks,
        readOnly,
        renderDocument,
        renderItem,
        renderTrackGroupHeader,
        renderTrackHeader,
        resolvedHotkeys,
        resolvedSnap,
        schedulePreviewUpdate,
        scrollerRef,
        selectItem,
        pinnedItemIds,
        selectedIds,
        setFocusedItemId,
        selectedItems,
        selection,
        snapGuideMs,
        timeMode: resolvedTimeMode,
        ticks,
        timelineWidthPx,
        tool,
        viewport: resolvedViewport,
        virtualization: resolvedVirtualization,
        visibleRange,
        visibleTracks,
      }) satisfies TimelineEditorContextValue<TTrackData, TItemData>,
    [
      beginClipMove,
      beginClipResize,
      beginMarkerDrag,
      beginRangeSelection,
      beginTimelineScrub,
      cancelDrag,
      clearPreview,
      commitCurrentTimeAtClientX,
      commitDocument,
      commitDrag,
      commitSelection,
      document,
      documentIndex,
      durationMs,
      editorWidthPx,
      frameDurationMs,
      getItemContextMenuItems,
      getTimelineContextMenuItems,
      getTrackGroupContextMenuItems,
      getTrackContextMenuItems,
      handleKeyDown,
      measuredViewport,
      nudgeMs,
      previewTracks,
      readOnly,
      renderDocument,
      renderItem,
      renderTrackGroupHeader,
      renderTrackHeader,
      resolvedHotkeys,
      resolvedSnap,
      resolvedVirtualization,
      schedulePreviewUpdate,
      pinnedItemIds,
      selectedIds,
      selectedItems,
      selection,
      snapGuideMs,
      resolvedTimeMode,
      ticks,
      timelineWidthPx,
      tool,
      resolvedViewport,
      visibleRange,
      visibleTracks,
    ],
  );

  const latestClipStateRef = useRef({
    beginClipMove,
    beginClipResize,
    commitSelection,
    document,
    documentIndex,
    getItemContextMenuItems,
    selectedIds,
    selectedItems,
    selection,
  });
  useLayoutEffect(() => {
    latestClipStateRef.current = {
      beginClipMove,
      beginClipResize,
      commitSelection,
      document,
      documentIndex,
      getItemContextMenuItems,
      selectedIds,
      selectedItems,
      selection,
    };
  });
  const clipActions = useMemo(
    () =>
      ({
        beginClipMove: (item, track, locked, event) =>
          latestClipStateRef.current.beginClipMove(item, track as never, locked, event),
        beginClipResize: (edge, item, locked, event) =>
          latestClipStateRef.current.beginClipResize(edge, item, locked, event),
        selectItemByKeyboard: (item, additive) => {
          const latest = latestClipStateRef.current;
          const itemIds = getTimelineEditorGroupedItemIdsFromIndex(latest.documentIndex, [item.id]);

          if (!additive) {
            latest.commitSelection({ itemIds, anchorItemId: item.id });
            return;
          }

          const toggled = new Set(itemIds);
          const kept = latest.selection.itemIds.filter((itemId) => !toggled.has(itemId));
          latest.commitSelection({
            itemIds: latest.selectedIds.has(item.id) ? kept : [...kept, ...itemIds],
            anchorItemId: item.id,
          });
        },
        selectItemForContextMenu: (item) => {
          const latest = latestClipStateRef.current;

          if (!latest.selectedIds.has(item.id)) {
            latest.commitSelection({ itemIds: [item.id], anchorItemId: item.id });
          }
        },
        getItemContextMenuItems: ({ durationMs: itemDurationMs, item, locked, track }) => {
          const latest = latestClipStateRef.current;

          if (!latest.getItemContextMenuItems) {
            return [];
          }

          // Opening the menu on an unselected clip selects it first (see
          // `selectItemForContextMenu`), so describe the selection the menu acts on.
          const isSelected = latest.selectedIds.has(item.id);

          return latest.getItemContextMenuItems({
            document: latest.document,
            durationMs: itemDurationMs,
            item,
            readOnly: locked,
            selected: true,
            selectedItems: isSelected ? latest.selectedItems : [item],
            selection: isSelected
              ? latest.selection
              : { itemIds: [item.id], anchorItemId: item.id },
            track: track as TimelineEditorTrack<TTrackData, TItemData>,
          });
        },
      }) satisfies Pick<
        TimelineEditorClipContextValue<TItemData>,
        | "beginClipMove"
        | "beginClipResize"
        | "getItemContextMenuItems"
        | "selectItemByKeyboard"
        | "selectItemForContextMenu"
      >,
    [],
  );
  const hasItemContextMenu = Boolean(getItemContextMenuItems);
  const pixelsPerSecond = resolvedViewport.pixelsPerSecond;
  const clipValue = useMemo(
    () =>
      ({
        ...clipActions,
        durationMs,
        hasItemContextMenu,
        pixelsPerSecond,
        readOnly,
        renderItem,
        selectedIds,
        timelineWidthPx,
      }) satisfies TimelineEditorClipContextValue<TItemData>,
    [
      clipActions,
      durationMs,
      hasItemContextMenu,
      pixelsPerSecond,
      readOnly,
      renderItem,
      selectedIds,
      timelineWidthPx,
    ],
  );

  return (
    <TimelineEditorContext.Provider value={value}>
      <TimelineEditorClipContext.Provider value={clipValue}>
        <TimelineEditorRefusedDropContext.Provider value={refusedDrop}>
          {children}
        </TimelineEditorRefusedDropContext.Provider>
      </TimelineEditorClipContext.Provider>
    </TimelineEditorContext.Provider>
  );
}
