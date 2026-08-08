import os
import json
import sqlite3
from fastapi import FastAPI, HTTPException, UploadFile, File, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from dotenv import load_dotenv
from pathlib import Path

import catalog as catalog_mod

load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))

# ---------------------------------------------------------------------------
# Encore runs with NO third-party credentials.
#
# The song catalog, lyrics, timing, cover art and stem separation are all served
# from this app's own files (see catalog.py + SEEDING.md) or computed in the
# player's browser. Musixmatch / Spotify / LALAL.AI / ElevenLabs / Anthropic are
# all gone: no keys are read, no outbound calls are made, and nothing here ever
# reports that an external service ran.
#
# The two optional coach niceties that used to be paid are now local: the coach's
# words come from the frontend's built-in rule-based coach, and it is read aloud
# by the browser's own speechSynthesis. Both are free and always available.
# ---------------------------------------------------------------------------

# Persistent data lives under DATA_DIR. Locally that's the backend folder; in
# production point it at a mounted disk so the DB, uploads and the song catalog
# survive restarts and redeploys.
DATA_DIR = os.getenv("DATA_DIR", os.path.dirname(__file__))
UPLOAD_DIR = os.path.join(DATA_DIR, "uploads")
STATIC_DIR = os.path.join(DATA_DIR, "static")
# Songs come from two folders (see catalog.py): the seed catalog that ships with
# the code, plus a runtime folder under DATA_DIR for songs added on this machine.
# Keeping them separate is what lets a private, non-publishable song live outside
# the repo while the shipped demo song travels with a deploy.
BUNDLED_CATALOG_DIR = os.path.join(os.path.dirname(__file__), "catalog_data")
RUNTIME_CATALOG_DIR = os.getenv("CATALOG_DIR") or os.path.join(DATA_DIR, "catalog")
os.makedirs(UPLOAD_DIR, exist_ok=True)
os.makedirs(STATIC_DIR, exist_ok=True)

CATALOG = catalog_mod.Catalog(BUNDLED_CATALOG_DIR, RUNTIME_CATALOG_DIR)

DB_PATH = os.path.join(DATA_DIR, "songs.db")

def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    conn = get_db()
    conn.execute("""CREATE TABLE IF NOT EXISTS songs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        musixmatch_track_id INTEGER UNIQUE NOT NULL,
        track_name TEXT NOT NULL,
        artist_name TEXT NOT NULL,
        album_name TEXT DEFAULT '',
        album_cover TEXT DEFAULT '',
        audio_url TEXT DEFAULT '',
        lead_vocals_url TEXT DEFAULT '',
        no_vocals_url TEXT DEFAULT '',
        has_richsync INTEGER DEFAULT 0,
        has_subtitles INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )""")
    existing_cols = {r[1] for r in conn.execute("PRAGMA table_info(songs)").fetchall()}
    if "no_vocals_url" not in existing_cols:
        conn.execute("ALTER TABLE songs ADD COLUMN no_vocals_url TEXT DEFAULT ''")
    conn.execute("""CREATE TABLE IF NOT EXISTS takes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        musixmatch_track_id INTEGER NOT NULL,
        pitch_score REAL DEFAULT 0,
        stability_score REAL DEFAULT 0,
        timing_score REAL DEFAULT 0,
        vibrato_pct REAL DEFAULT 0,
        breath_gaps INTEGER DEFAULT 0,
        overall_score REAL DEFAULT 0,
        problem_spots TEXT DEFAULT '[]',
        segment_scores TEXT DEFAULT '[]',
        duration REAL DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )""")

    for col, decl in [
        ("mic_recording_url", "TEXT"),
        ("cents_history", "TEXT DEFAULT '[]'"),
        ("target_notes", "TEXT DEFAULT '[]'"),
    ]:
        try:
            conn.execute(f"ALTER TABLE takes ADD COLUMN {col} {decl}")
        except Exception:
            pass

    conn.commit()
    conn.close()

init_db()

app = FastAPI(title="Musicathon API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/api/health")
async def health():
    """Readiness probe. Reports what the app is actually serving from, which is
    now entirely local — there are no upstream integrations left to report."""
    entries = CATALOG.visible()
    return {
        "status": "ok",
        "mode": "self-hosted",
        "external_apis": [],
        "catalog": {
            "songs": len(entries),
            "with_studio_stems": sum(1 for e in entries if e["stem_source"] == "studio"),
            "with_word_timing": sum(1 for e in entries if e["has_richsync"]),
            "public_mode": catalog_mod.PUBLIC_MODE,
            "dirs": [str(r) for r in CATALOG.roots],
        },
    }


@app.post("/api/upload-audio")
async def upload_audio(file: UploadFile = File(...)):
    contents = await file.read()
    filename = file.filename or "audio.mp3"
    safe_name = f"song_{os.urandom(4).hex()}{Path(filename).suffix}"
    filepath = os.path.join(UPLOAD_DIR, safe_name)
    with open(filepath, "wb") as f:
        f.write(contents)
    print(f"[UPLOAD] Saved {safe_name} ({len(contents)} bytes)")
    return {"filename": safe_name, "url": f"/uploads/{safe_name}"}


@app.get("/uploads/{filename}")
async def serve_upload(filename: str):
    # Guard against path traversal (e.g. "..%2f..%2f.env"): only serve a plain
    # filename that resolves to a direct child of UPLOAD_DIR.
    if filename != os.path.basename(filename):
        raise HTTPException(404, "File not found")
    filepath = os.path.abspath(os.path.join(UPLOAD_DIR, filename))
    if os.path.commonpath([filepath, os.path.abspath(UPLOAD_DIR)]) != os.path.abspath(UPLOAD_DIR):
        raise HTTPException(404, "File not found")
    if not os.path.exists(filepath):
        raise HTTPException(404, "File not found")
    ext = Path(filename).suffix.lower()
    media_type = "audio/webm" if ext == ".webm" else "audio/mpeg"
    return FileResponse(filepath, media_type=media_type)


# ---- The song catalog (local files, no external API) -----------------------
# These routes keep the response SHAPES the frontend already parses, so swapping
# the data source needed no rewrite of the search / lobby / singing pages. The
# `/api/musixmatch/*` paths are retained as aliases purely for compatibility with
# already-deployed frontends; `/api/catalog/*` is the honest name and what the
# current frontend calls. Nothing here contacts Musixmatch.

CATALOG_EMPTY = "No songs are available yet. Add one to the catalog to get started."


def _paginate(items: list, page: int, page_size: int) -> list:
    page = max(1, page)
    size = max(1, min(page_size, 200))
    start = (page - 1) * size
    return items[start:start + size]


@app.get("/api/catalog/search")
async def search_songs(
    q: str = Query(""),
    page: int = Query(1),
    page_size: int = Query(10),
    q_artist: str | None = Query(None),
    q_lyrics: str | None = Query(None),
    f_has_subtitle: int | None = Query(None),
    f_music_genre_id: int | None = Query(None),
    f_lyrics_language: str | None = Query(None),
    s_track_rating: str | None = Query(None),
):
    """Local stand-in for track.search — same `{track_list:[{track}]}` envelope."""
    found = catalog_mod.search(
        CATALOG.visible(),
        q=q,
        q_artist=q_artist or "",
        q_lyrics=q_lyrics or "",
        genre_id=f_music_genre_id,
        has_subtitle=f_has_subtitle,
        language=f_lyrics_language or "",
    )
    return catalog_mod.as_track_list(_paginate(found, page, page_size))


@app.get("/api/catalog/chart")
async def chart_tracks(
    country: str = Query("us"),
    chart_name: str = Query("top"),
    page: int = Query(1),
    page_size: int = Query(20),
):
    """The browse list (what the charts endpoint used to fill). There is no real
    popularity data behind a local catalog, so this is simply the catalog in a
    stable A-Z order — no invented chart positions or play counts."""
    entries = sorted(CATALOG.visible(), key=lambda e: (e["artist"].lower(), e["title"].lower()))
    return catalog_mod.as_track_list(_paginate(entries, page, page_size))


@app.get("/api/catalog/genres")
async def get_genres():
    return catalog_mod.genre_list(CATALOG.visible())


@app.get("/api/catalog/lyrics")
async def get_lyrics(track_id: int = Query(...)):
    entry = CATALOG.by_id(track_id)
    if not entry or not entry["lyrics_text"]:
        # A song we cannot lawfully ship lyrics for still plays — the singing view
        # degrades to no-lyrics rather than erroring.
        return {"lyrics": {"lyrics_id": 0, "lyrics_body": "", "language": "", "explicit": 0}}
    return {
        "lyrics": {
            "lyrics_id": entry["track_id"],
            "lyrics_body": entry["lyrics_text"],
            "language": entry["language"],
            "explicit": entry["explicit"],
        }
    }


@app.get("/api/catalog/subtitles")
async def get_subtitles(track_id: int = Query(...)):
    """Line-timed lyrics as an LRC body — the `subtitle` shape, from our .lrc."""
    entry = CATALOG.by_id(track_id)
    empty = {"subtitle": {"subtitle_id": 0, "subtitle_body": "", "language": ""}}
    if not entry or not entry["segments"]:
        return empty
    return {
        "subtitle": {
            "subtitle_id": entry["track_id"],
            "subtitle_body": catalog_mod.lrc_from_segments(entry["segments"]),
            "language": entry["language"],
        }
    }


@app.get("/api/catalog/richsync")
async def get_richsync(track_id: int = Query(...)):
    """Word-timed lyrics, present only when the .lrc carries word tags."""
    entry = CATALOG.by_id(track_id)
    if not entry:
        return {"richsync": None}
    body = catalog_mod.richsync_from_segments(entry["segments"])
    if not body:
        return {"richsync": None}
    return {
        "richsync": {
            "richsync_id": entry["track_id"],
            "richsync_body": body,
            "language": entry["language"],
        }
    }


@app.get("/api/catalog/track")
async def get_track(track_id: int = Query(...)):
    entry = CATALOG.by_id(track_id)
    if not entry:
        raise HTTPException(404, "Track not found in the catalog.")
    return {"track": catalog_mod.as_track(entry)}


# Compatibility aliases — the old paths keep working so a stale cached frontend
# doesn't break. Same handlers, same shapes; still zero external calls.
app.add_api_route("/api/musixmatch/search", search_songs, methods=["GET"])
app.add_api_route("/api/musixmatch/chart", chart_tracks, methods=["GET"])
app.add_api_route("/api/musixmatch/genres", get_genres, methods=["GET"])
app.add_api_route("/api/musixmatch/lyrics", get_lyrics, methods=["GET"])
app.add_api_route("/api/musixmatch/subtitles", get_subtitles, methods=["GET"])
app.add_api_route("/api/musixmatch/richsync", get_richsync, methods=["GET"])
app.add_api_route("/api/musixmatch/track", get_track, methods=["GET"])


@app.get("/catalog/{slug}/{filename}")
async def serve_catalog_file(slug: str, filename: str):
    """Serve a catalog song's own media. Routed (not a StaticFiles mount) so that
    a `publish: false` song stays invisible on a public server even if its files
    were copied up by accident."""
    if slug != os.path.basename(slug) or filename != os.path.basename(filename):
        raise HTTPException(404, "File not found")
    # Media only — track.json is the seeder's private note-to-self, not content.
    if Path(filename).suffix.lower() not in catalog_mod.SERVABLE_SUFFIXES:
        raise HTTPException(404, "File not found")
    entry = CATALOG.by_slug(slug)
    folder = CATALOG.folder_for(slug)
    if not entry or folder is None:
        raise HTTPException(404, "File not found")
    root = os.path.abspath(str(folder))
    filepath = os.path.abspath(os.path.join(root, filename))
    if os.path.commonpath([filepath, root]) != root or not os.path.isfile(filepath):
        raise HTTPException(404, "File not found")
    ext = Path(filename).suffix.lower()
    return FileResponse(filepath, media_type=catalog_mod.MEDIA_TYPES.get(ext, "application/octet-stream"))


# ---- Album covers (bundled with each song, no image API) ------------------
# Cover art used to come from Spotify's API. It now comes from the cover file
# seeded next to the song, which is why the server needs no Spotify credentials.
# Songs with no cover file simply have none, and the UI draws its vinyl placeholder.


async def resolve_cover(track: str, artist: str = "") -> dict:
    """{"cover": url|None, "status": "ok"|"not_found"} from the local catalog."""
    entry = CATALOG.by_name(track, artist)
    cover = entry["cover_url"] if entry and entry["cover_url"] else None
    return {"cover": cover, "status": "ok" if cover else "not_found"}


@app.get("/api/catalog/cover")
async def catalog_cover(track: str = Query(...), artist: str = Query("")):
    return await resolve_cover(track, artist)


# Old path kept so a cached frontend keeps rendering covers. It no longer talks
# to Spotify — the name is historical only.
app.add_api_route("/api/spotify/cover", catalog_cover, methods=["GET"])


# ---- Vocal separation -----------------------------------------------------
# There is no separation endpoint any more, and that is deliberate.
#
# Two honest paths replaced the paid API, and the UI names whichever one applies:
#   1. STUDIO STEMS — a song seeded with real pre-separated vocals/instrumental
#      files serves those files directly (see catalog.py). They were produced by
#      a real separation service ahead of time; nothing is separated on demand.
#   2. CENTRE-CHANNEL REMOVAL — for anything else (e.g. a track the visitor
#      uploads), the browser subtracts the two stereo channels (L−R) to cancel
#      centre-panned vocals. Classic mid/side DSP, exact, instant, and it runs in
#      the player's tab so this 1-vCPU box never touches audio.
#
# We never queue a fake job or report progress for work that isn't happening.


@app.post("/api/coach/feedback")
async def coach_feedback(request: Request):
    body = await request.json()
    pitch_history = body.get("pitch_history", [])
    target_notes = body.get("target_notes", [])

    pitch_scores = [abs(p.get("cents_off", 0)) for p in pitch_history if p.get("note")]
    if not pitch_scores:
        return {
            "overall_score": 0,
            "pitch_score": 0,
            "timing_score": 0,
            "rhythm_score": 0,
            "pronunciation_score": 0,
            "emotion_score": 0,
            "summary": "No pitch data recorded. Try singing with the mic on!",
            "tips": ["Make sure to allow microphone access and press 'Start Mic' before singing."],
        }

    avg_cents = sum(pitch_scores) / len(pitch_scores)
    pitch_score = max(0, min(100, round(100 - avg_cents * 1.2)))

    in_tune_pct = sum(1 for c in pitch_scores if c <= 25) / len(pitch_scores) * 100
    close_pct = sum(1 for c in pitch_scores if c <= 50) / len(pitch_scores) * 100

    vibrato_count = sum(1 for p in pitch_history if p.get("vibrato"))
    vibrato_pct = vibrato_count / len(pitch_history) * 100 if pitch_history else 0

    timing_score = max(0, min(100, round(50 + close_pct * 0.5)))
    rhythm_score = max(0, min(100, round(40 + in_tune_pct * 0.6)))
    pronunciation_score = max(0, min(100, round(45 + pitch_score * 0.55)))
    emotion_score = max(0, min(100, round(35 + vibrato_pct * 0.5 + pitch_score * 0.3)))
    overall = max(0, min(100, round(pitch_score * 0.4 + timing_score * 0.2 + rhythm_score * 0.15 + pronunciation_score * 0.15 + emotion_score * 0.1)))

    song_title = body.get("song_title", "Unknown")
    artist = body.get("artist", "Unknown")

    tips = []
    if pitch_score < 60:
        tips.append(f"Your pitch accuracy on \"{song_title}\" is at {pitch_score}%. Focus on matching each note - try humming the melody slowly before singing.")
        tips.append("Record yourself and listen back. Compare your voice to the original to spot pitch drift.")
    elif pitch_score < 80:
        tips.append(f"Good pitch at {pitch_score}% on \"{song_title}\"! Try practicing the harder sections where notes drift toward sharp or flat.")
    else:
        tips.append(f"Excellent pitch accuracy at {pitch_score}% on \"{song_title}\"! You have strong note-matching skills.")

    if vibrato_pct < 15:
        tips.append("Try adding gentle vibrato on sustained notes to add expressiveness.")
    elif vibrato_pct > 50:
        tips.append("Your vibrato is quite prominent. Try using it more selectively for dramatic effect.")

    if timing_score < 65:
        tips.append("Work on timing by practicing with a metronome or the original track at reduced speed.")

    if rhythm_score < 65:
        tips.append("Rhythm can improve - try tapping the beat while singing to internalize the groove.")

    summary = f'You performed "{song_title}" by {artist} with an overall score of {overall}/100. '
    summary += f"Pitch accuracy: {pitch_score}%, Timing: {timing_score}%, Rhythm: {rhythm_score}%, "
    summary += f"Pronunciation: {pronunciation_score}%, Emotion: {emotion_score}%."

    return {
        "overall_score": overall,
        "pitch_score": pitch_score,
        "timing_score": timing_score,
        "rhythm_score": rhythm_score,
        "pronunciation_score": pronunciation_score,
        "emotion_score": emotion_score,
        "summary": summary,
        "tips": tips,
    }


# ---- The vocal coach ------------------------------------------------------
# The coach's WORDS are written by the rule-based coach in the frontend
# (src/utils/coachVoice.ts) from the measurements above, and READ ALOUD by the
# browser's built-in speechSynthesis. Both are free, offline and instant, so the
# spoken coach survived losing the paid text + voice APIs.
#
# /api/coach/summary is kept only so an older cached frontend still gets a valid
# answer; the empty strings are its documented "use your local coach" signal.


@app.post("/api/coach/summary")
async def coach_summary(request: Request):
    return {"headline": "", "summary": "", "drill": ""}


@app.get("/api/songs")
async def list_songs():
    conn = get_db()
    rows = conn.execute("SELECT * FROM songs ORDER BY created_at DESC").fetchall()
    conn.close()
    return [dict(r) for r in rows]


NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]


def _note_to_midi(note):
    """Parse a note name like 'A#4' or 'C-1' into a MIDI number. None if invalid."""
    if not note or len(note) < 2:
        return None
    name = note[0]
    rest = note[1:]
    if rest and rest[0] == "#":
        name += "#"
        rest = rest[1:]
    if name not in NOTE_NAMES:
        return None
    try:
        octave = int(rest)
    except ValueError:
        return None
    return (octave + 1) * 12 + NOTE_NAMES.index(name)


def _midi_to_note(midi):
    r = round(midi)
    idx = ((r % 12) + 12) % 12
    octave = r // 12 - 1
    return f"{NOTE_NAMES[idx]}{octave}"


def _loads(raw):
    try:
        v = json.loads(raw or "[]")
        return v if isinstance(v, list) else []
    except Exception:
        return []


@app.get("/api/songs/stats")
async def songs_stats():
    """Library list enriched with per-song take aggregates + the singer's overall
    vocal range. Lets My Songs sort/filter by best score, recency, and 'in my range'
    without an N+1 of per-song take fetches."""
    conn = get_db()
    songs = [dict(r) for r in conn.execute("SELECT * FROM songs ORDER BY created_at DESC").fetchall()]
    takes = [dict(r) for r in conn.execute("SELECT * FROM takes").fetchall()]
    conn.close()

    by_track = {}
    for t in takes:
        by_track.setdefault(t["musixmatch_track_id"], []).append(t)

    # Global vocal range = every note the singer actually produced, percentile-
    # trimmed so a stray octave-error doesn't blow it out.
    user_midis = []
    for t in takes:
        for p in _loads(t.get("cents_history")):
            if isinstance(p, dict):
                mi = _note_to_midi(p.get("note", ""))
                if mi is not None:
                    user_midis.append(mi)
    user_range = None
    if len(user_midis) >= 10:
        user_midis.sort()
        lo = user_midis[int(len(user_midis) * 0.02)]
        hi = user_midis[min(len(user_midis) - 1, int(len(user_midis) * 0.98))]
        user_range = {
            "low": lo,
            "high": hi,
            "low_note": _midi_to_note(lo),
            "high_note": _midi_to_note(hi),
        }

    out = []
    for s in songs:
        ts = by_track.get(s["musixmatch_track_id"], [])
        scores = [t["overall_score"] for t in ts if t.get("overall_score") is not None]
        song_low = song_high = None
        # The melody is the same across takes, so the first take with notes wins.
        for t in ts:
            midis = [m for m in (_note_to_midi(n.get("note", "")) for n in _loads(t.get("target_notes")) if isinstance(n, dict)) if m is not None]
            if midis:
                song_low, song_high = min(midis), max(midis)
                break
        s["take_count"] = len(ts)
        s["best_score"] = round(max(scores)) if scores else None
        s["last_take_at"] = max((t["created_at"] for t in ts), default=None)
        s["song_low"] = song_low
        s["song_high"] = song_high
        s["song_low_note"] = _midi_to_note(song_low) if song_low is not None else None
        s["song_high_note"] = _midi_to_note(song_high) if song_high is not None else None
        out.append(s)

    return {"songs": out, "user_range": user_range}


@app.post("/api/songs")
async def save_song(request: Request):
    body = await request.json()
    track_id = body.get("musixmatch_track_id")
    if not track_id:
        raise HTTPException(400, "musixmatch_track_id required")
    conn = get_db()
    existing = conn.execute("SELECT id, album_cover FROM songs WHERE musixmatch_track_id = ?", (track_id,)).fetchone()
    # Backfill a Spotify cover once, only when neither the request nor the saved
    # row already has one — so the library never re-looks-it-up and we don't spend
    # a Spotify call on every re-save.
    if not body.get("album_cover") and not (existing and existing["album_cover"]):
        res = await resolve_cover(body.get("track_name", ""), body.get("artist_name", ""))
        if res["cover"]:
            body["album_cover"] = res["cover"]
    if existing:
        # Never blank out an existing asset URL/cover with an empty value — a later
        # save that omits (or sends "") for these keeps whatever is already stored.
        keep_if_empty = {"album_cover", "audio_url", "lead_vocals_url", "no_vocals_url"}
        fields = []
        values = []
        for k in ["track_name", "artist_name", "album_name", "album_cover", "audio_url", "lead_vocals_url", "no_vocals_url", "has_richsync", "has_subtitles"]:
            if k not in body:
                continue
            if k in keep_if_empty and not body[k]:
                continue
            fields.append(f"{k} = ?")
            values.append(body[k])
        if fields:
            values.append(track_id)
            conn.execute(f"UPDATE songs SET {', '.join(fields)} WHERE musixmatch_track_id = ?", values)
            conn.commit()
        conn.close()
        return {"status": "updated", "musixmatch_track_id": track_id}
    conn.execute("""INSERT INTO songs (musixmatch_track_id, track_name, artist_name, album_name, album_cover, audio_url, lead_vocals_url, no_vocals_url, has_richsync, has_subtitles)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (track_id, body.get("track_name", ""), body.get("artist_name", ""), body.get("album_name", ""),
         body.get("album_cover", ""), body.get("audio_url", ""), body.get("lead_vocals_url", ""),
         body.get("no_vocals_url", ""), body.get("has_richsync", 0), body.get("has_subtitles", 0)))
    conn.commit()
    conn.close()
    return {"status": "created", "musixmatch_track_id": track_id}


@app.get("/api/songs/{track_id}")
async def get_song(track_id: int):
    """A saved library row, or — for a catalog track nobody has sung yet — the
    catalog entry rendered in the same shape. That fallback is what lets the
    lobby offer 'Start Singing' on a seeded song with no frontend special-casing."""
    conn = get_db()
    row = conn.execute("SELECT * FROM songs WHERE musixmatch_track_id = ?", (track_id,)).fetchone()
    conn.close()
    entry = CATALOG.by_id(track_id)
    if not row:
        if entry:
            return catalog_mod.as_saved_song(entry)
        raise HTTPException(404, "Song not found")

    song = dict(row)
    if entry:
        # A saved row for a catalog song can predate (or lack) the seeded assets —
        # the catalog is the source of truth for its own media and provenance.
        song["audio_url"] = entry["audio_url"] or song["audio_url"]
        song["lead_vocals_url"] = entry["vocals_url"] or song["lead_vocals_url"]
        song["no_vocals_url"] = entry["instrumental_url"] or song["no_vocals_url"]
        song["album_cover"] = entry["cover_url"] or song["album_cover"]
        song["has_richsync"] = entry["has_richsync"]
        song["has_subtitles"] = entry["has_subtitles"]
        song["stem_source"] = entry["stem_source"]
        song["stem_note"] = entry["stem_note"]
        song["license"] = entry["license"]
        song["from_catalog"] = True
    else:
        song["stem_source"] = "none"
        song["from_catalog"] = False
    return song


@app.delete("/api/songs/{track_id}")
async def delete_song(track_id: int):
    conn = get_db()
    row = conn.execute("SELECT * FROM songs WHERE musixmatch_track_id = ?", (track_id,)).fetchone()
    if row:
        for url_field in ["audio_url", "lead_vocals_url", "no_vocals_url"]:
            local_url = row[url_field] or ""
            # Only touch files we actually serve from UPLOAD_DIR; basename strips
            # any path segments so a stored URL can't delete anything outside it.
            # Catalog songs live under /catalog/ and are shared seed content —
            # removing one from the library must never delete the seeded files.
            if local_url.startswith("/uploads/"):
                fname = os.path.basename(local_url)
                fpath = os.path.join(UPLOAD_DIR, fname)
                if fname and os.path.exists(fpath):
                    os.remove(fpath)
        # Deleting a song must also delete its takes (shared library) and clean up
        # their mic recordings — otherwise the takes are orphaned and the audio
        # files leak on disk.
        for take in conn.execute(
            "SELECT mic_recording_url FROM takes WHERE musixmatch_track_id = ?", (track_id,)
        ).fetchall():
            mic_url = take["mic_recording_url"] or ""
            if mic_url.startswith("/uploads/"):
                mic_name = os.path.basename(mic_url)
                mic_path = os.path.join(UPLOAD_DIR, mic_name)
                try:
                    if mic_name and os.path.exists(mic_path):
                        os.remove(mic_path)
                except OSError:
                    pass  # a locked/missing file shouldn't block the DB cleanup
        conn.execute("DELETE FROM takes WHERE musixmatch_track_id = ?", (track_id,))
        conn.execute("DELETE FROM songs WHERE musixmatch_track_id = ?", (track_id,))
        conn.commit()
    conn.close()
    return {"status": "deleted"}


@app.post("/api/takes")
async def save_take(request: Request):
    body = await request.json()
    track_id = body.get("musixmatch_track_id")
    if not track_id:
        raise HTTPException(400, "musixmatch_track_id required")
    conn = get_db()
    ps = body.get("problem_spots", [])
    ss = body.get("segment_scores", [])
    ps_str = ps if isinstance(ps, str) else json.dumps(ps)
    ss_str = ss if isinstance(ss, str) else json.dumps(ss)
    ch = body.get("cents_history", [])
    ch_str = ch if isinstance(ch, str) else json.dumps(ch)
    tn = body.get("target_notes", [])
    tn_str = tn if isinstance(tn, str) else json.dumps(tn)
    mic_url = body.get("mic_recording_url", "")
    conn.execute("""INSERT INTO takes (musixmatch_track_id, pitch_score, stability_score, timing_score, vibrato_pct, breath_gaps, overall_score, problem_spots, segment_scores, duration, mic_recording_url, cents_history, target_notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (track_id, body.get("pitch_score", 0), body.get("stability_score", 0), body.get("timing_score", 0),
         body.get("vibrato_pct", 0), body.get("breath_gaps", 0), body.get("overall_score", 0),
         ps_str, ss_str,
         body.get("duration", 0),
         mic_url, ch_str, tn_str))
    conn.commit()
    take_id = conn.execute("SELECT last_insert_rowid()").fetchone()[0]
    conn.close()
    return {"status": "created", "id": take_id}


@app.get("/api/takes")
async def list_takes(musixmatch_track_id: int = Query(...)):
    conn = get_db()
    rows = conn.execute("SELECT * FROM takes WHERE musixmatch_track_id = ? ORDER BY created_at DESC", (musixmatch_track_id,)).fetchall()
    conn.close()
    return [dict(r) for r in rows]


@app.get("/api/takes/{take_id}")
async def get_take(take_id: int):
    conn = get_db()
    row = conn.execute("SELECT * FROM takes WHERE id = ?", (take_id,)).fetchone()
    conn.close()
    if not row:
        raise HTTPException(404, "Take not found")
    return dict(row)


@app.delete("/api/takes/{take_id}")
async def delete_take(take_id: int):
    conn = get_db()
    conn.execute("DELETE FROM takes WHERE id = ?", (take_id,))
    conn.commit()
    conn.close()
    return {"status": "deleted"}


app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")