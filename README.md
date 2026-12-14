# 107.1 YS FM

Vercel-hosted radio player with one shared station state for all listeners.
The first listener can start the station; listeners joining later seek to the
same recording position. Track changes are broadcast through Supabase Realtime.
The Vercel API searches Wikimedia Commons and only accepts files marked Public
Domain or CC0. It does not use MP3Juice and has no ad, jingle, or upload feature.

## Setup

1. In Supabase, run [`supabase/schema.sql`](supabase/schema.sql) in the SQL
   Editor. It creates the shared station row, private advance lock, repeat
   history, and the atomic claim/advance functions, then enables Realtime
   updates for the station.
2. In Vercel project settings, add these environment variables for Production
   (and Preview if needed):
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
3. Keep the service-role key server-only. Never add it to browser code or expose
   it as a `NEXT_PUBLIC_`/`VITE_` variable.
4. Deploy the repository to Vercel, then open the deployment and press Play.
   The Supabase project must allow anonymous `SELECT` on `station_state`;
   the schema creates that read-only policy.

`SUPABASE_SERVICE_ROLE_KEY` is used only by Vercel API functions to call the
atomic database function. The browser receives only the project URL and public
anon key from `/api/config`.

## Playback behavior and limits

- One synchronized track is shared by all listeners. A listener near the end
  asks the server to choose the next track; a short database claim prevents
  every listener from searching for the next track at once, and the database
  lock makes concurrent advances happen only once. Other listeners receive
  the new state through Supabase Realtime, with periodic state checks if the
  Realtime channel drops.
- The player crossfades for 8 seconds, shuffles eligible search results,
  avoids a recording for 7 days, avoids consecutive artists, and caps an
  artist at two plays per rolling hour. Those limits are shared in Supabase.
- Schedule uses Manila time: Sunday 4–9 AM Filipino traditional music,
  4–7 PM disco searches, love-song searches at other on-air times, and sign-off
  from 1–4 AM.
- Browsers require a listener gesture before audio can start. Active listeners'
  browsers coordinate track changes; this is not a server-side 24/7 audio
  broadcast and will not keep playing when all listener pages are closed.
- Audio files are delivered directly from Wikimedia Commons to each listener.
  Public metadata cannot reliably prove that every file is non-AI or non-rock,
  and Public Domain/CC0 sources may not contain the requested OPM or English
  hits. The app rejects recordings whose metadata matches known AI, cover, or
  rock terms, but cannot independently verify provenance or genre. For
  guaranteed continuous broadcast and broader rights-cleared music, use a
  licensed streaming host and catalog.
