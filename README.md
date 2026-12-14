# 107.1 YS FM

Vercel-hosted radio player with one shared station state for all listeners.
It searches Internet Archive's open-audio collection and only accepts files
whose metadata explicitly identifies a Public Domain or CC0 license. Track
titles are not shown. There are no ads, jingles, or upload controls.

## Setup

1. In the connected Neon database, run [`db/schema.sql`](db/schema.sql).
2. Confirm Vercel has `DATABASE_URL` set to the Neon connection string
   (`NEON_DATABASE_URL` and `POSTGRES_URL` are also accepted).
   `.env.example` shows the expected variable.
3. Deploy the repository to Vercel and press Play on the deployed site.

The Neon database is accessed only by Vercel API functions. The database URL
must remain server-side; never expose it in browser code or a `NEXT_PUBLIC_` or
`VITE_` variable.

## Playback behavior and limits

- All listeners share the same current track and playback start time. The
  player checks Neon every five seconds for station changes and seeks new
  listeners to the current position. Neon does not provide a built-in
  Realtime subscription, so this is polling rather than push-based realtime.
- A short database claim prevents concurrent listeners from doing duplicate
  music searches or advancing the station more than once.
- The player crossfades for 8 seconds, shuffles eligible results, avoids a
  recording for 7 days, avoids consecutive artists, and caps an artist at two
  plays per rolling hour. These rules are shared in Neon.
- Schedule uses Manila time: Sunday 4–9 AM Filipino/traditional searches,
  4–8 PM disco searches, love-song searches at other on-air times, and sign-off
  from 1–4 AM.
- Browsers require a listener gesture before audio can start. Active listener
  pages coordinate playback; this is not a server-side 24/7 broadcast and
  will not keep playing when all listener pages are closed.
- Audio files are delivered directly from Internet Archive to each listener.
  Public metadata cannot reliably prove that every file is non-AI or non-rock,
  and open audio may not contain the requested OPM or English hits. The app
  rejects recordings whose metadata matches known AI, cover, or rock terms,
  but cannot independently verify provenance or genre. For guaranteed
  continuous broadcasting and broader rights-cleared music, use a licensed
  streaming host and catalog.
