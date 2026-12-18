"use client";

import type { Alert } from "./useAlerts";

interface Props {
  alert: Alert | null;
  onOpen: (id: string) => void;
  onDismiss: () => void;
}

/** A short-lived card for new and upcoming missions; clicking it opens the mission. */
export function Toast({ alert, onOpen, onDismiss }: Props) {
  if (!alert) return null;
  const { id } = alert;
  return (
    <div className="toast" role="status">
      <button className="toast-main" disabled={!id} onClick={() => id && onOpen(id)}>
        <strong className="cap">{alert.title}</strong>
        <span>{alert.body}</span>
      </button>
      <button className="toast-x" aria-label="Dismiss" onClick={onDismiss}>
        ×
      </button>
    </div>
  );
}
