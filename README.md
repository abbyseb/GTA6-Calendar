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

The app asks Google for access to your calendar events (to show them, and to save missions you create) and a read-only list of your calendars. You need your own OAuth client from Google Cloud (free).

1. Go to [console.cloud.google.com](https://console.cloud.google.com) and create a project, for example "Mission Map".
2. Open **APIs & Services → Library**, search for **Google Calendar API** and click **Enable**.
3. Open **Google Auth Platform** (APIs & Services → OAuth consent screen) and click **Get started**:
   - App name: `Mission Map`, user support email: your email.
   - Audience: **External**.
   - Contact email: your email. Agree and **Create**.
4. **Audience → Test users → Add users**: add the Google account whose calendar you want to see. While the app is in Testing, only these accounts can sign in.
5. **Data Access → Add or remove scopes**: tick `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`, and paste these two under "Manually add scopes", one per line:
   `https://www.googleapis.com/auth/calendar.events`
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

### Completing missions and alerts

- **Complete mission** (or **C**) on a mission card shows a "Mission passed" banner, greys the pin with a tick and moves it to **Completed** in the sidebar. A completed mission disappears from the map and the sidebar 24 hours after you completed it, or when its event ends, whichever comes first. For your own calendars the flag and the time are saved on the Google Calendar event itself (a private property, `mmDone`), so it follows you across devices and nothing else in the event changes. Shared calendars you can't edit don't offer the button, and signed out the sample missions only remember it until you reload. Missions completed before the time was saved stay until their event ends.
- **Telling the guests.** On an event you organise that has other guests, completing it first asks "Tell Priya and 2 others?". **Complete and tell** (**T**) adds a "Marked completed by you (Mission Map)" line to the event description and has Google email the guests the update; **Complete only** (**C**) keeps it private. A calendar event can't carry a message of its own, so this is an event update, not a free-form email. Each event is told once, undoing never emails anyone (and doesn't remove the line), and events you don't organise can't be told.
- **Alerts** (**A**) asks the browser for notification permission once, then checks your calendar every minute while the page is open. A mission that turns up on the calendar, or one that starts within 10 minutes, shows a toast; if the tab is in the background it is a system notification too. Nothing is sent while the page is closed: that needs a server to push, which comes with the deploy.

### How events become missions

- Events come from every calendar ticked in your Google Calendar sidebar (your own, shared ones, and Outlook or iCloud calendars subscribed in Google), from now to 30 days ahead. An event that appears on two calendars shows once. Public holiday and birthday calendars are left out, since they never have a place. Google refreshes subscribed outside calendars only every few hours, so their new events show up late. Cancelled events, events you declined, birthdays, working-location and out-of-office entries are skipped. 
- Each location is looked up with [Photon](https://photon.komoot.io), a free OpenStreetMap geocoder. Video-call links and events without a location are listed under **No location** in the sidebar.
- Events with other guests are main missions, events on your own are side missions, and all-day events and focus time go under Other.
- The map frames your main cluster of events, so a single trip far away doesn't zoom out to the whole country. With no placed events it shows Sydney.
- Signing out (G) clears the session cookie and revokes the app's access in your Google account.

### Creating missions

Press **N** (or the **+** in the sidebar) when signed in.

- **Mission, type, date and time**: saved as an event in the calendar you pick (only calendars you can edit are offered). Main or Side sets the pin colour; it's stored on the event, so it sticks even with no guests.
- **Place**: search an address or venue, or press **Pick on map** and click the spot. Drag the dashed pin to fine-tune. The exact spot is saved with the event, so it lands where you put it. Leave it empty and the event goes under **No location**.
- **Tag people**: type a name to pick someone from your recent events, or type any email address. Tagged people become guests on the Google event. With **Email them an invite** ticked, the form shows exactly who will get an email from Google before it sends.
- **Who'll appreciate this?**: optional. Shows on the card as "+♥ Maya will appreciate this", with your own wording and a reason if you like. It's stored privately on your copy of the event, so guests never see it. For events made in Google Calendar, a description line like `♥ Maya` does the same.

If you signed in before creating missions existed, the form asks you to sign in again so Google can grant the new permission.

## Controls

| Key | Action |
| --- | --- |
| Hover / click a pin | Open the mission card |
| N | New mission |
| C | Complete the open mission (or mark it not done) |
| A | Alerts on or off: notify about new and upcoming missions |
| P | Add location (coming soon) |
| R | Recenter on the city |
| V | Toggle 3D view |
| Arrows, Q / E, W / S, + / −, 0 | In 3D view: pan, rotate, tilt, zoom, reset the view (also on-screen buttons; hold to repeat) |
| T | Tour the main missions |
| G | Sign in with Google / sign out |
| Esc | Close the card or new-mission panel, or stop the tour |

## How it's built

- Next.js (App Router, TypeScript) and MapLibre GL JS.
- Map tiles and fonts from [OpenFreeMap](https://openfreemap.org): free, no API key. The dark style is in `src/lib/mapStyle.ts`.
- Google sign-in is OAuth with PKCE in plain route handlers (`src/app/api/auth`). The session, including the refresh token, is kept in an encrypted, HTTP-only cookie; there is no database yet.
- Calendar loading and geocoding: `src/app/api/missions/route.ts`, `src/lib/calendar.ts`, `src/lib/geocode.ts`.
- Sample events are in `src/lib/events.ts`.

Map and place data © OpenStreetMap contributors.
