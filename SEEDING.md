# Adding a song to Encore

Adding a song is a **data edit**. You drop a folder in, restart the backend, and
the song appears in search, opens in the lobby, and plays — with its artwork,
timed lyrics and stems. **You never edit code to add a song.**

---

## The contract

One folder per song. The folder name is the song's `slug`, and it is the only
identifier that matters:

```
<catalog dir>/<slug>/
    track.json          REQUIRED — the metadata "row"
    audio.mp3           REQUIRED — the full mix
    vocals.mp3          optional — a real pre-separated vocal stem
    instrumental.mp3    optional — a real pre-separated instrumental stem
    cover.png           optional — album art (.jpg/.jpeg/.png/.webp)
    lyrics.lrc          optional — timed lyrics
    lyrics.txt          optional — plain, untimed lyrics
```

`.m4a`, `.ogg` and `.wav` work anywhere `.mp3` does.

### Where the folder goes

Two directories are scanned, in this order:

| Directory | Purpose | In git? |
|---|---|---|
| `backend/catalog_data/<slug>/` | Songs that **ship with the code** and travel with a deploy. | **Yes** |
| `<DATA_DIR>/catalog/<slug>/` | Songs added on **one machine only**. Locally that is `backend/catalog/`. | No — gitignored |

The first directory to define a slug wins, so you can shadow a shipped song
locally without touching the repo copy.

Put a song in `catalog_data/` only if you are certain you may redistribute it.
Anything else goes in the runtime folder.

---

## `track.json`

```json
{
  "title": "Centre Line",
  "artist": "Encore Demo",
  "album": "Encore Demo Sessions",
  "genre": "Electronic",
  "language": "en",
  "duration_seconds": 26.67,
  "explicit": false,

  "publish": true,
  "license": {
    "name": "CC BY 3.0",
    "url": "http://creativecommons.org/licenses/by/3.0/",
    "source_url": "https://example.org/the-upload-page",
    "attribution": "\"Title\" by Artist, available at <url> — licensed under CC BY 3.0 (<licence url>).",
    "changes": "Transcoded to MP3 and trimmed to 200.7s.",
    "note": "Anything a future reader needs in order to trust the two fields above."
  },

  "stem_note": "Free text shown next to the stem label. Say where the stems came from."
}
```

| Field | Meaning |
|---|---|
| `title`, `artist` | Required in practice. `title` defaults to the slug. |
| `album`, `genre`, `language` | Optional. `genre` must match a name in `GENRE_IDS` (see `backend/catalog.py`) to be filterable — currently Pop, Rock, Electronic, Alternative, Jazz, Classical, Country, Dance, Hip-Hop/Rap, R&B/Soul, Reggae, Latino, Soundtrack. |
| `duration_seconds` | Shown on the card. Get it with `ffprobe -v error -show_entries format=duration -of csv=p=0 audio.mp3`. |
| `explicit` | `true` hides the song under the default "Explicit: Hide" filter. |
| `publish` | **`false` = local only.** See below. |
| `license` | Everything needed to use the song lawfully. `attribution` is rendered on the lobby page. |
| `stem_note` | Shown under the stem label in the UI. |

### `publish: false` — the safety catch

Set `"publish": false` on anything you hold a copy of but must not serve publicly.

A server started with `ENCORE_PUBLIC=1` (which the live droplet is) treats those
songs as if they did not exist — they are absent from search, browse, the song
API **and the media route**, so even a file copied up by accident returns 404.
Locally, with the flag unset, the song behaves normally.

This is a second line of defence, not the first. The first is simply not putting
the song in `catalog_data/`.

---

## Lyrics

Encore reads **LRC**. Two levels, and it always prefers the better one:

**Line timing** — standard LRC. Gives you the scrolling lyric view.

```
[00:12.34]Hold the centre line
[00:15.33]and let the sides go
```

**Word timing** — "enhanced" LRC: add a `<mm:ss.cc>` tag before each word. This
lights up the lyrics word by word as they are sung and earns the WORD SYNC badge.

```
[00:02.66]<00:02.66>Hold <00:03.33>the <00:03.66>cen<00:04.00>tre <00:04.66>line
```

Optional `[ti:]`, `[ar:]`, `[by:]` header tags are ignored safely.

**If you cannot lawfully ship a song's lyrics, ship none.** A song with no lyric
file plays perfectly and the singing view simply shows no lyrics. If you supply
`lyrics.txt` with no `.lrc`, the words are displayed once, statically, labelled
"not timed" — Encore will never invent timings, because a lyric scrolling to a
made-up clock teaches the singer the wrong entry points.

---

## Stems, and being honest about them

The stem label a singer sees is derived from **what is on disk**, never from a
setting you can flip:

- **`vocals.mp3` / `instrumental.mp3` present** → labelled **"Studio stems"**.
  Only put files here if they are genuinely pre-separated audio. Use `stem_note`
  to say where they came from (an artist's own published stems, a separation
  service you ran offline, etc.).
- **Neither present** → the singer can still drop the vocals out, and the browser
  does it live by cancelling the centre channel (L−R). It is labelled
  **"Centre-channel removal"** and states what fraction of the mix was centred.

Centre cancellation needs a **stereo** file with the lead panned centre. On a
mono file the app says so instead of producing silence.

If you have both stems, make sure the instrumental is the **same length and
alignment** as `audio.mp3`, or the karaoke track will drift against the lyrics.

---

## Worked example

```bash
SLUG=my-song
DEST=backend/catalog_data/$SLUG          # or backend/catalog/$SLUG if private
mkdir -p $DEST

cp ~/Music/my-song.mp3 $DEST/audio.mp3
cp ~/Music/my-song-cover.jpg $DEST/cover.jpg

ffprobe -v error -show_entries format=duration -of csv=p=0 $DEST/audio.mp3
# -> 187.44

cat > $DEST/track.json <<'JSON'
{
  "title": "My Song",
  "artist": "Some Artist",
  "genre": "Pop",
  "duration_seconds": 187.44,
  "publish": false,
  "license": { "name": "All rights reserved", "note": "Personal copy — local only." }
}
JSON

systemctl restart encore      # or restart uvicorn locally
curl -s localhost:8000/api/health
```

`/api/health` reports how many songs loaded, how many have studio stems, and how
many have word timing. If your song is missing, the backend log says why — a bad
`track.json` or a missing audio file is named explicitly.

The track id is derived from the slug (a stable hash), so scores and takes stay
attached to the song across restarts, redeploys and machines. **Renaming the
folder changes the id** and orphans its takes.

---

## Regenerating the demo song

`Centre Line` is not a downloaded file — it is synthesised by
`tools/make_demo_song.py`, which also emits its word-timed `.lrc` from the same
note table. Re-run it to reproduce the song exactly:

```bash
python tools/make_demo_song.py
```

It is deliberately mixed with the lead and bass dead centre and the pads panned
hard left/right, so centre-channel removal has something obvious to demonstrate.
