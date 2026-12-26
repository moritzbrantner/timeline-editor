# Timeline Workbench

`TimelineWorkbench` layers editing UI over the pure document operations. It
includes undo/redo, copy/cut/paste, split, duplicate, group/ungroup, marker
creation, track context actions, tool selection, configurable hotkeys, an
inspector, and snap-aware asset insertion.

Hosts can control document, selection, viewport, clipboard, hotkeys, snap state,
tool state, and history independently. If `history` is provided, undo/redo and
command application use that controlled history and report changes through
`onHistoryChange`. If it is omitted, the workbench keeps history internally.

Workbench assets are descriptive source records. Insertion resolves a compatible
unlocked track by `kind` and creates a timeline item unless `onAssetInsert` is
provided, in which case the host owns insertion.

File import is also host-owned. `TimelineWorkbench` exposes selected `File`
objects through `onImportAssets`, but it does not import browser files by itself.
URL import uses the same callback: pass `allowUrlImport` with `onImportAssets`
to expose compact URL controls that emit `TimelineWorkbenchImportSource`
entries with `type: "url"` and a normalized `url`. For common audio, video, and
image imports, use one shared source library with the unified resolver:

```tsx
import {
  TimelineWorkbench,
  createTimelineMediaImportResolver,
  createTimelineMediaSourceLibrary,
} from "@moritzbrantner/timeline-editor";

const sourceLibrary = createTimelineMediaSourceLibrary();

<TimelineWorkbench
  onImportAssets={createTimelineMediaImportResolver({ sourceLibrary })}
  // ...
/>;
```

The resolver is also available from
`@moritzbrantner/timeline-editor/media-import`:

```ts
import { createTimelineMediaImportResolver } from "@moritzbrantner/timeline-editor/media-import";
```

For host-owned file, URL, reference, split-package, and cleanup recipes, see
[Media Import Adoption](./media-import-adoption.md).

Call `sourceLibrary.dispose()` when the editing session is destroyed. The source
library keeps object URLs alive while hosts retain them and makes cleanup
idempotent. Lower-level helpers are still available:
`createTimelineAudioFileAsset(file)` from
`@moritzbrantner/timeline-editor/audio`, `createTimelineVideoFileAsset(file)`
from `@moritzbrantner/timeline-editor/video`, and
`createTimelineImageFileAsset(file)` from
`@moritzbrantner/timeline-editor/image`. Return helper results from
`onImportAssets` and the workbench will run their cleanup when those imported
sources are no longer mounted. Use `createTimelineMediaSourceRegistry()` for
older host code that owns source lifetimes outside the workbench import result.
`onImportAssets` receives an optional second argument with an `AbortSignal`,
`onProgress`, and `onWarning`. Hosts can ignore it, or use it to report
per-source progress and recoverable warnings. The assets panel surfaces progress,
all failed or warned sources, retry and clear actions, and a cancel action while
an import is active. `TimelineWorkbenchImportSourceState.metadata` preserves
host-provided or result-provided source metadata for custom diagnostics.

Hosts that need heavier import analysis can use split packages and pass a
shared compute backend:

```ts
import { createTimelineAdaptiveBackend } from "@timeline-editor/compute";
import { createTimelineTauriBackend } from "@timeline-editor/tauri";
import {
  createTimelineAudioBrowserBackend,
  createTimelineAudioFileAsset,
} from "@timeline-editor/audio";

const backend = createTimelineAdaptiveBackend({
  tauri: isTauri ? createTimelineTauriBackend({ invoke }) : undefined,
  browserWasm: createTimelineAudioBrowserBackend(),
});

const result = await createTimelineAudioFileAsset(file, { backend });
```

The same task contract is used for browser workers and Tauri Rust commands.
When no backend supports a task, split packages fall back to the lightweight
root helper behavior or return typed warnings with the import result.

The compile-checked recipes in `tests/examples/host-adoption-examples.tsx`
cover a controlled workbench, unified file/URL import, split-package compute
backends, and extension composition.

Track selection is represented with `selection.trackIds`. Selecting a default
track header clears item, marker, and range selection, reports the selected
track through `onSelectedItemChange`, and shows the default track inspector.
The default inspector covers document, track, range, marker, item, and
multi-item states, and track state exposes label, kind, accepted item kinds,
height, lock state, item count, group membership, item selection, lock/unlock,
and deletion actions.

When `createTimelineAudioExtension()` is included in `extensions`, audio items
with `data.source.uri` synchronize through hidden preview media while the
workbench transport is playing. The workbench preview does not render native
audio controls; audio starts with the timeline transport and pauses when the
transport pauses, stops, or ends.

The preview panel has three modes. `active-scene` is the default and previews
items active at `document.currentTimeMs`; `selection-first` previews selected
items first and falls back to active items; `mini-timeline` renders a compact
read-only overview with track rows, item bars, and the playhead. Hosts can
control the mode with `previewMode` and observe changes with
`onPreviewModeChange`.

## Panels and responsive chrome

The workbench shell uses the shared editor chrome from `@moritzbrantner/ui`.
The toolbar is an `EditorToolbar`: it is one Tab stop, and arrow keys, Home,
and End move between commands. The tool selector keeps its own arrow keys. On
workbenches narrower than `panelNarrowBreakpoint` (768px of workbench width,
not viewport width) the toolbar stays on one row and scrolls horizontally.

`trim` drags the nearer end of a clip, `ripple-trim` drags its end and moves the
later clips on the track along, and `pan` drags the view. Clip edges can also be
dragged with `select`. Zoom out, zoom in and Fit (every clip in view, within
`minPixelsPerSecond`) sit in the transport strip above the ruler.

The assets and inspector panels are `EditorPane`s with pixel widths. They keep
their size when the window resizes, and the preview and timeline take the
remaining width. Drag a splitter, or focus it and use the arrow keys (Shift for
larger steps, Home/End for the limits, Enter to collapse or expand). Dragging a
pane below half its minimum width collapses it to a rail. The panel buttons at
the start of the toolbar show and hide each pane. The timeline surface remains
the only owner of temporal gestures; pane splitters only size panes.

With `panelPresentation="auto"` (the default), narrow workbenches show the panes
as overlay drawers over the preview and timeline instead of docking them. A
drawer takes focus when opened and closes on Escape, a click on the scrim, or
focus moving outside it. Pass `panelPresentation="docked"` or `"overlay"` to
force one presentation.

Pane sizes and collapse state are presentation state, not document state. Pass
`defaultPanelLayout` to restore a stored layout, or `panelLayout` to control it.
Fields left undefined in `panelLayout` stay uncontrolled. `onPanelLayoutChange`
receives the full layout and a `{ paneId, reason }` context. `reason` is
`"resize"` while a splitter is being dragged, and `"resize-end"` or `"collapse"`
when an edit finishes. Persist on those two:

```tsx
<TimelineWorkbench
  document={document}
  defaultPanelLayout={storedLayout}
  onPanelLayoutChange={(layout, { reason }) => {
    if (reason !== "resize") saveLayout(layout);
  }}
/>
```

The compact transport strip is the synchronized workbench transport. Playback
updates `document.currentTimeMs` through `onDocumentChange`, so the main timeline
playhead advances too, and the timeline follows with keep-visible scrolling only
when the playhead approaches or leaves the visible range. Space toggles
play/pause, K pauses, L shuttles forward through 1x/2x/4x, J shuttles backward
through -1x/-2x/-4x, and Shift+L toggles loop playback. Loop uses the selected
range when it spans at least 1ms after clamping to the document; otherwise it
loops the whole document. Forward playback wraps at the selected range end or
document end, and reverse playback wraps at the selected range start or document
start. Scene preview audio and video are owned by the workbench transport, so
native media controls are omitted from the scene compositor and browser media
events do not drive `document.currentTimeMs`. Detail and extension preview
players may still expose browser controls for inspection. Browser autoplay
restrictions and source failures are surfaced in preview as blocked, stalled,
or unavailable media states. Reverse media playback uses timeline-driven
seeking because native negative media playback is not portable.

Playback and scrubbing change only `document.currentTimeMs`, so the workbench
relies on the immutable `document.tracks` snapshot contract described in
[Document Snapshots](reference.md#document-snapshots): item and track lookups,
overlaps, and the editor's memoized clips are reused across playhead-only
updates and rebuilt when `tracks` is replaced. Mutating tracks or items in place
is unsupported and leaves those lookups stale. Keep `renderTimelineItem` and
`extensions` stable between renders so clips are not re-rendered on every tick.

Hosts can control transport with `transportState`, initialize uncontrolled
transport with `defaultTransportState`, and observe changes with
`onTransportStateChange`. The uncontrolled defaults are paused, `1x`, and loop
off.

The scene compositor renders common image, video, text, and audio items in
layer order for `active-scene` and `selection-first`. Custom items can still use
an extension `renderPreview`; in mixed scenes that custom preview is composed as
a bounded overlay instead of replacing common media layers. If every preview
item belongs to a custom extension, that extension can own the full preview
body.

Empty states must expose document state, provide a concrete action, or be
omitted. Avoid placeholder panels that only explain obvious UI behavior.
