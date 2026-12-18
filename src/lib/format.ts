import type { Mission } from "./events";

export function formatTime(t: string): string {
  const [h24, m] = t.split(":").map(Number);
  const ap = h24 >= 12 ? "pm" : "am";
  const h = h24 % 12 || 12;
  return `${h}${m ? ":" + String(m).padStart(2, "0") : ""} ${ap}`;
}

export function formatDate(d: string): string {
  const [y, m, dd] = d.split("-").map(Number);
  return new Date(y, m - 1, dd)
    .toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" });
}

/** "2026-12-19" as "19/12/2026". */
export function formatDmy(date: string): string {
  const [y, m, d] = date.split("-");
  return `${d}/${m}/${y}`;
}

/** Digits typed into a date field, laid out as DD/MM/YYYY. */
export function maskDmy(raw: string): string {
  const d = raw.replace(/\D/g, "").slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join("/");
}

/** "19/12/2026" as "2026-12-19", or "" unless it is a real calendar date. */
export function parseDmy(text: string): string {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  if (!m) return "";
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  const real = t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
  return real ? `${m[3]}-${m[2]}-${m[1]}` : "";
}

/** "Thu 11 Dec · 9 am–10:30 am", or "Thu 11 Dec · All day". */
export function formatWhen(e: Pick<Mission, "date" | "start" | "end" | "allDay">, withEnd = true): string {
  if (e.allDay) return `${formatDate(e.date)} · All day`;
  return `${formatDate(e.date)} · ${formatTime(e.start)}${withEnd ? "–" + formatTime(e.end) : ""}`;
}

/** The event itself for real events; for sample events, a new-event template with its details. */
export function googleCalendarUrl(e: Mission): string {
  if (e.url) return e.url;
  const stamp = (t: string) => e.date.replace(/-/g, "") + "T" + t.replace(":", "") + "00";
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: e.title,
    dates: `${stamp(e.start)}/${stamp(e.end)}`,
    details: e.summary + (e.description ? "\n\n" + e.description : ""),
    location: [e.place, e.address].filter(Boolean).join(", "),
  });
  return "https://calendar.google.com/calendar/render?" + params.toString();
}

/** Straight-line distance in km between two [lng, lat] points. */
export function distanceKm(a: [number, number], b: [number, number]): number {
  const R = 6371;
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b[1] - a[1]);
  const dLng = rad(b[0] - a[0]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/** Up to two capital initials for a person's badge: "Maya Lee" → "ML". */
export function initialsOf(name: string): string {
  const words = name.match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join("") || "?";
}
