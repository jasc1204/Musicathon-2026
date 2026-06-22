# 🎤 Encore

> **Sing any song and get instant, AI-coached vocal feedback — built on Musixmatch synced lyrics.**

Encore is a karaoke-style **personal vocal coach**. Pick any track, sing along to word-synced lyrics while your pitch is tracked live, then get a detailed performance breakdown and personalized coaching that's written by Claude and spoken aloud by ElevenLabs.

Built for **Musicathon 2026** (Musixmatch).

---

## ✨ What it does

1. **Search** — Find any song from the Musixmatch catalog, with synced lyrics, charts, and genre browsing.
2. **Sing** — Lyrics scroll in time while your microphone tracks your pitch live, note by note.
3. **Analyze** — Your take is scored against the song's isolated lead vocal across pitch, stability, timing, vibrato, and breathing, with every mistake mapped to the exact lyric line.
4. **Improve** — Get a grade, problem spots, and a line-by-line breakdown, plus an AI coach that tells you what to practice next — and reads it aloud. Re-sing and watch your score climb.

Every take is saved to a personal library so you can track your best scores and which songs sit in your vocal range.

---

## 🛠️ Built with

### Frontend
- **React 19** + **TypeScript**
- **Vite 7** (dev server + build)
- **Tailwind CSS v4**
- **React Router 7**
- **Web Audio API + AudioWorklet** — real-time microphone pitch detection using a custom **YIN** pitch-detection algorithm

### Backend
- **Python** + **FastAPI** (served with **Uvicorn**)
- **httpx** — async HTTP to the partner APIs
- **SQLite** — lightweight local store for the song library and takes
- **anthropic** — official Claude SDK

### APIs & integrations
| Service | What it powers |
|---------|----------------|
| **Musixmatch Pro API** | Song search, charts, track metadata, and **richsync** (word-level) / subtitle (line-level) synced lyrics |
| **Spotify** (client-credentials) | Album cover art (Musixmatch often has none) |
| **LALAL.AI** | Splits the original track into **isolated lead vocals** + instrumental, so takes are scored against the real vocal |
| **ElevenLabs** | Text-to-speech — gives the AI coach a natural voice |
| **Anthropic Claude** | Writes the personalized coaching notes (headline, summary, practice drill) |

---

## 🧠 How the analysis works

Two distinct layers — only the second is AI:

1. **Measurement (signal processing, not AI).** A YIN pitch-detection algorithm runs both on your live mic (in an AudioWorklet) and offline over the LALAL.AI-isolated vocal (to build the target melody). Your take is then scored:
   - **Pitch** — average deviation from the target note, in cents
   - **Stability** — how little your pitch wobbles within each held note
   - **Timing** — coverage of the target notes at the right moments
   - **Vibrato** — % of singing time with detectable vibrato
   - **Breath** — count of long pauses between phrases

2. **Coaching (AI).** Claude never hears the audio — it receives the *computed metrics* (scores, sharp/flat tendency, your best/worst lyric lines) and turns them into warm, specific coaching. ElevenLabs then speaks it.

The whole pipeline **degrades gracefully**: if any API key is missing, rate-limited, or toggled off, the app falls back (e.g. a built-in templated coach, the original mix instead of isolated vocals) instead of crashing.

---

## 📁 Project structure

```
Musicathon-2026/
├── backend/
│   ├── main.py            # FastAPI app: Musixmatch, Spotify, LALAL.AI, ElevenLabs, Claude, library/takes
│   ├── requirements.txt
│   ├── songs.db           # SQLite (created on first run)
│   ├── uploads/           # user audio + separated stems
│   └── static/            # cached TTS clips + coach notes
└── frontend/
    ├── src/
    │   ├── pages/         # Menu, SongSearch, SongLobby, SongDetail, SongPlaying, Feedback, MySongs, Login, Register
    │   ├── components/    # PitchTracker, Lyrics, Navbar, ProfileBar, etc.
    │   ├── hooks/         # usePitchAnalysis, useSpotifyCover, useAudioDevices
    │   ├── utils/         # scoreTake, analyzeVocals, music, coachVoice, feedbackInsights
    │   ├── services/api.ts
    │   └── public/pitchProcessor.worklet.js   # live YIN pitch detection
    └── package.json
```

---

## 🚀 Getting started

### Prerequisites
- **Node.js 18+** and **Python 3.10+**
- API keys for the services you want enabled (all optional — the app runs without them, just with fewer features)

### 1. Configure environment
Create a `.env` file in the **project root** (one level above `backend/`):

```env
MUSIXMATCH_API_KEY=your_key        # required for search / lyrics
LALAL_API_KEY=your_key             # vocal separation
ELEVENLABS_API_KEY=your_key        # coach voice
ELEVENLABS_VOICE_ID=9BWtsMINqrJLrRacOk9x   # optional (defaults to "Aria")
ANTHROPIC_API_KEY=your_key         # AI coach text
SPOTIFY_CLIENT_ID=your_id          # album covers
SPOTIFY_CLIENT_SECRET=your_secret
# DATA_DIR=/var/data               # optional: persistent disk in production
```

### 2. Run the backend
```bash
cd backend
python -m venv .venv
.venv\Scripts\activate        # Windows  (use: source .venv/bin/activate on macOS/Linux)
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

### 3. Run the frontend
```bash
cd frontend
npm install
npm run dev
```

Open the printed Vite URL (default **http://localhost:5173**). The dev server proxies `/api`, `/uploads`, and `/static` to the backend on port 8000, so no extra config is needed.

For a split production deploy (static frontend + separate backend), set `VITE_API_BASE` to the backend's public URL at build time.

### Useful scripts (frontend)
```bash
npm run dev        # start dev server
npm run build      # production build
npm run preview    # preview the build
npm run typecheck  # tsc --noEmit
npm run lint       # eslint
```

---

## 🔌 Backend API (overview)

| Endpoint | Purpose |
|----------|---------|
| `GET /api/health` | Readiness + which integrations are configured |
| `GET /api/musixmatch/search` | Song search |
| `GET /api/musixmatch/chart` | Top / hot / weekly charts |
| `GET /api/musixmatch/subtitles` · `/richsync` · `/lyrics` | Synced lyrics |
| `GET /api/spotify/cover` | Album art lookup |
| `POST /api/lalal/upload` · `/separate` · `/check` | Vocal separation pipeline |
| `POST /api/coach/summary` | Claude-written coaching notes |
| `POST /api/coach/voice` · `/elevenlabs/speak` | Text-to-speech |
| `GET/POST/DELETE /api/songs` · `/takes` | Library + saved takes |

---

## 📝 Design notes

- **The pitch indicator is a pitch meter, not a lyrics meter.** The on-screen dot turns green when your pitch is within ±25 cents of the target note. It's **octave-independent** (the correct note in any octave reads as in-tune, so singers aren't penalized for their natural range) and measures pitch only — not pronunciation. During instrumental gaps with no active target note, it stays neutral.
- **Synced lyrics are fetched live from Musixmatch for real-time display** and are not bulk-stored; the local library keeps only minimal track metadata and the user's own performance takes.

---

## 🙌 Powered by

**Musixmatch** · **LALAL.AI** · **ElevenLabs** · **Anthropic Claude** · **Spotify**
