# Mission Map

Your calendar events as GTA-style missions on a dark city map of Sydney.

This first version uses sample events. Google sign-in, real Google Calendar events, Supabase storage and Vercel deployment come next.

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:3000.

## Controls

| Key | Action |
| --- | --- |
| Hover / click a pin | Open the mission card |
| P | Add location (coming soon) |
| R | Recenter on the city |
| V | Toggle 3D view |
| T | Tour the main missions |
| Esc | Close the card or stop the tour |

## How it's built

- Next.js (App Router, TypeScript) and MapLibre GL JS.
- Map tiles and fonts from [OpenFreeMap](https://openfreemap.org): free, no API key. The dark style is in `src/lib/mapStyle.ts`.
- Sample events are in `src/lib/events.ts`.

Map data © OpenStreetMap contributors.
