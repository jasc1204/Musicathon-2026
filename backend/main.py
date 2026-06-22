import os
import json
import time
import base64
import hashlib
import asyncio
import sqlite3
import httpx
from fastapi import FastAPI, HTTPException, UploadFile, File, Form, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from dotenv import load_dotenv
from pathlib import Path

load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))

MUSIXMATCH_KEY = os.getenv("MUSIXMATCH_API_KEY", "")
LALAL_KEY = os.getenv("LALAL_API_KEY", "")
ELEVENLABS_KEY = os.getenv("ELEVENLABS_API_KEY", "")
ELEVENLABS_VOICE_ID = os.getenv("ELEVENLABS_VOICE_ID", "9BWtsMINqrJLrRacOk9x")  # default: Aria
ANTHROPIC_KEY = os.getenv("ANTHROPIC_API_KEY", "")
SPOTIFY_CLIENT_ID = os.getenv("SPOTIFY_CLIENT_ID", "")
SPOTIFY_CLIENT_SECRET = os.getenv("SPOTIFY_CLIENT_SECRET", "")

MUSIXMATCH_BASE = "https://api.musixmatch.com/ws/1.1"
LALAL_BASE = "https://www.lalal.ai/api/v1"
ELEVENLABS_BASE = "https://api.elevenlabs.io/v1"

# Persistent data lives under DATA_DIR. Locally that's the backend folder; in
# production point it at a mounted disk (e.g. DATA_DIR=/var/data on Render) so the
# DB, uploads, and generated voice clips survive restarts and redeploys.
DATA_DIR = os.getenv("DATA_DIR", os.path.dirname(__file__))
UPLOAD_DIR = os.path.join(DATA_DIR, "uploads")
STATIC_DIR = os.path.join(DATA_DIR, "static")
os.makedirs(UPLOAD_DIR, exist_ok=True)
os.makedirs(STATIC_DIR, exist_ok=True)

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

client = httpx.AsyncClient(timeout=60.0)


@app.get("/api/health")
async def health():
    """Readiness probe + which upstream integrations are configured. Lets the
    deploy platform health-check the app and lets us confirm env vars are wired
    up in production — without ever exposing the key values themselves."""
    return {
        "status": "ok",
        "integrations": {
            "musixmatch": bool(MUSIXMATCH_KEY),
            "lalal": bool(LALAL_KEY),
            "elevenlabs": bool(ELEVENLABS_KEY),
            "anthropic": bool(ANTHROPIC_KEY),
            "spotify": bool(SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET),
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


# ---- Musixmatch helpers ---------------------------------------------------
# Every Musixmatch call funnels through here, so a missing / disabled / rate-
# limited key (or a network blip) degrades to a clean, friendly error instead
# of a 500 + traceback. The owner keeps the key live during the event but may
# toggle it; the rest of the app (saved songs, scoring, replay) must keep working.
MXM_UNAVAILABLE = "The song catalog is temporarily unavailable. Please try again in a moment."


async def mxm_fetch(path: str, params: dict) -> dict:
    if not MUSIXMATCH_KEY:
        raise HTTPException(503, MXM_UNAVAILABLE)
    try:
        resp = await client.get(f"{MUSIXMATCH_BASE}/{path}", params={"apikey": MUSIXMATCH_KEY, **params})
        return resp.json()
    except Exception as e:
        print(f"[MXM] {path} request failed: {e}")
        raise HTTPException(503, MXM_UNAVAILABLE)


async def mxm_body(path: str, params: dict, *, allow_missing: bool = False) -> dict:
    """Return Musixmatch's message.body, or a friendly error. allow_missing turns
    a 404 ('no data for this track') into {} so callers can fall back cleanly."""
    data = await mxm_fetch(path, params)
    status = data.get("message", {}).get("header", {}).get("status_code")
    if status != 200:
        if allow_missing and status == 404:
            return {}
        print(f"[MXM] {path} returned status {status}")
        raise HTTPException(502, MXM_UNAVAILABLE)
    return data.get("message", {}).get("body", {}) or {}


@app.get("/api/musixmatch/search")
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
    params: dict = {
        "page": page,
        "page_size": page_size,
        "f_has_lyrics": 1,
    }
    if q.strip():
        params["q_track_artist"] = q.strip()
    if q_artist:
        params["q_artist"] = q_artist
    if q_lyrics:
        params["q_lyrics"] = q_lyrics
    if f_has_subtitle is not None:
        params["f_has_subtitle"] = f_has_subtitle
    if f_music_genre_id is not None:
        params["f_music_genre_id"] = f_music_genre_id
    if f_lyrics_language:
        params["f_lyrics_language"] = f_lyrics_language
    # Default to rating-sorted browsing when no keyword is supplied.
    params["s_track_rating"] = s_track_rating or "desc"

    return await mxm_body("track.search", params)


@app.get("/api/musixmatch/genres")
async def get_genres():
    return await mxm_body("music.genres.get", {})


@app.get("/api/musixmatch/lyrics")
async def get_lyrics(track_id: int = Query(...)):
    return await mxm_body("track.lyrics.get", {"track_id": track_id})


@app.get("/api/musixmatch/subtitles")
async def get_subtitles(track_id: int = Query(...)):
    body = await mxm_body("track.richsync.get", {"track_id": track_id}, allow_missing=True)
    raw = body.get("richsync", {}) if isinstance(body, dict) else {}
    empty = {"subtitle": {"subtitle_id": 0, "subtitle_body": "", "language": ""}}
    if not (raw and raw.get("richsync_body")):
        return empty
    try:
        richsync = json.loads(raw["richsync_body"])
        lines = []
        for item in richsync:
            ts = item["ts"]
            total_ms = int(ts * 1000)
            m = total_ms // 60000
            s = (total_ms % 60000) // 1000
            cs = (total_ms % 1000) // 10
            text = " ".join(w.get("x", "") for w in item.get("l", []))
            lines.append(f"[{m:02d}:{s:02d}.{cs:02d}]{text}")
        lrc_body = "\n".join(lines)
    except Exception as e:
        print(f"[MXM] richsync parse failed for {track_id}: {e}")
        return empty
    return {"subtitle": {"subtitle_id": raw.get("richsync_id", 0), "subtitle_body": lrc_body, "language": raw.get("language", "en")}}


@app.get("/api/musixmatch/track")
async def get_track(track_id: int = Query(...)):
    return await mxm_body("track.get", {"track_id": track_id})


@app.get("/api/musixmatch/richsync")
async def get_richsync(track_id: int = Query(...)):
    body = await mxm_body("track.richsync.get", {"track_id": track_id}, allow_missing=True)
    if isinstance(body, dict) and body:
        return body
    return {"richsync": None}


# ---- Spotify album covers (Musixmatch often has none) --------------------
# Client-credentials flow: no user login, read-only public catalog. Free.
_spotify_token = {"value": "", "exp": 0.0}


async def get_spotify_token() -> str:
    if _spotify_token["value"] and _spotify_token["exp"] > time.time() + 30:
        return _spotify_token["value"]
    if not SPOTIFY_CLIENT_ID or not SPOTIFY_CLIENT_SECRET:
        return ""
    auth = base64.b64encode(f"{SPOTIFY_CLIENT_ID}:{SPOTIFY_CLIENT_SECRET}".encode()).decode()
    try:
        resp = await client.post(
            "https://accounts.spotify.com/api/token",
            headers={"Authorization": f"Basic {auth}", "Content-Type": "application/x-www-form-urlencoded"},
            data={"grant_type": "client_credentials"},
        )
        if resp.status_code != 200:
            return ""
        d = resp.json()
    except Exception:
        return ""
    _spotify_token["value"] = d.get("access_token", "")
    _spotify_token["exp"] = time.time() + d.get("expires_in", 3600)
    return _spotify_token["value"]


# Resolved covers, keyed by track|artist, so each song hits Spotify at most
# once for the whole backend lifetime (shared across users + reloads).
_cover_cache: dict[str, str | None] = {}


async def resolve_cover(track: str, artist: str = "") -> dict:
    """Returns {"cover": url|None, "status": "ok"|"not_found"|"error"}.
    'error' (no token / network / rate-limit) is deliberately NOT cached, so the
    client can keep retrying a transient 429 instead of pinning a permanent blank
    for the whole session. 'not_found' (clean search, no art) IS cached."""
    key = f"{track.strip().lower()}|{artist.strip().lower()}"
    if key in _cover_cache:
        c = _cover_cache[key]
        return {"cover": c, "status": "ok" if c else "not_found"}

    token = await get_spotify_token()
    if not token:
        return {"cover": None, "status": "error"}  # retryable once creds/limit ok

    t, a = track.strip(), artist.strip()
    # Strict field-filtered search first (accurate); then a lenient free-text
    # query (Spotify fuzzy-matches naming differences like "feat."/remaster).
    queries = [f"track:{t} artist:{a}" if a else f"track:{t}", f"{t} {a}".strip()]

    cover = None
    errored = False
    for q in queries:
        try:
            resp = await client.get(
                "https://api.spotify.com/v1/search",
                headers={"Authorization": f"Bearer {token}"},
                params={"q": q, "type": "track", "limit": 1},
            )
        except Exception:
            errored = True
            continue
        if resp.status_code != 200:  # transient (e.g. 429)
            errored = True
            continue
        items = resp.json().get("tracks", {}).get("items", [])
        if items:
            images = items[0].get("album", {}).get("images", [])
            cover = images[0]["url"] if images else None
            break

    # Cache a definitive answer (found, or searched cleanly with no match).
    # If every attempt errored, don't cache so it retries later.
    if cover is not None or not errored:
        _cover_cache[key] = cover
        return {"cover": cover, "status": "ok" if cover else "not_found"}
    return {"cover": None, "status": "error"}


def _persist_cover(track: str, artist: str, cover: str) -> None:
    """Write a freshly-resolved cover back to any library row still missing one,
    so the library serves it from the DB next time instead of re-hitting Spotify
    (the repeated lookups on normal browsing are what trip the rate limit)."""
    conn = get_db()
    try:
        conn.execute(
            "UPDATE songs SET album_cover = ? "
            "WHERE (album_cover IS NULL OR album_cover = '') "
            "AND lower(track_name) = lower(?) AND lower(artist_name) = lower(?)",
            (cover, track.strip(), artist.strip()),
        )
        conn.commit()
    finally:
        conn.close()


@app.get("/api/spotify/cover")
async def spotify_cover(track: str = Query(...), artist: str = Query("")):
    res = await resolve_cover(track, artist)
    if res["cover"]:
        _persist_cover(track, artist, res["cover"])
    return res


@app.get("/api/musixmatch/chart")
async def chart_tracks(
    country: str = Query("us"),
    chart_name: str = Query("top"),
    page: int = Query(1),
    page_size: int = Query(20),
):
    return await mxm_body("chart.tracks.get", {
        "country": country,
        "chart_name": chart_name,
        "page": page,
        "page_size": page_size,
        "f_has_lyrics": 1,
    })


# ---- LALAL.AI helpers -----------------------------------------------------
# Same idea as the Musixmatch helpers: a missing/disabled key or a network blip
# returns a clean, friendly error. The frontend pipeline turns that into a
# graceful fallback (sing against the original mix instead of isolated vocals).
LALAL_UNAVAILABLE = "Vocal separation is temporarily unavailable. Please try again."


def require_lalal():
    if not LALAL_KEY:
        raise HTTPException(503, "Vocal separation is unavailable right now.")


@app.post("/api/lalal/upload")
async def lalal_upload(request: Request):
    require_lalal()
    content = await request.body()
    raw_filename = request.headers.get("x-filename", "audio.mp3")
    try:
        decoded = base64.b64decode(raw_filename).decode("utf-8")
        safe_filename = "".join(c if c.isascii() and c.isprintable() and c != '"' else "_" for c in decoded)
    except Exception:
        safe_filename = "audio.mp3"
    if not safe_filename.endswith(".mp3"):
        safe_filename += ".mp3"
    headers = {"X-License-Key": LALAL_KEY, "Content-Disposition": f"attachment; filename={safe_filename}"}
    print(f"[LALAL] Upload: filename={safe_filename}, size={len(content)} bytes")
    try:
        resp = await client.post(f"{LALAL_BASE}/upload/", content=content, headers=headers)
    except Exception as e:
        print(f"[LALAL] Upload request failed: {e}")
        raise HTTPException(503, LALAL_UNAVAILABLE)
    print(f"[LALAL] Upload response: {resp.status_code} {resp.text[:500]}")
    if resp.status_code != 200:
        raise HTTPException(502, LALAL_UNAVAILABLE)
    return resp.json()


@app.post("/api/lalal/separate")
async def lalal_separate(request: Request):
    require_lalal()
    body = await request.json()
    source_id = body.get("source_id")
    stem = body.get("stem", "vocals")
    multivocal = body.get("multivocal", "lead_back")

    headers = {"X-License-Key": LALAL_KEY, "Content-Type": "application/json"}
    presets = {
        "stem": stem,
        "splitter": "auto",
        "dereverb_enabled": True,
    }
    if stem == "vocals" and multivocal:
        presets["multivocal"] = multivocal

    payload = {"source_id": source_id, "presets": presets}
    print(f"[LALAL] Split request: source_id={source_id}, presets={presets}")
    try:
        resp = await client.post(f"{LALAL_BASE}/split/stem_separator/", json=payload, headers=headers)
    except Exception as e:
        print(f"[LALAL] Split request failed: {e}")
        raise HTTPException(503, LALAL_UNAVAILABLE)
    print(f"[LALAL] Split response: {resp.status_code} {resp.text[:500]}")
    if resp.status_code != 200:
        raise HTTPException(502, LALAL_UNAVAILABLE)
    return resp.json()


LALAL_DOWNLOAD_CACHE: dict[str, str] = {}


@app.post("/api/lalal/check")
async def lalal_check(request: Request):
    require_lalal()
    body = await request.json()
    task_ids = body.get("task_ids", [])
    headers = {"X-License-Key": LALAL_KEY, "Content-Type": "application/json"}
    try:
        resp = await client.post(f"{LALAL_BASE}/check/", json={"task_ids": task_ids}, headers=headers)
    except Exception as e:
        print(f"[LALAL] Check request failed: {e}")
        raise HTTPException(503, LALAL_UNAVAILABLE)
    if resp.status_code != 200:
        raise HTTPException(502, LALAL_UNAVAILABLE)
    data = resp.json()

    result_map = data.get("result", {})
    for task_id, task_data in result_map.items():
        status = task_data.get("status", "unknown")
        progress = task_data.get("progress", 0)
        print(f"[LALAL] Task {task_id[:8]}... status={status} progress={progress}")
        if status == "success" and task_data.get("result", {}).get("tracks"):
            for track in task_data["result"]["tracks"]:
                remote_url = track.get("url")
                if not remote_url:
                    continue
                if remote_url in LALAL_DOWNLOAD_CACHE:
                    track["local_url"] = LALAL_DOWNLOAD_CACHE[remote_url]
                    print(f"[LALAL] Cache hit for {track.get('label')}")
                    continue
                try:
                    track_resp = await client.get(remote_url)
                    if track_resp.status_code == 200:
                        track_label = track.get("label", "audio")
                        suffix = ".mp3"
                        safe_label = track_label.replace("@", "_")
                        local_name = f"{safe_label}_{os.urandom(4).hex()}{suffix}"
                        local_path = os.path.join(UPLOAD_DIR, local_name)
                        with open(local_path, "wb") as f:
                            f.write(track_resp.content)
                        local_url = f"/uploads/{local_name}"
                        track["local_url"] = local_url
                        LALAL_DOWNLOAD_CACHE[remote_url] = local_url
                        print(f"[LALAL] Downloaded {track_label} -> {local_url} ({len(track_resp.content)} bytes)")
                    else:
                        print(f"[LALAL] Failed to download {track.get('label')}: HTTP {track_resp.status_code}")
                except Exception as e:
                    print(f"[LALAL] Error downloading {track.get('label')}: {e}")

    return result_map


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


# Per-key locks so concurrent requests for the same (voice, text) or take only do
# the expensive work once — the loser waits, then finds the cached result.
_inflight_locks: dict[str, asyncio.Lock] = {}


def _lock_for(key: str) -> asyncio.Lock:
    lock = _inflight_locks.get(key)
    if lock is None:
        lock = asyncio.Lock()
        _inflight_locks[key] = lock
    return lock


async def _synthesize_tts(text: str, voice_id: str) -> str:
    """Return a /static URL for `text` spoken by ElevenLabs, cached by (voice, text)
    so identical notes never re-spend credits. Returns "" on any failure so callers
    degrade silently to the written notes."""
    if not ELEVENLABS_KEY or not text.strip():
        return ""

    cache_key = hashlib.sha256(f"{voice_id}|{text}".encode("utf-8")).hexdigest()[:24]
    cache_name = f"tts_{cache_key}.mp3"
    cache_path = os.path.join(STATIC_DIR, cache_name)
    if os.path.exists(cache_path):
        return f"/static/{cache_name}"

    async with _lock_for(f"tts:{cache_key}"):
        # Re-check inside the lock: a concurrent request may have just cached it.
        if os.path.exists(cache_path):
            return f"/static/{cache_name}"

        url = f"{ELEVENLABS_BASE}/text-to-speech/{voice_id}"
        headers = {
            "xi-api-key": ELEVENLABS_KEY,
            "Content-Type": "application/json",
            "Accept": "audio/mpeg",
        }
        payload = {
            "text": text,
            "model_id": "eleven_multilingual_v2",
            "voice_settings": {"stability": 0.5, "similarity_boost": 0.5},
        }

        try:
            resp = await client.post(url, headers=headers, json=payload)
        except Exception as e:
            print(f"[ElevenLabs] TTS request failed: {e}")
            return ""
        if resp.status_code != 200:
            print(f"[ElevenLabs] TTS failed ({resp.status_code}): {resp.text[:300]}")
            return ""
        # A 200 with an empty/truncated body (seen on quota edges) must NOT be
        # cached, or we'd serve a broken clip forever.
        if not resp.content or len(resp.content) < 256:
            print(f"[ElevenLabs] TTS returned {len(resp.content or b'')} bytes; not caching")
            return ""

        # Atomic write: a reader never sees a half-written file.
        tmp_path = f"{cache_path}.{os.urandom(4).hex()}.tmp"
        try:
            with open(tmp_path, "wb") as f:
                f.write(resp.content)
            os.replace(tmp_path, cache_path)
        except Exception as e:
            print(f"[ElevenLabs] TTS cache write failed: {e}")
            try:
                if os.path.exists(tmp_path):
                    os.remove(tmp_path)
            except Exception:
                pass
            return ""
        return f"/static/{cache_name}"


@app.post("/api/coach/voice")
async def coach_voice(request: Request):
    body = await request.json()
    voice_id = body.get("voice_id") or ELEVENLABS_VOICE_ID
    return {"audio_url": await _synthesize_tts(body.get("text", ""), voice_id)}


# ---- AI vocal coach summary (Claude writes the words) --------------------
_anthropic_client = None


def _get_anthropic():
    """Build the Anthropic client lazily so the server still starts when the
    package isn't installed or no key is set."""
    global _anthropic_client
    if _anthropic_client is None:
        from anthropic import AsyncAnthropic
        # Explicit timeout so a hung request can't tie up the connection for the
        # SDK's 10-minute default; the coach call is short, so 60s is plenty.
        _anthropic_client = AsyncAnthropic(api_key=ANTHROPIC_KEY, timeout=60.0)
    return _anthropic_client


COACH_SUMMARY_SCHEMA = {
    "type": "object",
    "properties": {
        "headline": {"type": "string"},
        "summary": {"type": "string"},
        "drill": {"type": "string"},
    },
    "required": ["headline", "summary", "drill"],
    "additionalProperties": False,
}

COACH_SYSTEM = (
    "You are a warm, encouraging vocal coach reacting to a singer's karaoke take. "
    "You are given objective measurements from their performance. Write feedback in "
    "exactly three parts:\n"
    "- headline: one upbeat, specific sentence summing up the take (max ~110 characters).\n"
    "- summary: 2-3 sentences that reference the actual scores and lines, saying what "
    "landed and what slipped (max ~400 characters).\n"
    "- drill: the single most useful thing to practice next, concrete and doable "
    "(max ~280 characters).\n"
    "Speak directly to the singer as 'you'. Vary your phrasing so it never sounds "
    "templated. Plain text only: no markdown, no emoji, no headings, no preamble. "
    "This will be read aloud, so keep it natural to hear."
)


@app.post("/api/coach/summary")
async def coach_summary(request: Request):
    """Claude writes the coach's notes; ElevenLabs reads them aloud on the client.
    Any failure here makes the frontend fall back to its built-in templated coach."""
    body = await request.json()
    # Cache by take inputs so revisiting a take reuses the SAME notes from disk
    # (no extra Claude tokens). Identical scores -> identical key -> cache hit.
    cache_key = hashlib.sha256(
        json.dumps(body, sort_keys=True, ensure_ascii=False).encode("utf-8")
    ).hexdigest()[:24]
    cache_path = os.path.join(STATIC_DIR, f"coach_{cache_key}.json")
    if os.path.exists(cache_path):
        try:
            with open(cache_path, encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            pass  # corrupt cache -> regenerate

    # Never hard-error: an empty result tells the frontend to use its own templated
    # coach, so a toggled-off/failing key or SDK degrades silently.
    if not ANTHROPIC_KEY:
        return {"headline": "", "summary": "", "drill": ""}
    try:
        client_ai = _get_anthropic()
    except ImportError:
        print("[Coach] anthropic SDK not installed; frontend will use templated coach")
        return {"headline": "", "summary": "", "drill": ""}

    user_content = (
        "Measurements for this take (JSON). Write the coach's notes:\n\n"
        + json.dumps(body, ensure_ascii=False)
    )
    # One Claude call per identical take, even under concurrent requests.
    async with _lock_for(f"coach:{cache_key}"):
        if os.path.exists(cache_path):
            try:
                with open(cache_path, encoding="utf-8") as f:
                    return json.load(f)
            except Exception:
                pass
        try:
            resp = await client_ai.messages.create(
                model="claude-opus-4-8",
                max_tokens=1024,
                system=COACH_SYSTEM,
                messages=[{"role": "user", "content": user_content}],
                output_config={"format": {"type": "json_schema", "schema": COACH_SUMMARY_SCHEMA}},
            )
        except Exception as e:
            print(f"[Coach] Claude request failed: {e}")
            return {"headline": "", "summary": "", "drill": ""}

        text = next((b.text for b in resp.content if b.type == "text"), "")
        try:
            data = json.loads(text)
        except json.JSONDecodeError:
            print("[Coach] Claude returned malformed output")
            return {"headline": "", "summary": "", "drill": ""}
        result = {
            "headline": data.get("headline", ""),
            "summary": data.get("summary", ""),
            "drill": data.get("drill", ""),
        }
        # Only cache solid output (mirrors the frontend's degenerate-field guard).
        if all(len((result.get(k) or "").strip()) >= 10 for k in ("headline", "summary", "drill")):
            tmp_path = f"{cache_path}.{os.urandom(4).hex()}.tmp"
            try:
                with open(tmp_path, "w", encoding="utf-8") as f:
                    json.dump(result, f, ensure_ascii=False)
                os.replace(tmp_path, cache_path)
            except Exception:
                try:
                    if os.path.exists(tmp_path):
                        os.remove(tmp_path)
                except Exception:
                    pass
        return result


@app.get("/api/elevenlabs/voices")
async def list_voices():
    if not ELEVENLABS_KEY:
        return []
    try:
        resp = await client.get(f"{ELEVENLABS_BASE}/voices", headers={"xi-api-key": ELEVENLABS_KEY})
        if resp.status_code != 200:
            print(f"[ElevenLabs] voices failed ({resp.status_code})")
            return []
        data = resp.json()
    except Exception as e:
        print(f"[ElevenLabs] voices request failed: {e}")
        return []
    return [{"voice_id": v.get("voice_id"), "name": v.get("name"), "labels": v.get("labels", {})} for v in data.get("voices", [])]


@app.post("/api/elevenlabs/speak")
async def generate_speech(request: Request):
    body = await request.json()
    voice_id = body.get("voice_id") or ELEVENLABS_VOICE_ID
    return {"audio_url": await _synthesize_tts(body.get("text", ""), voice_id)}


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
    conn = get_db()
    row = conn.execute("SELECT * FROM songs WHERE musixmatch_track_id = ?", (track_id,)).fetchone()
    conn.close()
    if not row:
        raise HTTPException(404, "Song not found")
    return dict(row)


@app.delete("/api/songs/{track_id}")
async def delete_song(track_id: int):
    conn = get_db()
    row = conn.execute("SELECT * FROM songs WHERE musixmatch_track_id = ?", (track_id,)).fetchone()
    if row:
        for url_field in ["audio_url", "lead_vocals_url", "no_vocals_url"]:
            local_url = row[url_field] or ""
            # Only touch files we actually serve from UPLOAD_DIR; basename strips
            # any path segments so a stored URL can't delete anything outside it.
            if local_url.startswith("/uploads/"):
                fname = os.path.basename(local_url)
                fpath = os.path.join(UPLOAD_DIR, fname)
                if fname and os.path.exists(fpath):
                    os.remove(fpath)
                keys_to_remove = [k for k, v in LALAL_DOWNLOAD_CACHE.items() if v == local_url]
                for k in keys_to_remove:
                    del LALAL_DOWNLOAD_CACHE[k]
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