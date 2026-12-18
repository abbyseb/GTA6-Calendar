"use client";

import type { Ref } from "react";
import { CATEGORY_LABEL, type Mission, type Person } from "@/lib/events";
import { formatWhen, googleCalendarUrl, initialsOf } from "@/lib/format";
import { Icon } from "./icons";

interface Props {
  ref: Ref<HTMLElement>;
  mission: Mission | null;
  isDestination: boolean;
  onToggleDestination: () => void;
  /** Absent when this mission can't be marked done (a read-only calendar). */
  onToggleDone?: () => void;
  /** Asking whether to email the guests before completing. */
  confirming?: boolean;
  onConfirm?: (tell: boolean) => void;
  onCancelConfirm?: () => void;
  onClose: () => void;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
}

/** "Priya", "Priya and Sam", "Priya, Sam and 2 others". */
function namesOf(people: Person[]): string {
  const names = people.map((p) => {
    const first = p.name.split(" ")[0] || p.email.split("@")[0];
    return first.charAt(0).toUpperCase() + first.slice(1);
  });
  if (names.length <= 2) return names.join(" and ");
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} ${names.length === 3 ? "other" : "others"}`;
}

/** The dark HUD card shown beside a pin on hover or click. */
export function MissionCard({ ref, mission: m, isDestination, onToggleDestination, onToggleDone, confirming, onConfirm, onCancelConfirm, onClose, onPointerEnter, onPointerLeave }: Props) {
  return (
    <article
      ref={ref}
      className={`card ${m ? "show" : ""}`}
      role="dialog"
      aria-label={m?.title ?? "Mission"}
      aria-hidden={!m}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      {m && (
        <>
          <button className="x" aria-label="Close" onClick={onClose}>
            ×
          </button>
          <header>
            <span className="badge">{m.icon ? <Icon name={m.icon} strokeWidth={2.2} /> : m.initials}</span>
            <h3 className="cap">{m.title}</h3>
            <span className={`kind cap ${m.category !== "main" && !m.done ? "muted" : ""}`}>
              {m.done ? "Completed" : CATEGORY_LABEL[m.category]}
            </span>
          </header>
          {m.appreciate && (
            <div className="appr-wrap">
              <p className="appr">
                <span className="appr-ini" aria-hidden="true">
                  {initialsOf(m.appreciate.name)}
                </span>
                <span className="heart" aria-hidden="true">
                  +♥
                </span>
                {m.appreciate.line}
              </p>
              {m.appreciate.why && <p className="why">{m.appreciate.why}</p>}
            </div>
          )}
          {m.summary && <p className="sum">{m.summary}</p>}
          <p className="meta">
            <span className="t">{formatWhen(m)}</span>
            {m.calendar && <span className="cal"> · {m.calendar}</span>}
            <br />
            {m.place}
            {m.address && (
              <>
                <br />
                {m.address}
              </>
            )}
          </p>
          {m.with && <p className="with">+ with {m.with}</p>}
          {m.description && (
            <div className="desc" tabIndex={0}>
              {m.description}
            </div>
          )}
          {confirming && onConfirm ? (
            <div className="tell" role="group" aria-label="Tell the guests?">
              <p>
                Tell {namesOf(m.tell ?? [])}? Google will email them that you completed this. Choose Complete only to
                keep it to yourself.
              </p>
              <div className="btns">
                <button className="go" onClick={() => onConfirm(true)}>
                  Complete and tell <kbd>T</kbd>
                </button>
                <button onClick={() => onConfirm(false)}>
                  Complete only <kbd>C</kbd>
                </button>
                <button onClick={onCancelConfirm}>
                  Cancel <kbd>Esc</kbd>
                </button>
              </div>
            </div>
          ) : (
          <div className="btns">
            {onToggleDone && (
              <button className={m.done ? "on" : "go"} onClick={onToggleDone}>
                {m.done ? "Mark not done" : "Complete mission"} <kbd>C</kbd>
              </button>
            )}
            <button className={isDestination ? "on" : ""} onClick={onToggleDestination}>
              {isDestination ? "Remove destination" : "Set destination"}
            </button>
            <a href={googleCalendarUrl(m)} target="_blank" rel="noopener noreferrer">
              Open in Google Calendar
            </a>
          </div>
          )}
        </>
      )}
    </article>
  );
}
