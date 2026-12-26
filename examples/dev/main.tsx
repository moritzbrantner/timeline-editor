import "@moritzbrantner/ui/styles.css";
import "@moritzbrantner/ui/component-sources.css";
import "../timeline-sources.css";
import "@moritzbrantner/input-bindings-react/workbench.css";
import "./styles.css";

import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  createSettingsSession,
  type BrowserSettingsSession,
  type SettingValue,
} from "@moritzbrantner/settings-browser";
import { InputBindingsWorkbench } from "@moritzbrantner/input-bindings-react/workbench";
import { InputRuntimeController } from "@moritzbrantner/input-bindings-runtime";
import { attachKeyboardRuntime } from "@moritzbrantner/input-bindings-web";
import type { Profile } from "@moritzbrantner/input-bindings";

import {
  TimelineWorkbench,
  createTimelineAudioExtension,
  createTimelineVideoExtension,
  formatTimelineEditorTimeMs,
  type TimelineEditorDocument,
  type TimelineEditorHotkeys,
  type TimelineEditorItem,
  type TimelineEditorSelection,
  type TimelineEditorViewport,
  type TimelineWorkbenchAsset,
} from "@moritzbrantner/timeline-editor";
import { denseDocument, storyAnimationDocument } from "../scenarios";
import { CrashScreen } from "./crash-screen";
import {
  HOTKEYS_STORAGE_KEY,
  SETTINGS_STORAGE_KEY,
  loadBindingsProfile,
  saveBindingsProfile,
  timelineActions,
  timelineRegistry,
  timelineSettings,
} from "./dogfood";
import { EditorHint, Guide } from "./guide";
import { SiteLinks } from "./site-links";

const previewAudioUrl = `${import.meta.env.BASE_URL}timeline-preview-fixture.wav`;
const previewVideoUrl = `${import.meta.env.BASE_URL}timeline-preview-fixture.webm`;

const initialDocument: TimelineEditorDocument = {
  durationMs: 18_000,
  currentTimeMs: 2_000,
  markers: [
    { id: "intro", timeMs: 2_000, label: "Intro", color: "#2563eb" },
    { id: "review", timeMs: 8_000, label: "Review", color: "#16a34a" },
    { id: "ship", timeMs: 15_000, label: "Ship", color: "#f59e0b" },
  ],
  groups: [{ id: "program", label: "Program", trackIds: ["video", "audio", "music", "notes"] }],
  tracks: [
    {
      id: "video",
      label: "Video",
      acceptsItemKinds: ["video", "overlay"],
      items: [
        {
          id: "opening-shot",
          trackId: "video",
          label: "Opening shot",
          kind: "video",
          startMs: 0,
          durationMs: 4_200,
          color: "#2563eb",
          data: {
            mediaType: "video",
            source: {
              label: "timeline-preview-fixture.webm",
              uri: previewVideoUrl,
              mimeType: "video/webm",
            },
            muted: true,
            fit: "contain",
          },
        },
        {
          id: "product-demo",
          trackId: "video",
          label: "Product demo",
          kind: "video",
          startMs: 5_000,
          durationMs: 5_500,
          color: "#0e7490",
        },
      ],
    },
    {
      id: "audio",
      label: "Voice",
      acceptsItemKinds: ["audio"],
      items: [
        {
          id: "voiceover",
          trackId: "audio",
          label: "Voiceover",
          kind: "audio",
          startMs: 800,
          durationMs: 9_000,
          color: "#15803d",
          data: {
            mediaType: "audio",
            source: {
              label: "timeline-preview-fixture.wav",
              uri: previewAudioUrl,
              mimeType: "audio/wav",
            },
            muted: true,
            volume: 0.85,
            channels: 2,
            sampleRate: 44_100,
            waveform: [0.12, 0.34, 0.68, 0.92, 0.56, 0.77, 0.42, 0.25],
          },
        },
      ],
    },
    {
      id: "music",
      label: "Music",
      acceptsItemKinds: ["audio"],
      items: [
        {
          id: "music-bed",
          trackId: "music",
          label: "Music bed",
          kind: "audio",
          startMs: 0,
          durationMs: 16_000,
          color: "#4d7c0f",
          data: {
            mediaType: "audio",
            volume: 0.35,
            channels: 2,
            sampleRate: 44_100,
            waveform: [0.18, 0.24, 0.32, 0.28, 0.36, 0.3, 0.22, 0.26, 0.34, 0.29],
          },
        },
      ],
    },
    {
      id: "notes",
      label: "Notes",
      acceptsItemKinds: ["note", "overlay"],
      items: [
        {
          id: "lower-third",
          trackId: "notes",
          label: "Lower third",
          kind: "overlay",
          startMs: 2_300,
          durationMs: 2_200,
          color: "#7c3aed",
          transform: {
            points: [
              { offsetMs: 0, values: { x: 0, opacity: 1 } },
              { offsetMs: 2_200, values: { x: 120, opacity: 0.75 }, easing: "ease-out" },
            ],
          },
        },
        {
          id: "review-note",
          trackId: "notes",
          label: "Review note",
          kind: "note",
          startMs: 8_000,
          durationMs: 2_000,
          color: "#b45309",
        },
      ],
    },
  ],
};

const assets = [
  {
    id: "b-roll",
    label: "B-roll clip",
    kind: "video",
    mediaType: "video",
    durationMs: 3_000,
    color: "#0f766e",
    description: "Video insert",
    data: {
      mediaType: "video",
      source: {
        label: "timeline-preview-fixture.webm",
        uri: previewVideoUrl,
        mimeType: "video/webm",
      },
      muted: true,
      fit: "contain",
    },
  },
  {
    id: "caption",
    label: "Caption",
    kind: "overlay",
    durationMs: 1_800,
    color: "#7c3aed",
    description: "Timed text",
  },
  {
    id: "sound-effect",
    label: "Sound effect",
    kind: "audio",
    mediaType: "audio",
    durationMs: 1_200,
    color: "#15803d",
    description: "Audio cue",
    data: {
      mediaType: "audio",
      source: {
        label: "timeline-preview-fixture.wav",
        uri: previewAudioUrl,
        mimeType: "audio/wav",
      },
      volume: 0.85,
      channels: 2,
      sampleRate: 44_100,
      waveform: [0.2, 0.6, 0.95, 0.45, 0.7, 0.3],
    },
  },
  {
    id: "annotation",
    label: "Annotation",
    kind: "note",
    durationMs: 2_400,
    color: "#b45309",
    description: "Review note",
  },
] satisfies TimelineWorkbenchAsset[];

type ScenarioId = "media" | "story" | "dense";
type Panel = "guide" | "settings" | "controls" | null;

const scenarios: readonly { id: ScenarioId; label: string; description: string }[] = [
  {
    id: "media",
    label: "Media editing",
    description: "A short film: video, voice and music clips, notes, and assets to add",
  },
  {
    id: "story",
    label: "Story & animation",
    description: "An animated scene: narration, poses with keyframes and effects",
  },
  {
    id: "dense",
    label: "Dense timeline",
    description: "A stress test: 80 tracks and 3,200 clips to scroll and zoom",
  },
];

function scenarioDocument(id: ScenarioId): TimelineEditorDocument {
  if (id === "story") return storyAnimationDocument;
  if (id === "dense") return denseDocument;
  return initialDocument;
}

function initialScenario(): ScenarioId {
  const fromUrl = new URLSearchParams(window.location.search).get("scenario");
  return scenarios.find((scenario) => scenario.id === fromUrl)?.id ?? "media";
}

function persistedProfile(): Profile {
  try {
    return loadBindingsProfile(window.localStorage);
  } catch {
    return { id: "timeline-playground-user", patches: [] };
  }
}

type Hotkeys = Partial<TimelineEditorHotkeys>;

function storedHotkeys(): Hotkeys {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(HOTKEYS_STORAGE_KEY) ?? "{}");
    if (!stored || typeof stored !== "object") return {};
    return Object.fromEntries(
      Object.entries(stored).filter(([, hotkey]) => typeof hotkey === "string"),
    );
  } catch {
    return {};
  }
}

const minPixelsPerSecond = 4;
const phoneWidthPx = 768;

/** Track names take a fixed width, so a phone starts further out to show a few clips. */
function startViewport(pixelsPerSecond: number): TimelineEditorViewport {
  return {
    pixelsPerSecond:
      window.innerWidth < phoneWidthPx ? Math.min(40, pixelsPerSecond) : pixelsPerSecond,
    scrollLeftMs: 0,
  };
}

function App() {
  const [scenarioId, setScenarioId] = useState<ScenarioId>(initialScenario);
  const [document, setDocument] = useState(() => scenarioDocument(initialScenario()));
  const [selection, setSelection] = useState<TimelineEditorSelection>({ itemIds: [] });
  const [panel, setPanel] = useState<Panel>(null);
  const [settingsSession, setSettingsSession] = useState<BrowserSettingsSession | null>(null);
  const [settingsValues, setSettingsValues] = useState<Record<string, SettingValue>>(() =>
    Object.fromEntries(timelineSettings.map((setting) => [setting.id, setting.default])),
  );
  const [profile, setProfile] = useState<Profile>(persistedProfile);
  const [hotkeys, setHotkeys] = useState(storedHotkeys);
  const [viewport, setViewport] = useState(() => startViewport(84));
  // A new number starts the editor afresh, so Undo never reaches into another example.
  const [editorRun, setEditorRun] = useState(0);
  const [status, setStatus] = useState("");
  const panelButtonRef = useRef<HTMLButtonElement | null>(null);
  const actionsRef = useRef<Readonly<Record<string, () => void>>>({});

  useEffect(() => {
    let cancelled = false;
    let sessionToDispose: BrowserSettingsSession | null = null;
    void createSettingsSession(timelineSettings)
      .then((session) => {
        sessionToDispose = session;
        if (cancelled) {
          session.dispose();
          return;
        }
        try {
          const snapshot = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
          if (snapshot) session.importScope("user", snapshot);
        } catch {
          setStatus("Stored settings could not be restored; using defaults.");
        }
        setSettingsSession(session);
        setSettingsValues(session.effectiveValues());
      })
      .catch((error: unknown) => setStatus(`Settings unavailable: ${String(error)}`));

    return () => {
      cancelled = true;
      sessionToDispose?.dispose();
    };
  }, []);

  const changeSetting = (id: string, value: SettingValue) => {
    if (!settingsSession) return;
    try {
      settingsSession.set(id, value);
      setSettingsValues(settingsSession.effectiveValues());
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, settingsSession.exportScope("user"));
      setStatus("Setting saved in this browser.");
    } catch (error) {
      setStatus(`Could not save setting: ${String(error)}`);
    }
  };

  const readOnlyValue = settingsValues["timeline.readOnly"];
  const snapValue = settingsValues["timeline.snapMs"];
  const scaleValue = settingsValues["timeline.pixelsPerSecond"];
  const readOnly = readOnlyValue?.type === "bool" && readOnlyValue.value;
  const snapMs = snapValue?.type === "integer" ? snapValue.value : 100;
  const pixelsPerSecond = scaleValue?.type === "integer" ? scaleValue.value : 84;

  useEffect(() => setViewport(startViewport(pixelsPerSecond)), [pixelsPerSecond]);

  const showScenario = (next: ScenarioId) => {
    setScenarioId(next);
    setDocument(scenarioDocument(next));
    setSelection({ itemIds: [] });
    setViewport(startViewport(pixelsPerSecond));
    setEditorRun((run) => run + 1);
    setStatus(`Loaded ${scenarios.find((scenario) => scenario.id === next)?.label}.`);
  };
  const showScenarioRef = useRef(showScenario);
  showScenarioRef.current = showScenario;

  const changeScenario = (next: ScenarioId) => {
    const url = new URL(window.location.href);
    url.searchParams.set("scenario", next);
    window.history.pushState(null, "", url);
    showScenario(next);
  };

  useEffect(() => {
    const showAddress = () => showScenarioRef.current(initialScenario());
    window.addEventListener("popstate", showAddress);
    return () => window.removeEventListener("popstate", showAddress);
  }, []);

  useEffect(() => {
    const label = scenarios.find((scenario) => scenario.id === scenarioId)?.label;
    window.document.title =
      scenarioId === "media" ? "Timeline Editor Examples" : `${label} – Timeline Editor Examples`;
  }, [scenarioId]);

  const changeHotkeys = (changed: Hotkeys) => {
    const next = Object.keys(changed).length === 0 ? {} : { ...hotkeys, ...changed };
    setHotkeys(next);
    try {
      window.localStorage.setItem(HOTKEYS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      setStatus("Hotkeys changed for this visit; the browser did not save them.");
    }
  };

  const togglePanel = (next: Panel, button: HTMLButtonElement) => {
    panelButtonRef.current = button;
    setPanel(panel === next ? null : next);
  };
  const closePanel = useCallback(() => {
    setPanel(null);
    panelButtonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (panel === null) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      const inPanel = event.target instanceof Element && event.target.closest(".dev-panel");
      const onButton = event.target === panelButtonRef.current;
      if (event.key === "Escape" && !event.defaultPrevented && (inPanel || onButton)) closePanel();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [panel, closePanel]);

  const updateDocument = (nextDocument: TimelineEditorDocument) => {
    setDocument(nextDocument);
  };

  const updateSelection = (nextSelection: TimelineEditorSelection) => {
    setSelection(nextSelection);
  };

  const resetDocument = () => {
    setDocument(scenarioDocument(scenarioId));
    setSelection({ itemIds: [] });
    setViewport(startViewport(pixelsPerSecond));
    setEditorRun((run) => run + 1);
    setStatus("Example reset. Your settings and shortcuts are kept.");
  };

  const changeProfile = (nextProfile: Profile) => {
    setProfile(nextProfile);
    try {
      saveBindingsProfile(window.localStorage, nextProfile);
      setStatus("Page shortcuts saved in this browser.");
    } catch {
      setStatus("Page shortcuts changed for this visit; the browser did not save them.");
    }
  };

  // The input runtime only owns shell commands. Native timeline shortcuts and drag gestures
  // remain with the timeline editor, and the controls editor exclusively owns rebinding input.
  actionsRef.current = {
    [timelineActions.nextScenario]: () => {
      const current = scenarios.findIndex((scenario) => scenario.id === scenarioId);
      changeScenario(scenarios[(current + 1) % scenarios.length]!.id);
    },
    [timelineActions.toggleReadOnly]: () =>
      changeSetting("timeline.readOnly", { type: "bool", value: !readOnly }),
    [timelineActions.resetDocument]: resetDocument,
  };

  useEffect(() => {
    if (panel !== null) return;
    const runtime = new InputRuntimeController({
      registry: timelineRegistry,
      profile,
      getActiveContexts: () => new Set(["timeline"]),
      onDispatch: (event) => {
        if (event.phase === "press") actionsRef.current[event.action]?.();
      },
    });
    return attachKeyboardRuntime(runtime, {
      mode: "logical",
      ignoreTextEntry: true,
      stopPropagation: true,
    });
  }, [profile, panel]);

  return (
    <main className="dev-shell">
      <section className="dev-stage" aria-label="Timeline editor example">
        <header className="dev-header">
          <div>
            <h1>Timeline Editor</h1>
            <p>A video editor's timeline as a React component: drag, trim, split and snap clips.</p>
          </div>
          <SiteLinks />
        </header>

        <div className="dev-scenario-bar">
          <label htmlFor="scenario-picker">Example</label>
          <select
            id="scenario-picker"
            value={scenarioId}
            onChange={(event) => changeScenario(event.currentTarget.value as ScenarioId)}
          >
            {scenarios.map((scenario) => (
              <option key={scenario.id} value={scenario.id}>
                {scenario.label}
              </option>
            ))}
          </select>
          <span className="dev-scenario-description">
            {scenarios.find((scenario) => scenario.id === scenarioId)?.description}
          </span>
          <p className="dev-status" role="status">
            {status}
          </p>
          <div className="dev-header-actions">
            <button
              type="button"
              className="dev-button"
              aria-expanded={panel === "guide" || panel === "controls"}
              onClick={(event) =>
                togglePanel(panel === "controls" ? "controls" : "guide", event.currentTarget)
              }
            >
              Guide
            </button>
            <button
              type="button"
              className="dev-button"
              aria-expanded={panel === "settings"}
              onClick={(event) => togglePanel("settings", event.currentTarget)}
            >
              Settings
            </button>
            <button type="button" className="dev-button" onClick={resetDocument}>
              Reset example
            </button>
          </div>
        </div>

        {panel === "guide" && (
          <Guide
            profile={profile}
            onChangeShortcuts={() => setPanel("controls")}
            onClose={closePanel}
          />
        )}

        {panel === "settings" && (
          <section className="dev-panel dev-settings" aria-label="Timeline preferences">
            <div className="dev-panel-header">
              <div>
                <h2>Settings</h2>
                <p>They apply at once and are kept in this browser.</p>
              </div>
              <button
                className="dev-button"
                type="button"
                onClick={() => {
                  if (!settingsSession) return;
                  settingsSession.resetAll();
                  setSettingsValues(settingsSession.effectiveValues());
                  window.localStorage.setItem(
                    SETTINGS_STORAGE_KEY,
                    settingsSession.exportScope("user"),
                  );
                  setStatus("Settings restored to defaults.");
                }}
              >
                Reset settings
              </button>
            </div>
            <label className="dev-setting">
              <span>Read-only: look at the timeline without changing it</span>
              <input
                type="checkbox"
                checked={readOnly}
                disabled={!settingsSession}
                onChange={(event) =>
                  changeSetting("timeline.readOnly", {
                    type: "bool",
                    value: event.currentTarget.checked,
                  })
                }
              />
            </label>
            <NumberSetting
              label="Snap clips to steps of"
              unit="ms (0 turns it off)"
              min={0}
              max={1000}
              step={10}
              value={snapMs}
              disabled={!settingsSession}
              onChange={(value) => changeSetting("timeline.snapMs", { type: "integer", value })}
            />
            <NumberSetting
              label="Zoom an example starts with"
              unit="pixels per second"
              min={30}
              max={240}
              step={1}
              value={pixelsPerSecond}
              disabled={!settingsSession}
              onChange={(value) =>
                changeSetting("timeline.pixelsPerSecond", { type: "integer", value })
              }
            />
          </section>
        )}

        {panel === "controls" && (
          <section className="dev-panel dev-controls" aria-label="Page shortcuts">
            <button
              type="button"
              className="dev-button dev-controls-back"
              onClick={() => setPanel("guide")}
            >
              Back to the guide
            </button>
            <InputBindingsWorkbench
              registry={timelineRegistry}
              profile={profile}
              onProfileChange={changeProfile}
              title="Page shortcuts"
              description="Keys for this page: switch and reset examples, turn read-only on and off. They work again once this panel is closed. The editor's own keys are under Hotkeys in its toolbar."
              contextScenarios={[
                {
                  id: "timeline",
                  label: "Timeline",
                  activeContexts: ["timeline"],
                  stack: [],
                  defaultKeyboardMode: "logical",
                },
              ]}
            />
          </section>
        )}

        {readOnly ? (
          <div className="dev-notice">
            <p>
              Read-only is on: you can scroll, zoom and move the playhead, but not play or change
              clips.
            </p>
            <button
              type="button"
              className="dev-button"
              onClick={() => changeSetting("timeline.readOnly", { type: "bool", value: false })}
            >
              Allow editing
            </button>
          </div>
        ) : (
          <EditorHint />
        )}

        <div className="dev-workbench-frame">
          <TimelineWorkbench
            key={editorRun}
            className="dev-workbench"
            document={document}
            selection={selection}
            readOnly={readOnly}
            viewport={viewport}
            minPixelsPerSecond={minPixelsPerSecond}
            hotkeys={hotkeys}
            snapMs={snapMs}
            assets={scenarioId === "media" ? assets : []}
            extensions={[createTimelineAudioExtension(), createTimelineVideoExtension()]}
            inspectorSchema={{
              transformFields: [
                { id: "x", label: "X", step: 1, defaultValue: 0 },
                { id: "opacity", label: "Opacity", min: 0, max: 1, step: 0.1, defaultValue: 1 },
              ],
            }}
            onDocumentChange={updateDocument}
            onSelectionChange={updateSelection}
            onViewportChange={setViewport}
            onHotkeysChange={changeHotkeys}
            renderAsset={(asset) => (
              <div className="dev-asset">
                <span className="dev-swatch" style={{ background: asset.color }} />
                <span>
                  <strong>{asset.label}</strong>
                  <small>
                    {asset.description} · {formatTimelineEditorTimeMs(asset.durationMs)}
                  </small>
                </span>
              </div>
            )}
            renderTimelineItem={(context) => <TimelineItemPreview item={context.item} />}
            getItemContextMenuItems={(context) => [
              {
                id: "lock",
                label: context.item.locked ? "Unlock item" : "Lock item",
                disabled: context.readOnly,
                onSelect: () => {
                  context.updateItem(context.item.id, { locked: !context.item.locked });
                },
              },
            ]}
          />
        </div>
      </section>
    </main>
  );
}

function NumberSetting({
  label,
  unit,
  value,
  onChange,
  ...input
}: {
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  value: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    const next = Number(draft);
    if (draft?.trim() && Number.isFinite(next)) {
      onChange(Math.round(Math.min(input.max, Math.max(input.min, next))));
    }
    setDraft(null);
  };

  return (
    <div className="dev-setting">
      <span>{label}</span>
      <span className="dev-setting-inputs">
        <input
          {...input}
          type="range"
          aria-label={`${label}, slider`}
          value={value}
          onChange={(event) => onChange(Number(event.currentTarget.value))}
        />
        <input
          {...input}
          type="number"
          step={1}
          aria-label={`${label}, ${unit}`}
          value={draft ?? value}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onBlur={commit}
          onKeyDown={(event) => event.key === "Enter" && commit()}
        />
        <small>{unit}</small>
      </span>
    </div>
  );
}

function TimelineItemPreview({ item }: { item: TimelineEditorItem }) {
  return (
    <div className="dev-timeline-item">
      <span>{item.label}</span>
      <small>{item.kind ?? "item"}</small>
    </div>
  );
}

const root = document.getElementById("root");

if (!root) {
  throw new Error("Missing root element");
}

createRoot(root).render(
  <CrashScreen>
    <App />
  </CrashScreen>,
);
