# Deploying Musicathon (everything on Render)

Two services, both on Render — you run these from your own account (~10 min):

- **musicathon-api** — FastAPI backend, always-on, with a persistent disk
- **musicathon-web** — React frontend, served from Render's static CDN

> Your `.env` is gitignored, so your keys are NOT pushed to GitHub. You paste them
> into Render instead.

---

## 0. Push to GitHub
Commit the changes (Source Control panel only shows safe files) and push the repo.

## 1. Backend — Web Service
Render → **New +** → **Web Service** → connect your repo.

| Setting | Value |
|---|---|
| Root Directory | `backend` |
| Language / Runtime | `Python` |
| Build Command | `pip install -r requirements.txt` |
| Start Command | `uvicorn main:app --host 0.0.0.0 --port $PORT` |
| Instance Type | **Starter** (always-on, ~$7/mo) |
| Health Check Path | `/api/health` |

Add a **Disk** (Settings → Disks):
- Name `data` · Mount Path `/var/data` · Size `1 GB`

**Environment** tab — add these (values from your local `.env`):
```
DATA_DIR=/var/data
MUSIXMATCH_API_KEY=...
LALAL_API_KEY=...
ELEVENLABS_API_KEY=...
ELEVENLABS_VOICE_ID=...
ANTHROPIC_API_KEY=...
SPOTIFY_CLIENT_ID=...
SPOTIFY_CLIENT_SECRET=...
```
Deploy. When live, copy the URL (e.g. `https://musicathon-api.onrender.com`) and
open `<URL>/api/health` — you should see `{"status":"ok", "integrations":{...}}`
with your keys showing `true`.

## 2. Frontend — Static Site
Render → **New +** → **Static Site** → same repo.

| Setting | Value |
|---|---|
| Root Directory | `frontend` |
| Build Command | `npm ci && npm run build` |
| Publish Directory | `dist` |

**Environment** tab:
- `VITE_API_BASE` = the backend URL from step 1 (e.g. `https://musicathon-api.onrender.com`)

**Redirects/Rewrites** tab (so client-side routes survive a refresh):
- Source `/*` → Destination `/index.html` → Action **Rewrite**

Deploy. The Static Site URL is your **live app**. 🎤

---

## After it's live
- **Toggle a key off?** The app keeps working and degrades gracefully (search shows a
  friendly message, vocal separation falls back to the original mix, the coach voice
  goes quiet, etc.). Turn it back on by editing the var on the **backend** service.
- **Persistence:** the library, takes, and uploaded audio live on the disk and survive
  redeploys.
- **Optional hardening:** the backend currently allows all CORS origins (fine for a
  demo); you can restrict it to the Static Site URL later.

## One-click alternative
`render.yaml` in the repo root defines both services. Render → New + → **Blueprint**
→ pick the repo. You still set the secret env vars + `VITE_API_BASE` in the dashboard
afterward (then redeploy the web service).
