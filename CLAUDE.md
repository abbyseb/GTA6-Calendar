# CLAUDE.md

Rules for any AI assistant (and human) working in this repo. They are strict: follow them unless the repo owner says otherwise in the task itself.

@AGENTS.md

## What this is

Mission Map turns calendar events into GTA-style missions on a dark city map. Signed in, it shows the user's own Google Calendar events in whatever city they are in; signed out, it shows sample events in Sydney. Events show as pins; hovering or clicking a pin opens a mission card with **Set destination** and **Open in Google Calendar**. A sidebar groups events into Main missions, Side missions and Other. Signed-in users can create missions (N), which are saved as events in their Google Calendar, tag people as guests, and note who will appreciate it.

Roadmap, in order. Do not start a later step inside an earlier one's PR.
1. App shell, map, mission cards with sample events (done).
2. Google sign-in and real Google Calendar events (done).
3. Supabase for saved data (custom places, mission categories, settings).
4. Deploy on Vercel.

## Stack (fixed; do not swap or add alternatives without asking)

- **Next.js 16, App Router, TypeScript strict**, React 19. Code lives in `src/`.
- **MapLibre GL JS 6** with **OpenFreeMap** vector tiles (OpenMapTiles schema). No Mapbox, no Google Maps, no Leaflet, no paid tile keys.
- Plain CSS in `src/app/globals.css` (CSS variables for the palette). No Tailwind, CSS-in-JS or UI kits.
- **Google sign-in**: OAuth 2 authorization code with PKCE in plain route handlers under `src/app/api/auth`, no auth library. Scopes are `calendar.events` (read and write events, so missions made in the app are saved) and `calendar.calendarlist.readonly`; never ask for broader scopes (full `calendar`, contacts, Gmail) without asking the owner. The session lives in an AES-GCM sealed, HTTP-only cookie (`src/lib/session.ts`).
- **Geocoding**: Photon (photon.komoot.io), free, OpenStreetMap data. Server side only, cached, at most 3 requests at a time. No paid geocoders.
- **Supabase** is the planned data store (step 3). Not installed yet; do not add it before then.
- npm is the package manager. Commit `package-lock.json`.

## Commands

| Task | Command |
| --- | --- |
| Dev server | `npm run dev` |
| Type check | `npm run typecheck` |
| Lint | `npm run lint` |
| Production build | `npm run build` |

Before every commit, `npm run typecheck`, `npm run lint` and `npm run build` must all pass with zero errors and zero warnings. Never commit with failing checks; never disable a lint rule or add `@ts-ignore` / `@ts-expect-error` / `eslint-disable` to get green.

## Layout

```
src/app/            routes, layout, global CSS
src/components/     React components (MissionMap, MissionCard, icons, pin markup)
src/app/api/        route handlers: auth (sign-in, callback, sign-out), missions (GET events as JSON,
                    POST a new event) and places (place search for the new-mission form)
src/lib/            logic and data, no React: events.ts, format.ts, mapStyle.ts, calendar.ts,
                    google.ts (OAuth + Calendar API), geocode.ts, session.ts, newMission.ts
scripts/            build helpers (copy-maplibre-worker.mjs)
```

- One component per file, named export or a single default export matching the file name.
- `src/lib` holds no React and no DOM access, so it can be tested and reused on the server.
- Use the `@/` import alias, never long relative paths like `../../`.

## Code rules

- TypeScript `strict` stays on. No `any`. Prefer `unknown` plus narrowing. Type casts (`as`) only where a library's types are wrong, with a short comment.
- Server Components by default. Add `"use client"` only to components that need state, effects or the browser.
- MapLibre touches `window` and WebGL, so it is only imported dynamically inside effects or through `next/dynamic` with `ssr: false` (see `MissionMapLoader.tsx`). Never import `maplibre-gl` at the top level of a server-rendered module.
- The MapLibre worker is served from `/public` and set with `setWorkerUrl`. `scripts/copy-maplibre-worker.mjs` copies it on install, dev and build. Do not remove that step.
- The map is created once per mount. Do not rebuild it on state changes; update sources, layers and marker classes instead.
- Coordinates are always `[longitude, latitude]`.
- Dates in event data are local `YYYY-MM-DD` and times `HH:MM` (24h). Format for display only through `src/lib/format.ts` (locale `en-AU`).
- Never render user or calendar text as HTML. React escapes text; anything built as an HTML string (marker markup) must escape it first, as `pin.ts` does.
- No secrets in the repo. Keys go in `.env.local` (git-ignored; `.env.example` lists them: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `AUTH_SECRET`) and are read through `process.env`. The app must still run, in demo mode, when they are missing.
- Writing to the calendar: only `POST /api/missions` writes, and it checks the request's `Origin`. Anyone tagged gets a real email from Google, so the form always shows exactly who will be invited before it sends. Mission Map's own fields (category, who will appreciate it, the exact spot) go in the event's private `extendedProperties` (keys prefixed `mm`), never in text guests can see.
- Google tokens never reach the browser: the page talks only to `/api/missions` and the auth routes.
- Route handlers that depend on the request call `await connection()` or read cookies before anything else, or Cache Components prerenders them at build time. Only values prefixed `NEXT_PUBLIC_` may reach the browser, and only if they are safe to be public.
- Keep dependencies minimal. Ask before adding any new package.
- Comments explain why, not what. No commented-out code, no TODOs without an issue link.

## Design rules

- Palette: dark land `#1b1d22`, water `#0e3a46`, motorways amber `#c48a2e`, accent hot pink `#ff4fa3`, HUD panels `rgba(22,22,27,.94)`. Add colours as CSS variables, not inline hex in components.
- Type: Barlow Condensed (700, uppercase) for titles and HUD labels, Barlow for body text, both via `next/font`.
- Pins: pink teardrop for main missions, black with pink for side missions and other. Initials or an icon inside.
- Every control has a keyboard shortcut and a visible hint (N, P, R, V, T, G, C, A, Esc; in 3D view also arrows, Q/E, W/S, +/−, 0). Keep `:focus-visible` outlines.
- Must work on phones: sidebar collapses to a "Missions" button and the card becomes a bottom sheet under 700px.
- Respect `prefers-reduced-motion`.
- Keep the map attribution visible (OpenFreeMap, OpenMapTiles, OpenStreetMap). It is a licence requirement.

## Git and PRs

- Work on a feature branch; never push to `main` directly.
- Small, focused commits with imperative messages (`Add mission sidebar`, `Fix card position on resize`).
- **No AI attribution anywhere**: no `Co-Authored-By` trailers, session links or "Generated with" footers in commits, PR titles or PR bodies.
- PR description: what changed, why, how it was checked (commands run, screens checked).
