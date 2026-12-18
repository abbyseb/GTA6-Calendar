"use client";

import { useCallback, useEffect, useRef, type PointerEvent } from "react";

export type CameraMove =
  | "panUp"
  | "panDown"
  | "panLeft"
  | "panRight"
  | "rotateLeft"
  | "rotateRight"
  | "tiltUp"
  | "tiltDown"
  | "zoomIn"
  | "zoomOut"
  | "reset";

// Stroke icons, 24x24, drawn with currentColor.
const GLYPH: Record<CameraMove, string> = {
  panUp: "M6 15l6-6 6 6",
  panDown: "M6 9l6 6 6-6",
  panLeft: "M15 6l-6 6 6 6",
  panRight: "M9 6l6 6-6 6",
  rotateLeft: "M4 12a8 8 0 1 0 3-6.3M4 4v5h5",
  rotateRight: "M20 12a8 8 0 1 1-3-6.3M20 4v5h-5",
  tiltUp: "M5 14l7-7 7 7M5 20h14",
  tiltDown: "M5 10l7 7 7-7M5 4h14",
  zoomIn: "M12 5v14M5 12h14",
  zoomOut: "M5 12h14",
  reset: "M9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0M12 3v3M12 18v3M3 12h3M18 12h3",
};

interface Control {
  move: CameraMove;
  label: string;
  key: string;
}

/** Laid out four across: rotate, pan and zoom around a centre reset button, tilt on the bottom row. */
const LAYOUT: (Control | null)[] = [
  { move: "rotateLeft", label: "Rotate left", key: "Q" },
  { move: "panUp", label: "Pan up", key: "↑" },
  { move: "rotateRight", label: "Rotate right", key: "E" },
  { move: "zoomIn", label: "Zoom in", key: "+" },
  { move: "panLeft", label: "Pan left", key: "←" },
  { move: "reset", label: "Reset view", key: "0" },
  { move: "panRight", label: "Pan right", key: "→" },
  { move: "zoomOut", label: "Zoom out", key: "−" },
  { move: "tiltUp", label: "Tilt up", key: "W" },
  { move: "panDown", label: "Pan down", key: "↓" },
  { move: "tiltDown", label: "Tilt down", key: "S" },
  null,
];

/** For mouse and trackpad, where the gestures and keys do the job and a button pad would only add clutter. */
export function CameraHint() {
  return (
    <div className="hint3d" role="note" aria-label="3D view controls">
      <p><span>Drag</span> pan</p>
      <p><span>Right-drag or Ctrl-drag</span> rotate and tilt</p>
      <p><span>Scroll</span> zoom</p>
      <p className="keysline"><kbd>Q</kbd><kbd>E</kbd> rotate <kbd>W</kbd><kbd>S</kbd> tilt <kbd>0</kbd> reset</p>
    </div>
  );
}

/** On-screen camera controls for the 3D view, sized for fingers. The camera moves while a button is held. */
export function CameraPad({ onHold }: { onHold: (move: CameraMove, down: boolean) => void }) {
  const pressed = useRef<CameraMove | null>(null);

  const release = useCallback(() => {
    if (pressed.current) onHold(pressed.current, false);
    pressed.current = null;
  }, [onHold]);
  useEffect(() => release, [release]);

  const press = (move: CameraMove) => (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    release();
    pressed.current = move;
    onHold(move, true);
  };

  return (
    <div className="pad3d" role="group" aria-label="3D view controls">
      <div className="pad-grid">
        {LAYOUT.map((c, i) =>
          c ? (
            <button
              key={c.move}
              type="button"
              title={`${c.label} (${c.key})`}
              aria-label={c.label}
              aria-keyshortcuts={c.key}
              onPointerDown={press(c.move)}
              onPointerUp={release}
              onPointerCancel={release}
              onPointerLeave={release}
              onBlur={release}
              // Pointer presses are handled above; this is the keyboard's Enter or Space on a focused button.
              onClick={(e) => {
                if (e.detail !== 0) return;
                onHold(c.move, true);
                onHold(c.move, false);
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={GLYPH[c.move]} />
              </svg>
              <kbd>{c.key}</kbd>
            </button>
          ) : (
            <span key={i} />
          ),
        )}
      </div>
      <p className="pad-hint">Drag to pan · two fingers to rotate and tilt</p>
    </div>
  );
}
