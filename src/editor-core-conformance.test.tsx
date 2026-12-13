/**
 * Editor-family conformance (#62, editor-core#3): runs `checkEditorConformanceSuite` from
 * `@moenarch/editor-core/conformance` against Timeline Editor's public entry points
 * (`@moritzbrantner/timeline-editor`, `/commands`, `/history`, `/serialization`, `/react`).
 *
 * Every capability the suite offers is either adapted below or listed in
 * `notApplicableCapabilities` with the reason it is not adapted. Timeline rules stay in this repo;
 * the adapter only maps timeline commands onto the suite's generic mechanics.
 */
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import {
  checkEditorConformanceSuite,
  type EditorConformanceImportDiagnostic,
  type EditorConformanceSuite,
} from "@moenarch/editor-core/conformance";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";

import { applyTimelineEditorCommand, type TimelineEditorCommand } from "./commands";
import {
  applyTimelineEditorCommandWithHistory,
  createTimelineEditorHistory,
  redoTimelineEditorHistory,
  type TimelineEditorHistory,
  undoTimelineEditorHistory,
} from "./history";
import { migrateTimelineEditorDocument } from "./migrations";
import { normalizeTimelineEditorDocument } from "./operations";
import { TimelineWorkbench } from "./react/workbench";
import {
  parseTimelineEditorDocument,
  serializeTimelineEditorDocument,
  TimelineEditorParseError,
} from "./serialization";
import { type TimelineEditorDocument, type TimelineEditorSelection } from "./types";

type Document = TimelineEditorDocument;

/**
 * One timeline command. A command that acts on the selection names the `selection` it runs
 * against: a direct transition needs it, and in the sequence a preceding `select` action has
 * already made it the editor's selection (selecting is its own undoable transaction).
 */
type Action = { command: TimelineEditorCommand; selection?: TimelineEditorSelection };

/** What a TimelineWorkbench holds: the document, the selection and the transaction history. */
type EditorState = {
  document: Document;
  selection: TimelineEditorSelection;
  history: TimelineEditorHistory;
};

const emptySelection: TimelineEditorSelection = { itemIds: [] };

function selectItems(...itemIds: string[]): TimelineEditorSelection {
  return { itemIds, anchorItemId: itemIds[0] };
}

function normalized(document: Document): Document {
  return normalizeTimelineEditorDocument(document);
}

/** Parsing and every command normalize, so the suite starts from a normalized document. */
function createDocument(): Document {
  return normalized({
    durationMs: 10_000,
    currentTimeMs: 2_000,
    markers: [{ id: "intro", timeMs: 500, label: "Intro" }],
    tracks: [
      {
        id: "video",
        label: "Video",
        items: [
          {
            id: "a",
            trackId: "video",
            label: "Alpha",
            startMs: 0,
            durationMs: 1_000,
            data: { plugin: { opaque: [1, "two", null] } },
          },
          { id: "b", trackId: "video", label: "Bravo", startMs: 3_000, durationMs: 2_000 },
        ],
      },
      {
        id: "audio",
        label: "Audio",
        items: [
          { id: "c", trackId: "audio", label: "Charlie", startMs: 1_000, durationMs: 2_000 },
          { id: "d", trackId: "audio", label: "Delta", startMs: 6_000, durationMs: 1_000 },
        ],
      },
    ],
  });
}

/** Every action targets the initial document, so each command also runs on its own. */
const actions: readonly Action[] = [
  { command: { type: "select", selection: selectItems("a") } },
  { command: { type: "move-items", itemIds: ["a"], deltaMs: 500 } },
  { command: { type: "resize-item", itemId: "b", edge: "end", timeMs: 5_500 } },
  { command: { type: "duplicate-selection" }, selection: selectItems("a") },
  { command: { type: "select", selection: selectItems("a", "b") } },
  { command: { type: "group-selection", groupId: "pair" }, selection: selectItems("a", "b") },
  { command: { type: "add-marker", marker: { id: "outro", timeMs: 9_000 } } },
  { command: { type: "select", selection: selectItems("d") } },
  { command: { type: "delete-selection" }, selection: selectItems("d") },
  { command: { type: "select", selection: selectItems("c") } },
  // The playhead (`currentTimeMs`) is where the workbench splits.
  { command: { type: "split-items", itemIds: ["c"], timeMs: 2_000 } },
];

function apply(document: Document, action: Action): Document {
  return applyTimelineEditorCommand(document, action.selection ?? emptySelection, action.command)
    .document;
}

function createState(document: Document): EditorState {
  return { document, selection: emptySelection, history: createTimelineEditorHistory() };
}

/** The workbench's command dispatch: a changed command result enters history. */
function runCommand(state: EditorState, command: TimelineEditorCommand): EditorState {
  const result = applyTimelineEditorCommandWithHistory(
    state.document,
    state.selection,
    state.history,
    command,
  );
  return { document: result.document, selection: result.selection, history: result.history };
}

/** Each suite action is exactly one transaction, as one workbench command is. */
function applyWithHistory(state: EditorState, action: Action): EditorState {
  if (action.selection && JSON.stringify(action.selection) !== JSON.stringify(state.selection)) {
    throw new Error(`The sequence must select ${JSON.stringify(action.selection)} first.`);
  }
  return runCommand(state, action.command);
}

function traverse(
  state: EditorState,
  step: typeof undoTimelineEditorHistory | typeof redoTimelineEditorHistory,
): EditorState {
  const result = step(state.history);
  if (!result.document) {
    return { ...state, history: result.history };
  }
  return {
    document: result.document,
    selection: result.selection ?? state.selection,
    history: result.history,
  };
}

const customDataCases = [
  {
    name: "opaque track, item, transform and group data",
    document: normalized({
      tracks: [
        {
          id: "plugin",
          label: "Plugin track",
          data: {
            unknownPlugin: { version: 3, settings: { nested: [{ deep: true }, null, "ü"] } },
          },
          items: [
            {
              id: "clip",
              trackId: "plugin",
              label: "Clip",
              startMs: 0,
              durationMs: 1_000,
              itemGroupId: "set",
              data: { emptyObject: {}, emptyArray: [], zero: 0, negative: -1.5, flag: false },
              transform: {
                points: [{ offsetMs: 0, values: { x: 1 }, easing: "linear" }],
                data: { "x-vendor": { trace: ["a", "b"] } },
              },
            },
            {
              id: "clip-2",
              trackId: "plugin",
              label: "Clip 2",
              startMs: 1_000,
              durationMs: 1_000,
              itemGroupId: "set",
            },
          ],
        },
      ],
      groups: [
        { id: "bus", label: "Bus", trackIds: ["plugin"], data: { routing: { sends: [1, 2] } } },
      ],
      itemGroups: [
        { id: "set", label: "Set", itemIds: ["clip", "clip-2"], data: { "x-vendor": true } },
      ],
    }),
  },
];

/** `serializeTimelineEditorDocument` written as JSON text, read back by the parser. */
function serialize(document: Document): string {
  return JSON.stringify(serializeTimelineEditorDocument(document));
}

function parse(text: string): Document {
  return parseTimelineEditorDocument(JSON.parse(text));
}

/** The documented load path: `migrateTimelineEditorDocument(stored).document`. */
function load(text: string): Document {
  return migrateTimelineEditorDocument(JSON.parse(text)).document;
}

/** A rejected load leaves the open document untouched and reports the parser's issues. */
function attemptLoad(document: Document, text: string) {
  try {
    return { document: load(text), diagnostics: [] };
  } catch (error) {
    const diagnostics: EditorConformanceImportDiagnostic[] =
      error instanceof TimelineEditorParseError
        ? error.issues.map(({ message, path }) => ({ message, path }))
        : [{ message: error instanceof Error ? error.message : String(error) }];
    return { document, diagnostics };
  }
}

function firePointer(element: Element, type: string, clientX: number) {
  fireEvent(element, new MouseEvent(type, { bubbles: true, clientX, clientY: 0 }));
}

function clip(container: HTMLElement, label: string) {
  const found = Array.from(
    container.querySelectorAll<HTMLElement>("[data-slot='timeline-editor-clip']"),
  ).find((candidate) => candidate.textContent?.includes(label));
  if (!found) {
    throw new Error(`No clip labelled ${label}`);
  }
  return found;
}

type Gesture = "commit" | "cancel";

/** Drags a clip body (move) or its end handle (resize) on the rendered timeline. */
function dragClip(
  container: HTMLElement,
  label: string,
  part: "body" | "resize-end",
  gesture: Gesture,
) {
  const target =
    part === "body"
      ? clip(container, label)
      : clip(container, label).querySelector("[data-slot='timeline-editor-resize-end']")!;
  const editor = container.querySelector("[data-slot='timeline-editor']")!;
  firePointer(target, "pointerdown", 0);
  firePointer(editor, "pointermove", 80);
  firePointer(editor, gesture === "commit" ? "pointerup" : "pointercancel", 80);
}

const labels: Record<string, string> = { a: "Alpha", b: "Bravo", c: "Charlie", d: "Delta" };

/**
 * Runs one suite action as the TimelineWorkbench's registered command, the way a user triggers it:
 * canvas drags for move and resize, workbench hotkeys for the rest. Returns the last document the
 * workbench emitted, or the input when it emitted none.
 */
function executeWorkbenchCommand(document: Document, action: Action, readOnly: boolean): Document {
  let emitted: Document | undefined;
  const { command } = action;
  const selection =
    action.selection ??
    ("itemIds" in command ? selectItems(...command.itemIds) : undefined) ??
    ("itemId" in command ? selectItems(command.itemId) : emptySelection);
  const { container, unmount } = render(
    <TimelineWorkbench
      document={document}
      selection={selection}
      readOnly={readOnly}
      createMarkerId={() => "outro"}
      onDocumentChange={(next) => {
        emitted = next;
      }}
    />,
  );
  const workbench = container.querySelector("[data-slot='timeline-workbench']")!;
  const press = (init: KeyboardEventInit) => act(() => void fireEvent.keyDown(workbench, init));

  switch (command.type) {
    case "select":
      firePointer(clip(container, labels[command.selection.itemIds[0]!]!), "pointerdown", 0);
      break;
    case "move-items":
      dragClip(container, labels[command.itemIds[0]!]!, "body", "commit");
      break;
    case "resize-item":
      dragClip(container, labels[command.itemId]!, "resize-end", "commit");
      break;
    case "duplicate-selection":
      press({ key: "d" });
      break;
    case "group-selection":
      press({ key: "g", ctrlKey: true });
      break;
    case "add-marker":
      press({ key: "m" });
      break;
    case "split-items":
      press({ key: "s" });
      break;
    case "delete-selection":
      press({ key: "Delete" });
      break;
    default:
      throw new Error(`No workbench command mapped for ${command.type}`);
  }
  unmount();
  return emitted ?? document;
}

/**
 * Renders the workbench over the settled editor state with controlled history, runs a gesture, and
 * returns whatever document, selection and history the workbench emitted.
 */
function runWorkbenchGesture(
  state: EditorState,
  gesture: (container: HTMLElement) => void,
): EditorState {
  let next = state;
  const { container, unmount } = render(
    <TimelineWorkbench
      document={state.document}
      selection={state.selection}
      history={state.history}
      onDocumentChange={(document) => {
        next = { ...next, document };
      }}
      onSelectionChange={(selection) => {
        next = { ...next, selection };
      }}
      onHistoryChange={(history) => {
        next = { ...next, history };
      }}
    />,
  );
  gesture(container);
  unmount();
  return next;
}

const suite: EditorConformanceSuite<
  Document,
  Action,
  EditorState,
  string,
  string,
  TimelineEditorSelection,
  string
> = {
  createDocument,
  actions,
  apply,
  normalization: { normalize: normalized },
  // `/history` records each transaction's selection before and after, so undo restores both.
  history: {
    create: createState,
    apply: applyWithHistory,
    undo: (state) => traverse(state, undoTimelineEditorHistory),
    redo: (state) => traverse(state, redoTimelineEditorHistory),
    getDocument: (state) => state.document,
    getSelection: (state) => state.selection,
  },
  serialization: { serialize, parse, cases: customDataCases },
  migration: {
    cases: [
      {
        name: "unversioned raw document",
        input: JSON.stringify(createDocument()),
        expectedDocument: createDocument(),
      },
      {
        name: "schema version 1 envelope with format marker",
        input: JSON.stringify({
          format: "@moritzbrantner/timeline-editor/document",
          schemaVersion: 1,
          document: createDocument(),
        }),
        expectedDocument: createDocument(),
      },
      {
        name: "unversioned raw document with custom data",
        input: JSON.stringify(customDataCases[0]!.document),
        expectedDocument: customDataCases[0]!.document,
      },
    ],
    migrate: (text) => JSON.stringify(migrateTimelineEditorDocument(JSON.parse(text))),
    parse,
  },
  // The documented save/load contract: serialize when saving, migrate when loading. The host owns
  // the storage medium.
  persistence: { serialize, parse: load, cases: customDataCases },
  invalidImports: {
    cases: [
      { name: "malformed JSON", input: "{ not json" },
      { name: "not a timeline document", input: JSON.stringify({ nodes: [] }) },
      {
        name: "unsupported future schema version",
        input: JSON.stringify({ schemaVersion: 2, document: createDocument() }),
      },
      {
        name: "item with a non-numeric start",
        input: JSON.stringify({
          tracks: [
            {
              id: "t",
              label: "T",
              items: [{ id: "i", trackId: "t", label: "I", startMs: "0", durationMs: 1 }],
            },
          ],
        }),
      },
      {
        name: "duplicate item ids",
        input: JSON.stringify({
          tracks: [
            {
              id: "t",
              label: "T",
              items: [
                { id: "i", trackId: "t", label: "I", startMs: 0, durationMs: 1_000 },
                { id: "i", trackId: "t", label: "I again", startMs: 2_000, durationMs: 1_000 },
              ],
            },
          ],
        }),
      },
      {
        name: "unknown transform easing",
        input: JSON.stringify({
          tracks: [
            {
              id: "t",
              label: "T",
              items: [
                {
                  id: "i",
                  trackId: "t",
                  label: "I",
                  startMs: 0,
                  durationMs: 1_000,
                  transform: { points: [{ offsetMs: 0, values: { x: 0 }, easing: "bouncy" }] },
                },
              ],
            },
          ],
        }),
      },
    ],
    attempt: attemptLoad,
  },
  // Each suite action runs as the registered workbench command on a read-only workbench.
  readOnly: {
    execute: (document, action) => executeWorkbenchCommand(document, action, true),
  },
  // Drags and resizes started on the rendered timeline and cancelled by the pointer.
  interactions: {
    cancelled: [
      {
        name: "clip drag cancelled",
        cancel: (state) =>
          runWorkbenchGesture(state, (container) =>
            dragClip(container, "Charlie", "body", "cancel"),
          ),
      },
      {
        name: "clip resize cancelled",
        cancel: (state) =>
          runWorkbenchGesture(state, (container) =>
            dragClip(container, "Bravo", "resize-end", "cancel"),
          ),
      },
    ],
  },
};

/**
 * Capabilities without an adapter, and why. Adding one of these adapters means removing it here.
 */
const notApplicableCapabilities = {
  dirtyState:
    "Timeline Editor has no dirty/saved state: the workbench reports document changes through " +
    "`onDocumentChange` and the host owns saving, so there is no `isDirty`/`markSaved` API to adapt.",
} as const;

beforeAll(() => {
  // jsdom has no layout; the workbench's resizable panes only need the constructor.
  vi.stubGlobal(
    "ResizeObserver",
    class ResizeObserver {
      disconnect() {}
      observe() {}
      unobserve() {}
    },
  );
});

afterEach(() => {
  cleanup();
});

describe("editor-core conformance", () => {
  test("Timeline Editor passes the editor-family conformance suite", () => {
    const result = checkEditorConformanceSuite(suite);
    expect(result.issues).toEqual([]);
    expect(result.ok).toBe(true);
  });

  test("records every capability it does not adapt", () => {
    expect(suite.dirtyState).toBeUndefined();
    for (const reason of Object.values(notApplicableCapabilities)) {
      expect(reason.length).toBeGreaterThan(0);
    }
  });

  test("the history adapter ends on a selection other than the one it starts from", () => {
    // Guards against a vacuous selection check: undo and redo must each move the selection.
    const history = suite.history!;
    const initial = history.create(createDocument());
    const settled = actions.reduce(history.apply, initial);
    expect(history.getSelection!(settled)).not.toEqual(history.getSelection!(initial));
  });

  test("the read-only adapter reaches commands that do edit when the workbench is writable", () => {
    // Guards against a vacuous read-only check: the same commands must change the document.
    for (const action of actions.filter((candidate) => candidate.command.type !== "select")) {
      const document = createDocument();
      expect(executeWorkbenchCommand(document, action, false), action.command.type).not.toEqual(
        document,
      );
    }
  });

  test("the conformance adapter detects a drag that is committed instead of cancelled", () => {
    // Guards against a vacuous interaction check: the same gestures, released, enter history.
    const result = checkEditorConformanceSuite({
      ...suite,
      interactions: {
        cancelled: [
          {
            name: "clip drag released",
            cancel: (state) =>
              runWorkbenchGesture(state, (container) =>
                dragClip(container, "Charlie", "body", "commit"),
              ),
          },
          {
            name: "clip resize released",
            cancel: (state) =>
              runWorkbenchGesture(state, (container) =>
                dragClip(container, "Bravo", "resize-end", "commit"),
              ),
          },
        ],
      },
    });
    expect(result.issues.filter((issue) => issue.capability === "interaction")).toHaveLength(4);
  });
});
