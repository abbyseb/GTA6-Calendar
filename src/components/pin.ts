import type { Mission } from "@/lib/events";
import { ICON_PATHS } from "./icons";

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Teardrop pin as an SVG string: pink for main missions, black for the rest. */
export function pinSvg(e: Mission): string {
  const main = e.category === "main";
  const fill = main ? "#ff4fa3" : "#1b1b20";
  const fg = main ? "#1b1b20" : "#ff4fa3";
  const stroke = main ? "#b02a6c" : "#ffffff";
  const inner = e.icon
    ? `<g transform="translate(9.5 8.5) scale(.71)" fill="none" stroke="${fg}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${ICON_PATHS[e.icon]}</g>`
    : `<text x="18" y="21.5" text-anchor="middle" fill="${fg}" class="pin-ini">${esc(e.initials ?? "")}</text>`;
  return `<svg viewBox="0 0 36 46" aria-hidden="true"><path d="M18 45C18 45 3 28 3 17A15 15 0 1 1 33 17C33 28 18 45 18 45Z" fill="${fill}" stroke="${stroke}" stroke-width="1.6"/>${inner}</svg>`;
}

export const HOME_SVG =
  '<svg viewBox="0 0 26 26" aria-hidden="true"><circle cx="13" cy="13" r="12" fill="#fff" stroke="#1b1b20" stroke-width="2"/><path d="M13 5l6 14-6-4-6 4z" fill="#1b1b20"/></svg>';

/** The new mission's place while it is being made: a pink outline pin with a plus. */
export const DRAFT_SVG =
  '<svg viewBox="0 0 36 46" aria-hidden="true"><path d="M18 45C18 45 3 28 3 17A15 15 0 1 1 33 17C33 28 18 45 18 45Z" fill="#1b1b20" stroke="#ff4fa3" stroke-width="2.4" stroke-dasharray="4 2.5"/><path d="M18 10v14M11 17h14" stroke="#ff4fa3" stroke-width="2.6" stroke-linecap="round"/></svg>';
