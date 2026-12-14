# 107.1 YS FM

A browser-based radio player that searches Wikimedia Commons and accepts only
recordings marked Public Domain or CC0. It does not use MP3Juice, upload
commercials or jingles, or display track titles.

Open `index.html` from a local web server (for example, `python3 -m http.server`)
and press Play. Internet access is required for Commons search and playback.

The browser player provides an 8-second crossfade, shuffles eligible search
results, avoids tracks for seven days, avoids consecutive artists, and limits
each artist to two plays per rolling hour. It follows the browser's local time:
Sunday 4–9 AM searches for Filipino traditional music, 4–7 PM for disco, and
other on-air periods search for ballads or love songs. It signs off from 1–4 AM.

This is a client-side player, not a 24/7 server stream. Browsers may block
scheduled autoplay until the listener presses Play. Search metadata cannot
reliably prove that every recording is non-AI or non-rock, and the requested
OPM/English hits may not exist in a Public Domain/CC0 catalog; the app rejects
recordings with matching metadata but cannot independently verify provenance or
genre. A production broadcast needs rights-cleared recordings and a licensed
streaming host.
