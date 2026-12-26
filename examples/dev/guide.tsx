import { useState } from "react";
import { formatEditorShortcutLabel } from "@moenarch/editor-core/hotkeys";
import type { Profile } from "@moritzbrantner/input-bindings";

import { shortcutLabel, timelineRegistry } from "./dogfood";

const hintStorageKey = "timeline-editor.pages.hint.v1";

function readHintClosed() {
  try {
    return window.localStorage.getItem(hintStorageKey) === "closed";
  } catch {
    return false;
  }
}

/** What to try first, until the visitor closes it. */
export function EditorHint() {
  const [closed, setClosed] = useState(readHintClosed);
  const [touch] = useState(() => window.matchMedia("(pointer: coarse)").matches);

  if (closed) return null;
  return (
    <div className="dev-notice">
      <p>
        {touch
          ? "Tap a clip to select it, then drag it to move it or drag its end to trim it. Drag the ruler to move the playhead."
          : "Drag a clip to move it, or its edge to trim it. Drag along the ruler to move the playhead, then press Space to play."}
      </p>
      <button
        type="button"
        className="dev-button dev-notice-close"
        aria-label="Close hint"
        onClick={() => {
          setClosed(true);
          try {
            window.localStorage.setItem(hintStorageKey, "closed");
          } catch {
            // Without storage the hint comes back on the next visit.
          }
        }}
      >
        ×
      </button>
    </div>
  );
}

const sections: readonly { title: string; rows: readonly (readonly [string, string])[] }[] = [
  {
    title: "Clips",
    rows: [
      ["Move", "Drag the clip, also to another track that takes its kind"],
      ["Trim", "Drag an edge. By touch, tap the clip first"],
      ["Split, duplicate, delete", "Select a clip; the actions appear in the toolbar"],
      [
        "Select several",
        `${formatEditorShortcutLabel("Mod")} + click, or Shift + click for a row of clips`,
      ],
      ["Exact times", "Select a clip and type them in the Inspector"],
      ["All actions", "Right-click, or touch and hold"],
      ["Overlaps", "Allowed. The toolbar counts them; click the count to select the clips"],
    ],
  },
  {
    title: "Time and view",
    rows: [
      ["Playhead", "Drag along the ruler, or click an empty track"],
      ["Time range", "Shift + drag on an empty track, then delete it or change the gap"],
      ["Scroll", "Wheel for time, Shift + wheel for tracks"],
      [
        "Zoom",
        `− and + above the ruler, or ${formatEditorShortcutLabel("Ctrl")} + wheel. Fit shows every clip`,
      ],
      ["Snapping", "A line shows where a clip snaps to. Snap in the toolbar changes it"],
      ["Assets", "Click one to add it at the playhead, or drag it onto a track"],
    ],
  },
  {
    title: "Keyboard",
    rows: [
      ["Tab, then Enter", "Go to a clip and select it; Shift + Enter adds it"],
      ["← →", "Move the selected clip, or the playhead if nothing is selected"],
      ["S, D, Delete", "Split at the playhead, duplicate, delete"],
      [formatEditorShortcutLabel("Mod+Z"), "Undo, for every change"],
      ["V, B, T, R, H", "Select, blade, trim, ripple trim, pan"],
      ["All keys", "Listed under Hotkeys in the toolbar, where you can change them"],
    ],
  },
];

export function Guide({
  profile,
  onChangeShortcuts,
  onClose,
}: {
  profile: Profile;
  onChangeShortcuts: () => void;
  onClose: () => void;
}) {
  return (
    <section className="dev-panel" aria-label="Guide">
      <div className="dev-panel-header">
        <div>
          <h2>Guide</h2>
          <p>Reloading the page restores the example. Settings and shortcuts are kept.</p>
        </div>
        <button type="button" className="dev-button" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="dev-guide">
        {sections.map((section) => (
          <div key={section.title}>
            <h3>{section.title}</h3>
            <dl>
              {section.rows.map(([term, description]) => (
                <div key={term}>
                  <dt>{term}</dt>
                  <dd>{description}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
        <div className="dev-guide-page">
          <h3>This page</h3>
          <dl>
            {timelineRegistry.actions.map((action) => (
              <div key={action.id}>
                <dt>{shortcutLabel(action.id, profile)}</dt>
                <dd>{action.title}</dd>
              </div>
            ))}
          </dl>
          <button type="button" className="dev-button" onClick={onChangeShortcuts}>
            Change page shortcuts
          </button>
        </div>
      </div>
    </section>
  );
}
