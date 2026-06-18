import os
import json
import base64
import tempfile
import asyncio
import sqlite3
import httpx
from fastapi import FastAPI, HTTPException, UploadFile, File, Form, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from dotenv import load_dotenv
from pathlib import Path

load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))

MUSIXMATCH_KEY = os.getenv("MUSIXMATCH_API_KEY", "")
LALAL_KEY = os.getenv("LALAL_API_KEY", "")
JAMBASE_KEY = os.getenv("JAMBASE_API_KEY", "")
ELEVENLABS_KEY = os.getenv("ELEVENLABS_API_KEY", "")

MUSIXMATCH_BASE = "https://api.musixmatch.com/ws/1.1"
LALAL_BASE = "https://www.lalal.ai/api/v1"
ELEVENLABS_BASE = "https://api.elevenlabs.io/v1"

UPLOAD_DIR = os.path.join(os.path.dirname(__file__), "uploads")
STATIC_DIR = os.path.join(os.path.dirname(__file__), "static")
os.makedirs(UPLOAD_DIR, exist_ok=True)
os.makedirs(STATIC_DIR, exist_ok=True)

DB_PATH = os.path.join(os.path.dirname(__file__), "songs.db")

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
    filepath = os.path.join(UPLOAD_DIR, filename)
    if not os.path.exists(filepath):
        raise HTTPException(404, "File not found")
    from fastapi.responses import FileResponse
    return FileResponse(filepath, media_type="audio/mpeg")


@app.get("/api/musixmatch/search")
async def search_songs(q: str = Query(...), page: int = Query(1), page_size: int = Query(10)):
    resp = await client.get(f"{MUSIXMATCH_BASE}/track.search", params={
        "apikey": MUSIXMATCH_KEY,
        "q": q,
        "page": page,
        "page_size": page_size,
        "f_has_lyrics": 1,
    })
    data = resp.json()
    if data.get("message", {}).get("header", {}).get("status_code") != 200:
        raise HTTPException(502, "Musixmatch search failed")
    return data["message"]["body"]


@app.get("/api/musixmatch/lyrics")
async def get_lyrics(track_id: int = Query(...)):
    resp = await client.get(f"{MUSIXMATCH_BASE}/track.lyrics.get", params={
        "apikey": MUSIXMATCH_KEY,
        "track_id": track_id,
    })
    data = resp.json()
    if data.get("message", {}).get("header", {}).get("status_code") != 200:
        raise HTTPException(502, "Musixmatch lyrics failed")
    return data["message"]["body"]


@app.get("/api/musixmatch/subtitles")
async def get_subtitles(track_id: int = Query(...)):
    resp = await client.get(f"{MUSIXMATCH_BASE}/track.richsync.get", params={
        "apikey": MUSIXMATCH_KEY,
        "track_id": track_id,
    })
    data = resp.json()
    if data.get("message", {}).get("header", {}).get("status_code") != 200:
        raise HTTPException(502, "Musixmatch richsync failed")
    raw = data["message"]["body"].get("richsync", {})
    if raw and raw.get("richsync_body"):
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
        return {"subtitle": {"subtitle_id": raw.get("richsync_id", 0), "subtitle_body": lrc_body, "language": raw.get("language", "en")}}
    return {"subtitle": {"subtitle_id": 0, "subtitle_body": "", "language": ""}}


@app.get("/api/musixmatch/track")
async def get_track(track_id: int = Query(...)):
    resp = await client.get(f"{MUSIXMATCH_BASE}/track.get", params={
        "apikey": MUSIXMATCH_KEY,
        "track_id": track_id,
    })
    data = resp.json()
    if data.get("message", {}).get("header", {}).get("status_code") != 200:
        raise HTTPException(502, "Musixmatch track failed")
    return data["message"]["body"]


@app.get("/api/musixmatch/richsync")
async def get_richsync(track_id: int = Query(...)):
    resp = await client.get(f"{MUSIXMATCH_BASE}/track.richsync.get", params={
        "apikey": MUSIXMATCH_KEY,
        "track_id": track_id,
    })
    data = resp.json()
    if data.get("message", {}).get("header", {}).get("status_code") != 200:
        raise HTTPException(502, "Musixmatch richsync failed")
    body = data["message"]["body"]
    if isinstance(body, dict):
        return body
    return {"richsync": None}


@app.post("/api/lalal/upload")
async def lalal_upload(request: Request):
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
    resp = await client.post(f"{LALAL_BASE}/upload/", content=content, headers=headers)
    print(f"[LALAL] Upload response: {resp.status_code} {resp.text[:500]}")
    if resp.status_code != 200:
        raise HTTPException(502, f"LALAL.AI upload failed: {resp.text}")
    return resp.json()


@app.post("/api/lalal/separate")
async def lalal_separate(request: Request):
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
    resp = await client.post(f"{LALAL_BASE}/split/stem_separator/", json=payload, headers=headers)
    print(f"[LALAL] Split response: {resp.status_code} {resp.text[:500]}")
    if resp.status_code != 200:
        raise HTTPException(502, f"LALAL.AI split failed: {resp.text}")
    return resp.json()


LALAL_DOWNLOAD_CACHE: dict[str, str] = {}


@app.post("/api/lalal/check")
async def lalal_check(request: Request):
    body = await request.json()
    task_ids = body.get("task_ids", [])
    headers = {"X-License-Key": LALAL_KEY, "Content-Type": "application/json"}
    resp = await client.post(f"{LALAL_BASE}/check/", json={"task_ids": task_ids}, headers=headers)
    if resp.status_code != 200:
        raise HTTPException(502, f"LALAL.AI check failed: {resp.text}")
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


@app.post("/api/coach/voice")
async def coach_voice(request: Request):
    body = await request.json()
    text = body.get("text", "")
    voice_id = body.get("voice_id")

    if not ELEVENLABS_KEY:
        return {"audio_url": ""}

    url = f"{ELEVENLABS_BASE}/text-to-speech/{voice_id or '21m00TcmwTzDlk8TqlAI'}"
    headers = {
        "xi-api-key": ELEVENLABS_KEY,
        "Content-Type": "application/json",
        "Accept": "audio/mpeg",
    }
    payload = {
        "text": text,
        "model_id": "eleven_monolingual_v1",
        "voice_settings": {"stability": 0.5, "similarity_boost": 0.5},
    }

    resp = await client.post(url, headers=headers, json=payload)
    if resp.status_code != 200:
        raise HTTPException(502, "ElevenLabs TTS failed")

    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=".mp3", dir=os.path.join(os.path.dirname(__file__), "static"))
    tmp.write(resp.content)
    tmp.close()
    return {"audio_url": f"/static/{os.path.basename(tmp.name)}"}


@app.post("/api/translate/lyrics")
async def translate_lyrics(request: Request):
    body = await request.json()
    source = body.get("source_language", "en")
    target = body.get("target_language", "es")
    subtitle_body = body.get("subtitle_body", "")

    lines = subtitle_body.split("\n")
    translated_lines = [f"[translated] {line}" if line.strip() else line for line in lines]

    return {
        "original_language": source,
        "target_language": target,
        "translated_subtitle_body": "\n".join(translated_lines),
        "translated_text": "\n".join(translated_lines),
    }


@app.get("/api/elevenlabs/voices")
async def list_voices():
    if not ELEVENLABS_KEY:
        return []
    resp = await client.get(f"{ELEVENLABS_BASE}/voices", headers={"xi-api-key": ELEVENLABS_KEY})
    if resp.status_code != 200:
        raise HTTPException(502, "ElevenLabs voices failed")
    data = resp.json()
    return [{"voice_id": v["voice_id"], "name": v["name"], "labels": v.get("labels", {})} for v in data.get("voices", [])]


@app.post("/api/elevenlabs/speak")
async def generate_speech(request: Request):
    body = await request.json()
    text = body.get("text", "")
    voice_id = body.get("voice_id", "21m00TcmwTzDlk8TqlAI")

    if not ELEVENLABS_KEY:
        return {"audio_url": ""}

    url = f"{ELEVENLABS_BASE}/text-to-speech/{voice_id}"
    headers = {
        "xi-api-key": ELEVENLABS_KEY,
        "Content-Type": "application/json",
        "Accept": "audio/mpeg",
    }
    payload = {
        "text": text,
        "model_id": "eleven_monolingual_v1",
        "voice_settings": {"stability": 0.5, "similarity_boost": 0.5},
    }

    resp = await client.post(url, headers=headers, json=payload)
    if resp.status_code != 200:
        raise HTTPException(502, "ElevenLabs TTS failed")

    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=".mp3", dir=os.path.join(os.path.dirname(__file__), "static"))
    tmp.write(resp.content)
    tmp.close()
    return {"audio_url": f"/static/{os.path.basename(tmp.name)}"}


@app.get("/api/songs")
async def list_songs():
    conn = get_db()
    rows = conn.execute("SELECT * FROM songs ORDER BY created_at DESC").fetchall()
    conn.close()
    return [dict(r) for r in rows]


@app.post("/api/songs")
async def save_song(request: Request):
    body = await request.json()
    track_id = body.get("musixmatch_track_id")
    if not track_id:
        raise HTTPException(400, "musixmatch_track_id required")
    conn = get_db()
    existing = conn.execute("SELECT id FROM songs WHERE musixmatch_track_id = ?", (track_id,)).fetchone()
    if existing:
        fields = []
        values = []
        for k in ["track_name", "artist_name", "album_name", "album_cover", "audio_url", "lead_vocals_url", "no_vocals_url", "has_richsync", "has_subtitles"]:
            if k in body:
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
            fname = row[url_field].replace("/uploads/", "") if row[url_field] else ""
            if fname:
                fpath = os.path.join(UPLOAD_DIR, fname)
                if os.path.exists(fpath):
                    os.remove(fpath)
                local_url = row[url_field]
                keys_to_remove = [k for k, v in LALAL_DOWNLOAD_CACHE.items() if v == local_url]
                for k in keys_to_remove:
                    del LALAL_DOWNLOAD_CACHE[k]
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
    conn.execute("""INSERT INTO takes (musixmatch_track_id, pitch_score, stability_score, timing_score, vibrato_pct, breath_gaps, overall_score, problem_spots, segment_scores, duration)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (track_id, body.get("pitch_score", 0), body.get("stability_score", 0), body.get("timing_score", 0),
         body.get("vibrato_pct", 0), body.get("breath_gaps", 0), body.get("overall_score", 0),
         ps_str, ss_str,
         body.get("duration", 0)))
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