# Mission Map

Your calendar events as GTA-style missions on a dark city map.

Sign in with Google to see your next 30 days of events on the map, wherever you are. Signed out, the app shows sample events in Sydney. Supabase storage and Vercel deployment come next.

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:3000. Without the Google settings below it runs in demo mode with sample events.

## Google sign-in setup

The app asks Google for read-only access to your calendar events. You need your own OAuth client from Google Cloud (free).

1. Go to [console.cloud.google.com](https://console.cloud.google.com) and create a project, for example "Mission Map".
2. Open **APIs & Services → Library**, search for **Google Calendar API** and click **Enable**.
3. Open **Google Auth Platform** (APIs & Services → OAuth consent screen) and click **Get started**:
   - App name: `Mission Map`, user support email: your email.
   - Audience: **External**.
   - Contact email: your email. Agree and **Create**.
4. **Audience → Test users → Add users**: add the Google account whose calendar you want to see. While the app is in Testing, only these accounts can sign in.
5. **Data Access → Add or remove scopes**: tick `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`, and paste these two under "Manually add scopes", one per line:
   `https://www.googleapis.com/auth/calendar.events.readonly`
   `https://www.googleapis.com/auth/calendar.calendarlist.readonly` **Update**, then **Save**.
6. **Clients → Create client**:
   - Application type: **Web application**, name: `Mission Map`.
   - Authorized JavaScript origins: `http://localhost:3000`
   - Authorized redirect URIs: `http://localhost:3000/api/auth/callback/google`
   - **Create**, then copy the Client ID and Client secret (download the JSON; the secret is only shown once).
7. In the project folder, copy `.env.example` to `.env.local` and fill it in:

   ```bash
   GOOGLE_CLIENT_ID=1234-abc.apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=GOCSPX-...
   AUTH_SECRET=   # paste the output of: openssl rand -base64 32
   ```

8. Restart `npm run dev`, open http://localhost:3000 (use `localhost`, not `127.0.0.1`, so it matches the redirect URI) and press **G**. Google warns that it hasn't verified the app: click **Continue**, and tick the calendar box.

When the app is deployed, add `https://<your-domain>` as another JavaScript origin and `https://<your-domain>/api/auth/callback/google` as another redirect URI, and set the same three variables in the host's settings.

While the Google app is in Testing, Google ends the sign-in after 7 days; press G to sign in again.

### How events become missions

- Events come from every calendar ticked in your Google Calendar sidebar (your own, shared ones, and Outlook or iCloud calendars subscribed in Google), from now to 30 days ahead. An event that appears on two calendars shows once. Public holiday and birthday calendars are left out, since they never have a place. Google refreshes subscribed outside calendars only every few hours, so their new events show up late. Cancelled events, events you declined, birthdays, working-location and out-of-office entries are skipped. 
- Each location is looked up with [Photon](https://photon.komoot.io), a free OpenStreetMap geocoder. Video-call links and events without a location are listed under **No location** in the sidebar.
- Events with other guests are main missions, events on your own are side missions, and all-day events and focus time go under Other.
- The map frames your main cluster of events, so a single trip far away doesn't zoom out to the whole country. With no placed events it shows Sydney.
- Signing out (G) clears the session cookie and revokes the app's access in your Google account.

## Controls

| Key | Action |
| --- | --- |
| Hover / click a pin | Open the mission card |
| P | Add location (coming soon) |
| R | Recenter on the city |
| V | Toggle 3D view |
| T | Tour the main missions |
| G | Sign in with Google / sign out |
| Esc | Close the card or stop the tour |

## How it's built

- Next.js (App Router, TypeScript) and MapLibre GL JS.
- Map tiles and fonts from [OpenFreeMap](https://openfreemap.org): free, no API key. The dark style is in `src/lib/mapStyle.ts`.
- Google sign-in is OAuth with PKCE in plain route handlers (`src/app/api/auth`). The session, including the refresh token, is kept in an encrypted, HTTP-only cookie; there is no database yet.
- Calendar loading and geocoding: `src/app/api/missions/route.ts`, `src/lib/calendar.ts`, `src/lib/geocode.ts`.
- Sample events are in `src/lib/events.ts`.

Map and place data © OpenStreetMap contributors.
