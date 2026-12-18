"use client";

import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { MissionCategory, Person } from "@/lib/events";
import { formatDmy, formatWhen, initialsOf, maskDmy, parseDmy } from "@/lib/format";
import { isPlacesResponse, type PlaceHit } from "@/lib/geocode";
import type { WritableCalendar } from "@/lib/google";
import { appreciateLine, isCreateResponse, isEmail, LIMITS, type CreateResponse } from "@/lib/newMission";

interface Props {
  calendars: WritableCalendar[];
  people: Person[];
  canWrite: boolean;
  /** The place chosen by search, by clicking the map or by dragging the draft pin. */
  place: PlaceHit | null;
  placeBusy: boolean;
  hidden: boolean;
  onPlace: (p: PlaceHit | null) => void;
  onPickOnMap: () => void;
  /** Map centre, so searches prefer nearby places. */
  near: () => [number, number] | null;
  onSaved: (res: Extract<CreateResponse, { status: "ok" }>) => void;
  onClose: () => void;
}

const CATEGORY_CHOICES: { key: MissionCategory; label: string; hint: string }[] = [
  { key: "main", label: "Main", hint: "Pink pin" },
  { key: "side", label: "Side", hint: "Black pin" },
  { key: "other", label: "Other", hint: "Black pin" },
];

const SEARCH_DELAY_MS = 450;

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Starts on the next full hour, for an hour. */
function defaultTimes() {
  const s = new Date();
  s.setHours(s.getHours() + 1, 0, 0, 0);
  const e = new Date(s.getTime() + 3_600_000);
  return { date: ymd(s), start: hm(s), end: hm(e) };
}

const label = (p: Person) => p.name || p.email;

/** The New mission panel: details, place, tagged people, and an invite check before saving. */
export function NewMissionForm({ calendars, people, canWrite, place, placeBusy, hidden, onPlace, onPickOnMap, near, onSaved, onClose }: Props) {
  const ids = useId();
  const titleRef = useRef<HTMLInputElement>(null);
  const [times] = useState(defaultTimes);

  const [title, setTitle] = useState("");
  const [calendarId, setCalendarId] = useState(calendars[0]?.id ?? "");
  const [category, setCategory] = useState<MissionCategory>("main");
  /** ISO date for saving, or "" while the typed DD/MM/YYYY isn't a real date yet. */
  const [date, setDate] = useState(times.date);
  const [dateText, setDateText] = useState(() => formatDmy(times.date));
  const [start, setStart] = useState(times.start);
  const [end, setEnd] = useState(times.end);
  const [allDay, setAllDay] = useState(false);
  const [description, setDescription] = useState("");

  const [placeQuery, setPlaceQuery] = useState("");
  /** The latest search answer, kept with its query so a stale one is never shown. */
  const [found, setFound] = useState<{ q: string; hits: PlaceHit[]; msg: string }>({ q: "", hits: [], msg: "" });
  const searchQ = placeQuery.trim();
  const placeHits = found.q === searchQ ? found.hits : [];
  const placeMsg = found.q === searchQ ? found.msg : "";

  const [guests, setGuests] = useState<Person[]>([]);
  const [tagQuery, setTagQuery] = useState("");
  const [tagIndex, setTagIndex] = useState(0);
  const [notify, setNotify] = useState(true);

  const [forName, setForName] = useState("");
  const [forLine, setForLine] = useState("");
  const [forWhy, setForWhy] = useState("");

  const [reviewing, setReviewing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [signIn, setSignIn] = useState(false);

  useEffect(() => titleRef.current?.focus(), []);

  // ----- place search, debounced to go easy on the free geocoder -----
  useEffect(() => {
    const q = searchQ;
    if (q.length < 3) return;
    const ctrl = new AbortController();
    const t = window.setTimeout(() => {
      const params = new URLSearchParams({ q });
      const c = near();
      if (c) {
        params.set("lon", String(c[0]));
        params.set("lat", String(c[1]));
      }
      setFound({ q, hits: [], msg: "Searching…" });
      fetch(`/api/places?${params}`, { signal: ctrl.signal })
        .then((r) => r.json())
        .then((body: unknown) => {
          if (!isPlacesResponse(body)) throw new Error("bad reply");
          if (body.status === "error") return setFound({ q, hits: [], msg: body.message });
          const msg = body.places.length ? "" : "No match. Try a street or suburb, or pick it on the map.";
          setFound({ q, hits: body.places, msg });
        })
        .catch(() => {
          if (!ctrl.signal.aborted) setFound({ q, hits: [], msg: "Search failed. Pick the place on the map instead." });
        });
    }, SEARCH_DELAY_MS);
    return () => {
      window.clearTimeout(t);
      ctrl.abort();
    };
  }, [searchQ, near]);

  const choosePlace = (p: PlaceHit) => {
    onPlace(p);
    setPlaceQuery("");
  };

  // ----- tagging people -----
  const tagged = useMemo(() => new Set(guests.map((g) => g.email)), [guests]);
  const suggestions = useMemo(() => {
    const q = tagQuery.trim().toLowerCase();
    if (!q) return [];
    return people
      .filter((p) => !tagged.has(p.email) && (p.name.toLowerCase().includes(q) || p.email.includes(q)))
      .slice(0, 6);
  }, [people, tagged, tagQuery]);
  const typedEmail = tagQuery.trim().toLowerCase();
  const canAddTyped = isEmail(typedEmail) && !tagged.has(typedEmail) && !suggestions.some((s) => s.email === typedEmail);
  const options: Person[] = canAddTyped ? [...suggestions, { name: "", email: typedEmail }] : suggestions;
  const activeTag = Math.min(tagIndex, Math.max(options.length - 1, 0));

  const addGuest = (p: Person) => {
    if (guests.length >= LIMITS.guests) return setError(`Tag up to ${LIMITS.guests} people`);
    setGuests((g) => (g.some((x) => x.email === p.email) ? g : [...g, p]));
    setTagQuery("");
    setTagIndex(0);
    setError("");
  };

  const removeGuest = (email: string) => {
    const gone = guests.find((g) => g.email === email);
    setGuests((g) => g.filter((x) => x.email !== email));
    if (gone && forName === label(gone)) setForName("");
  };

  const onTagKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" && options.length) {
      e.preventDefault();
      setTagIndex((activeTag + 1) % options.length);
    } else if (e.key === "ArrowUp" && options.length) {
      e.preventDefault();
      setTagIndex((activeTag - 1 + options.length) % options.length);
    } else if (e.key === "Enter" || e.key === "," || e.key === "Tab") {
      if (!tagQuery.trim()) return;
      const pick = options[activeTag];
      if (pick) {
        e.preventDefault();
        addGuest(pick);
      } else if (e.key !== "Tab") {
        e.preventDefault();
        setError(`Type a full email address, or pick someone you've met with before`);
      }
    } else if (e.key === "Backspace" && !tagQuery && guests.length) {
      removeGuest(guests[guests.length - 1].email);
    }
  };

  // ----- saving -----
  const calendar = calendars.find((c) => c.id === calendarId);
  const invites = notify ? guests : [];
  const when = formatWhen({ date, start, end, allDay });
  const shownLine = forName ? forLine.trim() || appreciateLine(forName) : "";

  const check = (): string => {
    if (!canWrite) return "Sign in again so Mission Map can add events to your calendar";
    if (!title.trim()) return "Give the mission a name";
    if (!calendar) return "Pick a calendar";
    if (!date) return "Enter the date as DD/MM/YYYY";
    if (!allDay && (!start || !end)) return "Pick a start and end time";
    if (!allDay && start === end) return "End time must differ from the start";
    if (tagQuery.trim()) return "Press Enter to tag the person you typed, or clear the box";
    return "";
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = check();
    if (problem) return setError(problem);
    setError("");
    // Anyone tagged gets a real email from Google, so show exactly who before it goes.
    if (invites.length > 0 && !reviewing) return setReviewing(true);

    setSaving(true);
    try {
      const res = await fetch("/api/missions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          calendarId,
          category,
          date,
          start,
          end,
          allDay,
          place: place?.place ?? placeQuery.trim(),
          address: place?.address ?? "",
          coords: place?.coords ?? null,
          guests: guests.map((g) => g.email),
          notify,
          appreciate: forName ? { name: forName, line: shownLine, why: forWhy } : null,
          description,
        }),
      });
      const body: unknown = await res.json().catch(() => null);
      if (!isCreateResponse(body)) throw new Error("bad reply");
      if (body.status === "error") {
        setReviewing(false);
        setSignIn(body.signIn === true);
        return setError(body.message);
      }
      onSaved(body);
    } catch {
      setReviewing(false);
      setError("Couldn't reach the app. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  const onPanelKey = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      if (reviewing) setReviewing(false);
      else onClose();
    }
  };

  return (
    <form
      className={`compose ${hidden ? "away" : ""}`}
      aria-label="New mission"
      onSubmit={submit}
      onKeyDown={onPanelKey}
      noValidate
    >
      <header>
        <h2 className="cap">New mission</h2>
        <button type="button" className="x-plain" aria-label="Close (Esc)" onClick={onClose}>
          ×
        </button>
      </header>

      {!canWrite && (
        <p className="warn">
          Mission Map can only read your calendar so far. <a href="/api/auth/signin">Sign in again</a> and allow it to
          add events.
        </p>
      )}

      {reviewing ? (
        <section className="review" aria-live="polite">
          <h3 className="cap">Send {invites.length === 1 ? "this invite" : `${invites.length} invites`}?</h3>
          <p>
            Google Calendar will email an invite for <strong>{title.trim()}</strong> ({when}) from your Google account
            to:
          </p>
          <ul className="who">
            {invites.map((g) => (
              <li key={g.email}>
                <span className="ini">{initialsOf(label(g))}</span>
                <span>
                  {g.name && <strong>{g.name} </strong>}
                  <span className="mail">{g.email}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="fine">They&apos;ll see the title, time, place, description and the other guests.
            {forName && " Who will appreciate it stays private to you."}</p>
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          <div className="btns">
            <button type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save and send"}
            </button>
            <button type="button" className="ghost" onClick={() => setReviewing(false)} disabled={saving}>
              Back
            </button>
          </div>
        </section>
      ) : (
        <>
          <label className="fld">
            <span>Mission</span>
            <input
              ref={titleRef}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={LIMITS.title}
              placeholder="Pick up Mum from the airport"
              required
            />
          </label>

          <fieldset className="seg">
            <legend>Type</legend>
            {CATEGORY_CHOICES.map((c) => (
              <label key={c.key} className={category === c.key ? "on" : ""} title={c.hint}>
                <input type="radio" name={`${ids}-cat`} checked={category === c.key} onChange={() => setCategory(c.key)} />
                {c.label}
              </label>
            ))}
          </fieldset>

          <div className="row">
            <label className="fld">
              <span>Date</span>
              <input
                value={dateText}
                onChange={(e) => {
                  const text = maskDmy(e.target.value);
                  setDateText(text);
                  setDate(parseDmy(text));
                }}
                inputMode="numeric"
                autoComplete="off"
                placeholder="DD/MM/YYYY"
                required
              />
            </label>
            {!allDay && (
              <>
                <label className="fld">
                  <span>Start</span>
                  <input type="time" value={start} onChange={(e) => setStart(e.target.value)} required />
                </label>
                <label className="fld">
                  <span>End</span>
                  <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} required />
                </label>
              </>
            )}
          </div>
          <label className="check">
            <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /> All day
          </label>
          {!allDay && end && start && end < start && <p className="fine">Ends the next day.</p>}

          <div className="fld">
            <span id={`${ids}-place`}>Place</span>
            {place ? (
              <div className="chosen">
                <span>
                  <strong>{place.place}</strong>
                  {place.address && <small>{place.address}</small>}
                </span>
                <button type="button" className="link" onClick={onPickOnMap}>
                  Move
                </button>
                <button type="button" className="link" onClick={() => onPlace(null)}>
                  Clear
                </button>
              </div>
            ) : (
              <>
                <div className="inline">
                  <input
                    aria-labelledby={`${ids}-place`}
                    value={placeQuery}
                    onChange={(e) => setPlaceQuery(e.target.value)}
                    placeholder="Search an address or venue"
                    maxLength={LIMITS.place}
                  />
                  <button type="button" className="ghost" onClick={onPickOnMap} disabled={placeBusy}>
                    {placeBusy ? "Finding…" : "Pick on map"}
                  </button>
                </div>
                {placeHits.length > 0 && (
                  <ul className="hits">
                    {placeHits.map((h) => (
                      <li key={`${h.coords[0]},${h.coords[1]},${h.place}`}>
                        <button type="button" onClick={() => choosePlace(h)}>
                          <strong>{h.place}</strong>
                          {h.address && <small>{h.address}</small>}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {placeMsg && <p className="fine">{placeMsg}</p>}
              </>
            )}
          </div>

          <div className="fld">
            <label htmlFor={`${ids}-tag`}>Tag people</label>
            {guests.length > 0 && (
              <ul className="chips" aria-label="Tagged people">
                {guests.map((g) => (
                  <li key={g.email} title={g.email}>
                    {label(g)}
                    <button type="button" aria-label={`Remove ${label(g)}`} onClick={() => removeGuest(g.email)}>
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <input
              id={`${ids}-tag`}
              role="combobox"
              aria-expanded={options.length > 0}
              aria-controls={`${ids}-tag-list`}
              aria-activedescendant={options.length ? `${ids}-opt-${activeTag}` : undefined}
              aria-autocomplete="list"
              value={tagQuery}
              onChange={(e) => {
                setTagQuery(e.target.value.replace(/,/g, ""));
                setTagIndex(0);
              }}
              onKeyDown={onTagKey}
              placeholder={people.length ? "Name or email" : "Email address"}
              autoComplete="off"
            />
            {options.length > 0 && (
              <ul className="hits" role="listbox" id={`${ids}-tag-list`}>
                {options.map((p, i) => (
                  <li key={p.email} role="option" id={`${ids}-opt-${i}`} aria-selected={i === activeTag}>
                    <button
                      type="button"
                      tabIndex={-1}
                      className={i === activeTag ? "on" : ""}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => addGuest(p)}
                    >
                      <strong>{p.name || `Invite ${p.email}`}</strong>
                      {p.name && <small>{p.email}</small>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {guests.length > 0 && (
              <label className="check">
                <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Email them an
                invite from Google Calendar
              </label>
            )}
          </div>

          <div className="fld">
            <label htmlFor={`${ids}-for`}>Who&apos;ll appreciate this? (optional, only you see it)</label>
            {guests.length > 0 && (
              <div className="quick">
                {guests.map((g) => (
                  <button
                    type="button"
                    key={g.email}
                    className={forName === label(g) ? "on" : ""}
                    onClick={() => setForName(forName === label(g) ? "" : label(g))}
                  >
                    {label(g)}
                  </button>
                ))}
              </div>
            )}
            <input
              id={`${ids}-for`}
              value={forName}
              onChange={(e) => setForName(e.target.value)}
              maxLength={LIMITS.name}
              placeholder="Mum, Maya, the team…"
            />
            {forName.trim() && (
              <>
                <p className="appr preview" aria-label="Preview">
                  <span className="appr-ini">{initialsOf(forName)}</span>
                  <span className="heart" aria-hidden="true">
                    +♥
                  </span>
                  {shownLine}
                </p>
                <input
                  aria-label="Wording"
                  value={forLine}
                  onChange={(e) => setForLine(e.target.value)}
                  maxLength={LIMITS.line}
                  placeholder={appreciateLine(forName.trim())}
                />
                <input
                  aria-label="Why"
                  value={forWhy}
                  onChange={(e) => setForWhy(e.target.value)}
                  maxLength={LIMITS.why}
                  placeholder="Why (optional)"
                />
              </>
            )}
          </div>

          <label className="fld">
            <span>Notes</span>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={LIMITS.description} rows={3} />
          </label>

          {calendars.length > 1 && (
            <label className="fld">
              <span>Calendar</span>
              <select value={calendarId} onChange={(e) => setCalendarId(e.target.value)}>
                {calendars.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.primary ? `${c.name || "My calendar"} (main)` : c.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <p className="fine invite-note">
            {invites.length === 0
              ? guests.length > 0
                ? "Tagged people are added as guests without an email."
                : "Nobody is invited. It's saved to your Google Calendar only."
              : `${invites.length === 1 ? label(invites[0]) : `${invites.length} people`} will get an email invite. You'll see who before it sends.`}
          </p>
          {error && (
            <p className="err" role="alert">
              {error}{" "}
              {signIn && <a href="/api/auth/signin">Sign in again</a>}
            </p>
          )}
          <div className="btns">
            <button type="submit" disabled={saving || !canWrite}>
              {saving ? "Saving…" : invites.length > 0 ? "Review invites" : "Save mission"}
            </button>
            <button type="button" className="ghost" onClick={onClose}>
              Cancel <kbd>Esc</kbd>
            </button>
          </div>
        </>
      )}
    </form>
  );
}
