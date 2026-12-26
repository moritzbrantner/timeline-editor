"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";

import { Badge, Button, Input, cn } from "@moritzbrantner/ui";

import {
  formatTimelineEditorTimeMs,
  type TimelineEditorItem,
  type TimelineEditorTrack,
} from "../../core";
import {
  getTimelineMediaTypeForAsset,
  isTimelineMediaType,
  type TimelineMediaType,
} from "../../media-types";
import { createTimelineWorkbenchItemId } from "./ids";
import type {
  TimelineWorkbenchAsset,
  TimelineWorkbenchImportSource,
  TimelineWorkbenchImportState,
} from "./types";

export const timelineWorkbenchAssetDragDataType = "application/x-timeline-workbench-asset-id";

export function canPlaceTimelineWorkbenchAssetOnTrack<TTrackData, TItemData, TAssetData>(
  asset: TimelineWorkbenchAsset<TAssetData>,
  track: TimelineEditorTrack<TTrackData, TItemData>,
) {
  if (track.locked) {
    return false;
  }

  if (track.kind) {
    return asset.kind === track.kind;
  }

  return !track.acceptsItemKinds || !asset.kind || track.acceptsItemKinds.includes(asset.kind);
}

export function getTimelineWorkbenchAssetBrowserItems<TAssetData>(
  assets: Array<TimelineWorkbenchAsset<TAssetData>>,
) {
  return assets.map((asset) => {
    const mediaType = getTimelineMediaTypeForAsset(asset);

    return {
      id: asset.id,
      name: asset.label,
      type: "file",
      description: asset.description ?? mediaType ?? asset.kind,
      metadata: {
        Duration: formatTimelineEditorTimeMs(asset.durationMs),
        Kind: asset.kind ?? "item",
        ...(mediaType ? { "Media Type": mediaType } : {}),
        ...getTimelineWorkbenchMediaAssetMetadata(asset, mediaType),
      },
    };
  });
}

function getTimelineWorkbenchMediaAssetMetadata<TAssetData>(
  asset: TimelineWorkbenchAsset<TAssetData>,
  mediaType: TimelineMediaType | undefined,
) {
  if (mediaType === "audio") {
    return getTimelineWorkbenchAudioAssetMetadata(asset);
  }

  if (mediaType === "video") {
    return getTimelineWorkbenchVideoAssetMetadata(asset);
  }

  if (mediaType === "image") {
    return getTimelineWorkbenchImageAssetMetadata(asset);
  }

  if (mediaType === "text") {
    return getTimelineWorkbenchTextAssetMetadata(asset);
  }

  return {};
}

function getTimelineWorkbenchAudioAssetMetadata<TAssetData>(
  asset: TimelineWorkbenchAsset<TAssetData>,
) {
  const data = getTimelineWorkbenchAssetMetadataData(asset);
  const sourceMetadata = getTimelineWorkbenchAssetSourceMetadata(data);
  const channels = toTimelineWorkbenchMetadataNumber(data?.channels ?? sourceMetadata?.channels);
  const sampleRate = toTimelineWorkbenchMetadataNumber(
    data?.sampleRate ?? sourceMetadata?.sampleRate,
  );

  return {
    ...getTimelineWorkbenchSourceAssetMetadata(data),
    ...(channels !== undefined ? { Channels: `${Math.round(channels)} ch` } : {}),
    ...(sampleRate !== undefined
      ? { "Sample Rate": formatTimelineWorkbenchSampleRate(sampleRate) }
      : {}),
  };
}

function getTimelineWorkbenchVideoAssetMetadata<TAssetData>(
  asset: TimelineWorkbenchAsset<TAssetData>,
) {
  const data = getTimelineWorkbenchAssetMetadataData(asset);
  const sourceMetadata = getTimelineWorkbenchAssetSourceMetadata(data);
  const width = toTimelineWorkbenchMetadataNumber(data?.width ?? sourceMetadata?.width);
  const height = toTimelineWorkbenchMetadataNumber(data?.height ?? sourceMetadata?.height);
  const frameRate = toTimelineWorkbenchMetadataNumber(
    data?.frameRate ??
      getTimelineWorkbenchNestedMetadata(data, "frameRate") ??
      sourceMetadata?.frameRate,
  );
  const thumbnailCount = Array.isArray(data?.thumbnails)
    ? data.thumbnails.length
    : toTimelineWorkbenchMetadataNumber(sourceMetadata?.thumbnailCount);

  return {
    ...getTimelineWorkbenchSourceAssetMetadata(data),
    ...(width !== undefined && height !== undefined
      ? { Dimensions: formatTimelineWorkbenchDimensions(width, height) }
      : {}),
    ...(frameRate !== undefined
      ? { "Frame Rate": formatTimelineWorkbenchFrameRate(frameRate) }
      : {}),
    ...(thumbnailCount !== undefined && thumbnailCount > 0
      ? { Thumbnails: `${Math.round(thumbnailCount)}` }
      : {}),
  };
}

function getTimelineWorkbenchImageAssetMetadata<TAssetData>(
  asset: TimelineWorkbenchAsset<TAssetData>,
) {
  const data = getTimelineWorkbenchAssetMetadataData(asset);
  const sourceMetadata = getTimelineWorkbenchAssetSourceMetadata(data);
  const width = toTimelineWorkbenchMetadataNumber(data?.width ?? sourceMetadata?.width);
  const height = toTimelineWorkbenchMetadataNumber(data?.height ?? sourceMetadata?.height);

  return {
    ...getTimelineWorkbenchSourceAssetMetadata(data),
    ...(width !== undefined && height !== undefined
      ? { Dimensions: formatTimelineWorkbenchDimensions(width, height) }
      : {}),
  };
}

function getTimelineWorkbenchTextAssetMetadata<TAssetData>(
  asset: TimelineWorkbenchAsset<TAssetData>,
) {
  const data = getTimelineWorkbenchAssetMetadataData(asset);
  const sourceMetadata = getTimelineWorkbenchAssetSourceMetadata(data);
  const format = getTimelineWorkbenchMetadataString(data?.format ?? sourceMetadata?.format);
  const language = getTimelineWorkbenchMetadataString(data?.language ?? sourceMetadata?.language);
  const cueCount = Array.isArray(data?.cues)
    ? data.cues.length
    : toTimelineWorkbenchMetadataNumber(sourceMetadata?.cueCount);

  return {
    ...getTimelineWorkbenchSourceAssetMetadata(data),
    ...(format ? { Format: format.toUpperCase() } : {}),
    ...(language ? { Language: language } : {}),
    ...(cueCount !== undefined ? { Cues: `${Math.round(cueCount)}` } : {}),
  };
}

function getTimelineWorkbenchSourceAssetMetadata(data: Record<string, unknown> | undefined) {
  const source = getTimelineWorkbenchAssetSource(data);
  const sourceMetadata = getTimelineWorkbenchAssetSourceMetadata(data);
  const size = toTimelineWorkbenchMetadataNumber(sourceMetadata?.size);

  return {
    ...(typeof source?.label === "string" && source.label ? { Source: source.label } : {}),
    ...(typeof source?.mimeType === "string" && source.mimeType
      ? { "MIME Type": source.mimeType }
      : {}),
    ...(size !== undefined ? { Size: formatTimelineWorkbenchAssetFileSize(size) } : {}),
  };
}

function getTimelineWorkbenchAssetMetadataData<TAssetData>(
  asset: TimelineWorkbenchAsset<TAssetData>,
): Record<string, unknown> | undefined {
  return asset.data && typeof asset.data === "object" && !Array.isArray(asset.data)
    ? (asset.data as Record<string, unknown>)
    : undefined;
}

function getTimelineWorkbenchAssetSource(data: Record<string, unknown> | undefined) {
  return data?.source && typeof data.source === "object" && !Array.isArray(data.source)
    ? (data.source as { label?: unknown; mimeType?: unknown; metadata?: unknown })
    : undefined;
}

function getTimelineWorkbenchAssetSourceMetadata(data: Record<string, unknown> | undefined) {
  const sourceMetadata = getTimelineWorkbenchAssetSource(data)?.metadata;

  return sourceMetadata && typeof sourceMetadata === "object" && !Array.isArray(sourceMetadata)
    ? (sourceMetadata as Record<string, unknown>)
    : undefined;
}

function getTimelineWorkbenchNestedMetadata(
  data: Record<string, unknown> | undefined,
  key: string,
) {
  return data?.data && typeof data.data === "object" && !Array.isArray(data.data)
    ? (data.data as Record<string, unknown>)[key]
    : undefined;
}

function toTimelineWorkbenchMetadataNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function getTimelineWorkbenchMetadataString(value: unknown) {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function formatTimelineWorkbenchDimensions(width: number, height: number) {
  return `${Math.round(width)} x ${Math.round(height)}`;
}

function formatTimelineWorkbenchFrameRate(frameRate: number) {
  return `${Math.round(frameRate * 100) / 100} fps`;
}

function formatTimelineWorkbenchSampleRate(sampleRate: number) {
  return sampleRate >= 1_000
    ? `${Math.round(sampleRate / 100) / 10} kHz`
    : `${Math.round(sampleRate)} Hz`;
}

function formatTimelineWorkbenchAssetFileSize(size: number) {
  if (size < 1_024) {
    return `${Math.round(size)} B`;
  }

  if (size < 1_024 * 1_024) {
    return `${Math.round((size / 1_024) * 10) / 10} KB`;
  }

  return `${Math.round((size / (1_024 * 1_024)) * 10) / 10} MB`;
}

function formatTimelineWorkbenchImportProgress(
  progress: NonNullable<TimelineWorkbenchImportState["progress"]>,
) {
  const completed =
    progress.completed !== undefined && progress.total
      ? ` ${Math.round(Math.min(1, Math.max(0, progress.completed / progress.total)) * 100)}%`
      : "";
  const message = progress.message ? ` · ${progress.message}` : "";

  return `${progress.phase}${completed}${message}`;
}

function formatTimelineWorkbenchImportWarnings(warnings: string[]) {
  if (warnings.length === 1) {
    return warnings[0];
  }

  return `${warnings.length} import warnings · ${warnings[0]}`;
}

export function createTimelineWorkbenchItemFromAsset<TItemData, TAssetData>(
  asset: TimelineWorkbenchAsset<TAssetData>,
  placement: { trackId: string; timeMs: number },
  options: {
    createItemId?: (asset: TimelineWorkbenchAsset<TAssetData>) => string;
  } = {},
): TimelineEditorItem<TItemData> {
  const mediaType = isTimelineMediaType(asset.mediaType) ? asset.mediaType : undefined;

  return {
    id: createTimelineWorkbenchItemId(asset, options.createItemId),
    trackId: placement.trackId,
    label: asset.label,
    startMs: placement.timeMs,
    durationMs: asset.durationMs,
    kind: asset.kind,
    color: asset.color,
    data: getTimelineWorkbenchAssetData<TItemData, TAssetData>(asset, mediaType),
  };
}

function getTimelineWorkbenchAssetData<TItemData, TAssetData>(
  asset: TimelineWorkbenchAsset<TAssetData>,
  mediaType?: TimelineMediaType,
): TItemData | undefined {
  if (asset.data !== undefined) {
    return asset.data as unknown as TItemData;
  }

  return mediaType ? ({ mediaType } as TItemData) : undefined;
}

type TimelineWorkbenchAssetsPanelProps<TAssetData> = {
  assets: Array<TimelineWorkbenchAsset<TAssetData>>;
  className?: string;
  tracks: Array<TimelineEditorTrack<Record<string, unknown>, unknown>>;
  selectedTrack?: TimelineEditorTrack<Record<string, unknown>, unknown>;
  readOnly: boolean;
  /** What the last action did; on a phone this panel covers the timeline that shows it. */
  message?: string;
  acceptedImportTypes?: string[];
  allowUrlImport?: boolean;
  importState?: TimelineWorkbenchImportState;
  renderAsset?: (asset: TimelineWorkbenchAsset<TAssetData>) => ReactNode;
  onMinimize?: () => void;
  onImportAssets?: (sources: TimelineWorkbenchImportSource[]) => void | Promise<void>;
  onImportCancel?: () => void;
  onImportRetry?: () => void;
  onImportStateClear?: () => void;
  onInsertAsset: (asset: TimelineWorkbenchAsset<TAssetData>) => void;
  onAssetDragEnd?: () => void;
  onAssetDragStart?: (asset: TimelineWorkbenchAsset<TAssetData>) => void;
};

export function TimelineWorkbenchAssetsPanel<TAssetData>({
  assets,
  className,
  tracks,
  selectedTrack,
  readOnly,
  message,
  acceptedImportTypes,
  allowUrlImport = false,
  importState = { status: "idle" },
  renderAsset,
  onMinimize,
  onImportAssets,
  onImportCancel,
  onImportRetry,
  onImportStateClear,
  onInsertAsset,
  onAssetDragEnd,
  onAssetDragStart,
}: TimelineWorkbenchAssetsPanelProps<TAssetData>) {
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState("");
  const [mediaTypeFilter, setMediaTypeFilter] = useState("");
  const [compatibleOnly, setCompatibleOnly] = useState(false);
  const [urlImportValue, setUrlImportValue] = useState("");
  const [urlImportError, setUrlImportError] = useState("");
  const panelContentRef = useRef<HTMLDivElement | null>(null);
  const assetDescriptionIdPrefix = `timeline-workbench-asset-${useId().replaceAll(":", "")}`;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const suppressAssetActivationUntilRef = useRef(0);
  const filterOptions = useMemo(
    () => ({
      kinds: [...new Set(assets.map((asset) => asset.kind).filter(Boolean))].sort(),
      mediaTypes: [
        ...new Set(assets.map((asset) => getTimelineMediaTypeForAsset(asset)).filter(Boolean)),
      ].sort(),
    }),
    [assets],
  );
  // Without media types beyond the kinds, a second select would only repeat the first.
  const showMediaTypeFilter = filterOptions.mediaTypes.some(
    (mediaType) => !filterOptions.kinds.includes(mediaType),
  );
  const filteredAssets = assets.filter((asset) => {
    const mediaType = getTimelineMediaTypeForAsset(asset);
    const status = getTimelineWorkbenchAssetCompatibility(asset, tracks, selectedTrack);
    const queryText = [asset.label, asset.description, asset.kind, mediaType]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    return (
      (!query.trim() || queryText.includes(query.trim().toLowerCase())) &&
      (!kindFilter || asset.kind === kindFilter) &&
      (!mediaTypeFilter || mediaType === mediaTypeFilter) &&
      (!compatibleOnly ||
        (selectedTrack
          ? canPlaceTimelineWorkbenchAssetOnTrack(asset, selectedTrack)
          : status.compatible))
    );
  });
  const assetBrowserItems = getTimelineWorkbenchAssetBrowserItems(filteredAssets);
  const assetBrowserItemLookup = new Map(assetBrowserItems.map((item) => [item.id, item]));
  const clearFilters = () => {
    setQuery("");
    setKindFilter("");
    setMediaTypeFilter("");
    setCompatibleOnly(false);
  };
  const diagnosticSources = (importState.sources ?? []).filter(
    (source) => source.error || source.warnings?.length,
  );
  const handleFileImport = (files: FileList | null) => {
    const selectedFiles = Array.from(files ?? []);

    if (selectedFiles.length === 0 || !onImportAssets) {
      return;
    }

    void onImportAssets(
      selectedFiles.map((file) => ({
        type: "file",
        file,
        label: file.name,
        metadata: {
          lastModified: file.lastModified,
          mimeType: file.type,
          size: file.size,
        },
      })),
    );
  };
  const handleUrlImport = async () => {
    const trimmedValue = urlImportValue.trim();

    if (!trimmedValue || !onImportAssets) {
      return;
    }

    let url: URL;

    try {
      url = new URL(trimmedValue);
    } catch {
      setUrlImportError("Enter a valid URL.");
      return;
    }

    const pathLabel = decodeURIComponent(url.pathname).split("/").slice().reverse().find(Boolean);
    const label = pathLabel || url.hostname || url.href;

    setUrlImportError("");
    await onImportAssets([
      {
        type: "url",
        url: url.href,
        label,
        metadata: {
          hostname: url.hostname,
          protocol: url.protocol,
        },
      },
    ]);
    setUrlImportValue("");
  };
  useEffect(() => {
    const ownerDocument = panelContentRef.current?.ownerDocument ?? document;
    const suppressClickThrough = (event: Event) => {
      const target = event.target;

      if (
        !(target instanceof Element) ||
        panelContentRef.current?.contains(target) ||
        !isTimelineWorkbenchAssetOverlayTarget(target)
      ) {
        return;
      }

      suppressAssetActivationUntilRef.current = Date.now() + 700;
    };

    ownerDocument.addEventListener("pointerdown", suppressClickThrough, true);
    ownerDocument.addEventListener("mousedown", suppressClickThrough, true);

    return () => {
      ownerDocument.removeEventListener("pointerdown", suppressClickThrough, true);
      ownerDocument.removeEventListener("mousedown", suppressClickThrough, true);
    };
  }, []);
  const isAssetActivationSuppressed = () => Date.now() < suppressAssetActivationUntilRef.current;

  return (
    <div data-slot="timeline-workbench-assets" className={cn("min-w-64", className)}>
      <div ref={panelContentRef} className="grid gap-3 p-3">
        <div className="flex items-center justify-between gap-3">
          <div className="text-sm font-medium">Assets</div>
          <div className="flex items-center gap-2">
            <Badge variant="secondary">{assets.length}</Badge>
            {onMinimize ? (
              <Button type="button" size="sm" variant="ghost" onClick={onMinimize}>
                Minimize
              </Button>
            ) : null}
          </div>
        </div>
        {assets.length > 0 && !readOnly ? (
          <p className="text-xs text-muted-foreground">
            {message || "Click to add at the playhead, or drag onto a track."}
          </p>
        ) : null}
        {onImportAssets ? (
          <div className="grid gap-2">
            <input
              ref={fileInputRef}
              data-slot="timeline-workbench-file-import"
              hidden
              type="file"
              multiple
              disabled={readOnly || importState.status === "importing"}
              accept={acceptedImportTypes?.join(",")}
              onChange={(event) => {
                handleFileImport(event.currentTarget.files);
                event.currentTarget.value = "";
              }}
            />
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={readOnly || importState.status === "importing"}
                onClick={() => fileInputRef.current?.click()}
              >
                {importState.status === "importing" ? "Importing..." : "Import files"}
              </Button>
              {importState.status === "importing" && importState.canCancel && onImportCancel ? (
                <Button type="button" size="sm" variant="ghost" onClick={onImportCancel}>
                  Cancel
                </Button>
              ) : null}
              {importState.status === "ready" && importState.sourceLabel ? (
                <span className="truncate text-xs text-muted-foreground">
                  Imported {importState.sourceLabel}
                </span>
              ) : null}
              {importState.status === "cancelled" && importState.sourceLabel ? (
                <span className="truncate text-xs text-muted-foreground">
                  Cancelled {importState.sourceLabel}
                </span>
              ) : null}
            </div>
            {importState.status === "importing" && importState.progress ? (
              <div
                data-slot="timeline-workbench-import-progress"
                className="text-xs text-muted-foreground"
              >
                {formatTimelineWorkbenchImportProgress(importState.progress)}
              </div>
            ) : null}
            {importState.warnings?.length ? (
              <div className="flex items-center justify-between gap-2 rounded border border-amber-500/40 bg-background px-2 py-1 text-xs text-amber-700 dark:text-amber-300">
                <div data-slot="timeline-workbench-import-warnings" className="min-w-0">
                  {formatTimelineWorkbenchImportWarnings(importState.warnings)}
                </div>
                {onImportStateClear ? (
                  <Button type="button" size="sm" variant="ghost" onClick={onImportStateClear}>
                    Clear
                  </Button>
                ) : null}
              </div>
            ) : null}
            {allowUrlImport && !readOnly ? (
              <form
                className="grid gap-1"
                onSubmit={(event) => {
                  event.preventDefault();
                  void handleUrlImport();
                }}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Input
                    data-slot="timeline-workbench-url-import"
                    aria-label="Import asset URL"
                    placeholder="https://example.com/media.mp4"
                    value={urlImportValue}
                    disabled={importState.status === "importing"}
                    onChange={(event) => {
                      setUrlImportValue(event.currentTarget.value);
                      if (urlImportError) {
                        setUrlImportError("");
                      }
                    }}
                  />
                  <Button
                    type="submit"
                    size="sm"
                    variant="outline"
                    disabled={!urlImportValue.trim() || importState.status === "importing"}
                  >
                    Import URL
                  </Button>
                </div>
                {urlImportError ? (
                  <div className="text-xs text-destructive">{urlImportError}</div>
                ) : null}
              </form>
            ) : null}
            {importState.status === "failed" ? (
              <div className="flex items-center justify-between gap-2 rounded border border-destructive/40 bg-background px-2 py-1 text-xs text-destructive">
                <span className="min-w-0 truncate">{importState.error ?? "Import failed."}</span>
                <span className="flex shrink-0 items-center gap-1">
                  {onImportRetry ? (
                    <Button type="button" size="sm" variant="ghost" onClick={onImportRetry}>
                      Retry
                    </Button>
                  ) : null}
                  {onImportStateClear ? (
                    <Button type="button" size="sm" variant="ghost" onClick={onImportStateClear}>
                      Clear
                    </Button>
                  ) : null}
                </span>
              </div>
            ) : null}
            {diagnosticSources.length > 0 ? (
              <div
                data-slot="timeline-workbench-import-source-states"
                className="grid gap-1 rounded border border-border bg-background p-2 text-xs text-muted-foreground"
              >
                {diagnosticSources.map((source) => (
                  <div key={source.id} className="grid gap-0.5">
                    <div
                      className={
                        source.error ? "text-destructive" : "text-amber-700 dark:text-amber-300"
                      }
                    >
                      {source.label}:{" "}
                      {source.error ??
                        (source.warnings?.length === 1
                          ? source.warnings[0]
                          : `${source.warnings?.length ?? 0} warnings`)}
                    </div>
                    {source.warnings && source.warnings.length > 1
                      ? source.warnings.map((warning, index) => (
                          <div key={`${source.id}-warning-${index}`} className="pl-2">
                            {warning}
                          </div>
                        ))
                      : null}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
        {assets.length > 0 ? (
          <div className="grid gap-2">
            <div className="flex flex-wrap gap-2">
              <Input
                className="h-8 min-w-24 flex-1 text-xs pointer-coarse:h-10"
                value={query}
                aria-label="Search assets"
                placeholder="Search assets"
                onChange={(event) => setQuery(event.currentTarget.value)}
              />
              <select
                data-slot="timeline-workbench-asset-kind-filter"
                aria-label="Filter assets by kind"
                className="h-8 min-w-0 rounded border bg-background px-2 text-xs pointer-coarse:h-10"
                value={kindFilter}
                onChange={(event) => setKindFilter(event.currentTarget.value)}
              >
                <option value="">All kinds ({assets.length})</option>
                {filterOptions.kinds.map((kind) => (
                  <option key={kind} value={kind}>
                    {kind} ({assets.filter((asset) => asset.kind === kind).length})
                  </option>
                ))}
              </select>
              {showMediaTypeFilter ? (
                <select
                  data-slot="timeline-workbench-asset-media-filter"
                  aria-label="Filter assets by media type"
                  className="h-8 min-w-0 rounded border bg-background px-2 text-xs pointer-coarse:h-10"
                  value={mediaTypeFilter}
                  onChange={(event) => setMediaTypeFilter(event.currentTarget.value)}
                >
                  <option value="">All media</option>
                  {filterOptions.mediaTypes.map((mediaType) => (
                    <option key={mediaType} value={mediaType}>
                      {mediaType}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>
            {selectedTrack || compatibleOnly ? (
              <label className="flex items-center justify-between gap-3 text-xs text-muted-foreground pointer-coarse:min-h-10">
                Compatible with selected track
                <input
                  type="checkbox"
                  checked={compatibleOnly}
                  onChange={(event) => setCompatibleOnly(event.currentTarget.checked)}
                />
              </label>
            ) : null}
            {filteredAssets.length === 0 ? (
              <div className="grid gap-2 rounded border border-border bg-background p-3 text-sm">
                <div className="text-muted-foreground">
                  0 of {assets.length} assets match filters
                </div>
                <Button type="button" size="sm" variant="outline" onClick={clearFilters}>
                  Clear filters
                </Button>
              </div>
            ) : null}
            {filteredAssets.map((asset, assetIndex) => {
              const assetBrowserItem = assetBrowserItemLookup.get(asset.id);
              const compatibility = getTimelineWorkbenchAssetCompatibility(
                asset,
                tracks,
                selectedTrack,
              );
              const startAssetDrag = (event: DragEvent<HTMLElement>) => {
                if (isTimelineWorkbenchAssetInteractiveTarget(event.target, event.currentTarget)) {
                  event.preventDefault();
                  return;
                }

                event.dataTransfer.effectAllowed = "copy";
                event.dataTransfer.setData(timelineWorkbenchAssetDragDataType, asset.id);
                event.dataTransfer.setData("text/plain", asset.label);
                onAssetDragStart?.(asset);
              };
              const prepareAssetDrag = (event: MouseEvent<HTMLElement>) => {
                if (
                  event.button === 0 &&
                  !readOnly &&
                  compatibility.compatible &&
                  !isTimelineWorkbenchAssetInteractiveTarget(event.target, event.currentTarget)
                ) {
                  onAssetDragStart?.(asset);
                }
              };
              const insertAsset = () => {
                if (!readOnly && compatibility.compatible && !isAssetActivationSuppressed()) {
                  onInsertAsset(asset);
                  onAssetDragEnd?.();
                }
              };
              const handleAssetClick = (event: MouseEvent<HTMLElement>) => {
                if (isTimelineWorkbenchAssetInteractiveTarget(event.target, event.currentTarget)) {
                  return;
                }

                insertAsset();
              };
              const handleAssetKeyDown = (event: KeyboardEvent<HTMLElement>) => {
                if (
                  event.defaultPrevented ||
                  isTimelineWorkbenchAssetInteractiveTarget(event.target, event.currentTarget) ||
                  (event.key !== "Enter" && event.key !== " ")
                ) {
                  return;
                }

                event.preventDefault();
                insertAsset();
              };

              const assetDescriptionId = `${assetDescriptionIdPrefix}-${assetIndex}`;

              return (
                <div
                  key={asset.id}
                  role="button"
                  tabIndex={readOnly || !compatibility.compatible ? -1 : 0}
                  aria-disabled={readOnly || !compatibility.compatible}
                  // Custom renderers may contain their own controls, so they keep `aria-label`.
                  aria-label={renderAsset ? asset.label : undefined}
                  aria-describedby={renderAsset ? undefined : assetDescriptionId}
                  className={cn(
                    "inline-flex h-auto w-full items-center justify-start rounded-md border border-border bg-background px-3 py-2 text-left text-sm transition-colors",
                    readOnly || !compatibility.compatible
                      ? "cursor-not-allowed opacity-50"
                      : "cursor-pointer hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                  )}
                  draggable={!readOnly && compatibility.compatible}
                  onClick={handleAssetClick}
                  onKeyDown={handleAssetKeyDown}
                  onMouseDown={prepareAssetDrag}
                  onDragStart={startAssetDrag}
                  onDragStartCapture={startAssetDrag}
                  onDragEnd={onAssetDragEnd}
                >
                  {/* WCAG 2.5.3: the default card names the asset by its label and describes it
                      with the visible details. */}
                  {renderAsset ? null : (
                    <span data-slot="timeline-workbench-asset-name" className="sr-only">
                      {asset.label}
                    </span>
                  )}
                  <div
                    id={renderAsset ? undefined : assetDescriptionId}
                    aria-hidden={renderAsset ? undefined : true}
                    className="grid gap-1"
                  >
                    {renderAsset ? (
                      renderAsset(asset)
                    ) : (
                      <>
                        <span className="font-medium">{assetBrowserItem?.name ?? asset.label}</span>
                        <span className="text-xs text-muted-foreground">
                          {assetBrowserItem?.description ?? asset.kind ?? "item"} ·{" "}
                          {formatTimelineEditorTimeMs(asset.durationMs)}
                        </span>
                        <TimelineWorkbenchAssetMetadata metadata={assetBrowserItem?.metadata} />
                      </>
                    )}
                    <span className="text-xs text-muted-foreground">{compatibility.label}</span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="text-sm text-muted-foreground">
            0 assets · {tracks.length} timeline {tracks.length === 1 ? "track" : "tracks"}
          </div>
        )}
      </div>
    </div>
  );
}

function TimelineWorkbenchAssetMetadata({ metadata }: { metadata?: Record<string, string> }) {
  const rows = Object.entries(metadata ?? {}).filter(
    ([label]) => label !== "Duration" && label !== "Kind" && label !== "Media Type",
  );

  if (rows.length === 0) {
    return null;
  }

  return (
    <dl data-slot="timeline-workbench-asset-metadata" className="grid gap-0.5 text-[10px]">
      {rows.map(([label, value]) => (
        <div key={label} className="grid grid-cols-[5rem_minmax(0,1fr)] gap-2">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="truncate text-muted-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function getTimelineWorkbenchAssetCompatibility<TAssetData>(
  asset: TimelineWorkbenchAsset<TAssetData>,
  tracks: Array<TimelineEditorTrack<Record<string, unknown>, unknown>>,
  selectedTrack?: TimelineEditorTrack<Record<string, unknown>, unknown>,
) {
  const selectedTrackCompatible = selectedTrack
    ? canPlaceTimelineWorkbenchAssetOnTrack(asset, selectedTrack)
    : false;
  const compatibleTrack = tracks.find((track) =>
    canPlaceTimelineWorkbenchAssetOnTrack(asset, track),
  );

  if (selectedTrackCompatible) {
    return { compatible: true, label: `Fits the selected track, ${selectedTrack?.label}` };
  }

  if (compatibleTrack) {
    return { compatible: true, label: `Goes on ${compatibleTrack.label}` };
  }

  return { compatible: false, label: `No track takes ${asset.kind ?? "this"} clips` };
}

function isTimelineWorkbenchAssetInteractiveTarget(
  target: EventTarget | null,
  currentTarget: EventTarget,
) {
  if (!(target instanceof Element) || !(currentTarget instanceof Element)) {
    return false;
  }

  const interactiveTarget = target.closest(
    "a,button,input,select,textarea,[role='button'],[role='menuitem'],[role='option'],[data-timeline-workbench-asset-action]",
  );

  return (
    Boolean(interactiveTarget) &&
    interactiveTarget !== currentTarget &&
    currentTarget.contains(interactiveTarget)
  );
}

function isTimelineWorkbenchAssetOverlayTarget(target: Element) {
  return Boolean(
    target.closest(
      [
        "[role='menu']",
        "[role='menuitem']",
        "[role='option']",
        "[role='listbox']",
        "[role='dialog']",
        "[data-radix-popper-content-wrapper]",
        "[data-slot='dropdown-menu-content']",
        "[data-slot='context-menu-content']",
        "[data-slot='popover-content']",
      ].join(","),
    ),
  );
}
