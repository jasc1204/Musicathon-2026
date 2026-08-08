"""Encore's own song catalog — local files on disk, no third-party API, no keys.

This module is the DATA SOURCE that replaced Musixmatch. It deliberately mirrors
the *shapes* Musixmatch returned (track_list / lyrics / subtitle / richsync /
music_genre_list) so the existing frontend keeps working: we swapped the source,
not the contract.

## The seeding contract (this is the whole thing)

Adding a song is a DATA edit — drop a folder in, restart, done. No code changes:

    <DATA_DIR>/catalog/<slug>/
        track.json        required — the metadata "row"
        audio.mp3         required — the full mix
        vocals.mp3        optional — a real pre-separated vocal stem
        instrumental.mp3  optional — a real pre-separated instrumental stem
        cover.jpg         optional — album art (png/webp/jpeg also accepted)
        lyrics.lrc        optional — timed lyrics (LRC; word-timed if enhanced)
        lyrics.txt        optional — plain, untimed lyrics

See SEEDING.md for the annotated example.

## Honesty rules baked in here

- `stem_source` is "studio" ONLY when real separated stem files are present on
  disk. Otherwise it is "none" and the client does its own mid/side centre
  cancellation and says so. We never claim a service ran.
- `publish: false` in track.json marks a song as LOCAL-ONLY (e.g. copyrighted
  material we may hold a personal copy of but must not serve publicly). When the
  server runs with ENCORE_PUBLIC=1 those entries are invisible to every route,
  including the media route — a belt-and-braces guard on top of simply not
  uploading them.
"""

import hashlib
import json
import os
import re
import time
from pathlib import Path

# When truthy, songs marked `"publish": false` are hidden completely. Set this on
# any public deployment; leave unset locally.
PUBLIC_MODE = os.getenv("ENCORE_PUBLIC", "").strip().lower() in {"1", "true", "yes"}

AUDIO_NAMES = ("audio.mp3", "audio.m4a", "audio.ogg", "audio.wav")
VOCAL_NAMES = ("vocals.mp3", "vocals.m4a", "vocals.ogg", "vocals.wav")
INSTR_NAMES = ("instrumental.mp3", "instrumental.m4a", "instrumental.ogg", "instrumental.wav")
COVER_NAMES = ("cover.jpg", "cover.jpeg", "cover.png", "cover.webp")

MEDIA_TYPES = {
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".ogg": "audio/ogg",
    ".wav": "audio/wav",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".lrc": "text/plain; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
}

# What the media route will hand out. track.json is deliberately NOT here: it is
# the seeder's metadata (including private licensing notes), not song content.
SERVABLE_SUFFIXES = frozenset(MEDIA_TYPES)

# Genre ids follow the iTunes/Musixmatch numbering the frontend already ships in
# its curated list, so genre filtering keeps working unchanged.
GENRE_IDS = {
    "Classical": 5,
    "Country": 6,
    "Electronic": 7,
    "Jazz": 11,
    "Latino": 12,
    "Pop": 14,
    "R&B/Soul": 15,
    "Soundtrack": 16,
    "Dance": 17,
    "Hip-Hop/Rap": 18,
    "Alternative": 20,
    "Rock": 21,
    "Reggae": 24,
}


def track_id_for(slug: str) -> int:
    """A stable, positive 31-bit id derived from the folder name.

    Stable matters: takes, scores and saved-library rows are keyed by this id, so
    it must survive restarts and redeploys. Derived (not a counter) so seeding the
    same folder on another machine yields the same id.
    """
    digest = hashlib.sha256(slug.encode("utf-8")).digest()
    return (int.from_bytes(digest[:4], "big") & 0x7FFFFFFF) or 1


# ---- LRC parsing ---------------------------------------------------------

_LINE_TAG = re.compile(r"\[(\d+):(\d+(?:[.:]\d+)?)\]")
_WORD_TAG = re.compile(r"<(\d+):(\d+(?:[.:]\d+)?)>")


def _ts_to_seconds(minutes: str, rest: str) -> float:
    return int(minutes) * 60 + float(rest.replace(":", "."))


def parse_lrc(text: str) -> list[dict]:
    """Parse LRC into line segments, with word timings when the file is 'enhanced'.

    Standard LRC gives line timing:      [00:12.34]Take my hand
    Enhanced LRC adds word timing:       [00:12.34]<00:12.34>Take <00:12.71>my

    Returns [{start, end, text, words:[{start, end, text}]}] with `end` filled in
    from the following line (the format has no explicit line end).
    """
    segments: list[dict] = []
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        tags = list(_LINE_TAG.finditer(line))
        if not tags:
            continue
        # Everything after the last leading [mm:ss.xx] tag is the payload. LRC
        # allows several tags on one line (same words, repeated at each time).
        body = line[tags[-1].end():]
        starts = [_ts_to_seconds(m.group(1), m.group(2)) for m in tags]

        words: list[dict] = []
        word_tags = list(_WORD_TAG.finditer(body))
        if word_tags:
            for i, m in enumerate(word_tags):
                w_start = _ts_to_seconds(m.group(1), m.group(2))
                chunk_end = word_tags[i + 1].start() if i + 1 < len(word_tags) else len(body)
                chunk = body[m.end():chunk_end]
                if not chunk.strip():
                    continue
                words.append({"start": w_start, "end": w_start, "text": chunk})
            plain = _WORD_TAG.sub("", body).strip()
        else:
            plain = body.strip()

        if not plain:
            continue
        for s in starts:
            segs_words = None
            if words:
                # Re-anchor word offsets when the same line repeats at another time.
                shift = s - starts[0]
                segs_words = [
                    {"start": w["start"] + shift, "end": w["end"] + shift, "text": w["text"]}
                    for w in words
                ]
            segments.append({"start": s, "end": s, "text": plain, "words": segs_words})

    segments.sort(key=lambda s: s["start"])

    # Fill line ends from the next line's start; the last line gets a short tail.
    for i, seg in enumerate(segments):
        seg["end"] = segments[i + 1]["start"] if i + 1 < len(segments) else seg["start"] + 4.0
        if seg.get("words"):
            ws = seg["words"]
            for j, w in enumerate(ws):
                w["end"] = ws[j + 1]["start"] if j + 1 < len(ws) else seg["end"]
    return segments


def lrc_from_segments(segments: list[dict]) -> str:
    """Render line-timed LRC — the `subtitle_body` shape the frontend expects."""
    out = []
    for seg in segments:
        total_ms = int(round(seg["start"] * 1000))
        m = total_ms // 60000
        s = (total_ms % 60000) // 1000
        cs = (total_ms % 1000) // 10
        out.append(f"[{m:02d}:{s:02d}.{cs:02d}]{seg['text']}")
    return "\n".join(out)


def richsync_from_segments(segments: list[dict]) -> str | None:
    """Render Musixmatch's richsync_body JSON string, or None without word timings.

    Shape (what the frontend's parseRichSync consumes):
      [{"ts": lineStart, "te": lineEnd, "l": [{"c": "word ", "o": offset}], "x": "line"}]
    `o` is the word's offset from the LINE start, and the `c` chunks concatenate
    back into the full line, so the client can highlight word by word.
    """
    timed = [s for s in segments if s.get("words")]
    if not timed:
        return None
    rows = []
    for seg in timed:
        rows.append({
            "ts": round(seg["start"], 3),
            "te": round(seg["end"], 3),
            "x": seg["text"],
            "l": [
                {"c": w["text"], "o": round(w["start"] - seg["start"], 3)}
                for w in seg["words"]
            ],
        })
    return json.dumps(rows, ensure_ascii=False)


# ---- Catalog scanning ----------------------------------------------------


def _first_existing(folder: Path, names) -> str:
    for n in names:
        if (folder / n).is_file():
            return n
    return ""


def _read_text(path: Path) -> str:
    for enc in ("utf-8-sig", "utf-8", "cp1252"):
        try:
            return path.read_text(encoding=enc)
        except (UnicodeDecodeError, OSError):
            continue
    return ""


def _load_entry(folder: Path) -> dict | None:
    meta_path = folder / "track.json"
    if not meta_path.is_file():
        return None
    try:
        meta = json.loads(_read_text(meta_path) or "{}")
    except json.JSONDecodeError as e:
        print(f"[catalog] {folder.name}/track.json is not valid JSON: {e}")
        return None
    if not isinstance(meta, dict):
        return None

    audio = _first_existing(folder, AUDIO_NAMES)
    if not audio:
        print(f"[catalog] {folder.name} has no audio file; skipping")
        return None

    slug = folder.name
    vocals = _first_existing(folder, VOCAL_NAMES)
    instrumental = _first_existing(folder, INSTR_NAMES)
    cover = _first_existing(folder, COVER_NAMES)

    segments: list[dict] = []
    lrc_path = folder / "lyrics.lrc"
    if lrc_path.is_file():
        segments = parse_lrc(_read_text(lrc_path))

    plain = ""
    txt_path = folder / "lyrics.txt"
    if txt_path.is_file():
        plain = _read_text(txt_path).strip()
    elif segments:
        plain = "\n".join(s["text"] for s in segments)

    genre = str(meta.get("genre", "") or "")
    base = f"/catalog/{slug}"

    return {
        "slug": slug,
        "track_id": track_id_for(slug),
        "title": str(meta.get("title") or slug),
        "artist": str(meta.get("artist") or "Unknown Artist"),
        "album": str(meta.get("album") or ""),
        "genre": genre,
        "genre_id": GENRE_IDS.get(genre, 0),
        "language": str(meta.get("language") or "en"),
        "duration": float(meta.get("duration_seconds") or 0),
        "explicit": 1 if meta.get("explicit") else 0,
        "publish": meta.get("publish", True) is not False,
        "license": meta.get("license") or {},
        "audio_url": f"{base}/{audio}",
        "vocals_url": f"{base}/{vocals}" if vocals else "",
        "instrumental_url": f"{base}/{instrumental}" if instrumental else "",
        "cover_url": f"{base}/{cover}" if cover else "",
        # "studio" strictly means: real separated stem files exist on disk.
        "stem_source": "studio" if (vocals or instrumental) else "none",
        "stem_note": str(meta.get("stem_note") or ""),
        "segments": segments,
        "lyrics_text": plain,
        "has_lyrics": 1 if plain else 0,
        "has_subtitles": 1 if segments else 0,
        "has_richsync": 1 if any(s.get("words") for s in segments) else 0,
    }


class Catalog:
    """Scans one or more catalog folders and caches the result, re-reading when
    the files change.

    Two roots are normal:
      - `backend/catalog_data` — seed songs that ship WITH the code and deploy.
      - `<DATA_DIR>/catalog`   — runtime songs added on a given machine (and the
        place to keep anything private, since it is outside the repo).
    The first root to define a slug wins, so a bundled song can be shadowed
    locally without editing the repo copy.
    """

    def __init__(self, *roots: str):
        self.roots = [Path(r) for r in roots if r]
        self._entries: list[dict] = []
        self._folders: dict[str, Path] = {}
        self._signature: tuple | None = None
        self._checked_at = 0.0

    def _dir_signature(self) -> tuple:
        """Cheap change detector: every folder's mtime plus its file names."""
        sig = []
        for root in self.roots:
            if not root.is_dir():
                continue
            for child in sorted(root.iterdir()):
                if not child.is_dir():
                    continue
                try:
                    names = tuple(sorted(p.name for p in child.iterdir()))
                    sig.append((str(root), child.name, child.stat().st_mtime_ns, names))
                    meta = child / "track.json"
                    if meta.is_file():
                        sig.append((str(root), child.name, "meta", meta.stat().st_mtime_ns))
                except OSError:
                    continue
        return tuple(sig)

    def entries(self, force: bool = False) -> list[dict]:
        now = time.time()
        # Re-stat at most once a second; a scan is cheap but not free.
        if not force and self._signature is not None and now - self._checked_at < 1.0:
            return self._entries
        self._checked_at = now
        sig = self._dir_signature()
        if force or sig != self._signature:
            self._signature = sig
            loaded: list[dict] = []
            folders: dict[str, Path] = {}
            for root in self.roots:
                if not root.is_dir():
                    continue
                for child in sorted(root.iterdir()):
                    if not child.is_dir() or child.name in folders:
                        continue
                    entry = _load_entry(child)
                    if entry:
                        loaded.append(entry)
                        folders[entry["slug"]] = child
            loaded.sort(key=lambda e: (e["artist"].lower(), e["title"].lower()))
            self._entries = loaded
            self._folders = folders
            print(f"[catalog] loaded {len(loaded)} song(s) from {[str(r) for r in self.roots]}")
        return self._entries

    def folder_for(self, slug: str) -> Path | None:
        self.entries()
        return self._folders.get(slug)

    def visible(self) -> list[dict]:
        """Entries this server is allowed to serve (honours PUBLIC_MODE)."""
        items = self.entries()
        if PUBLIC_MODE:
            return [e for e in items if e["publish"]]
        return items

    def by_id(self, track_id: int) -> dict | None:
        for e in self.visible():
            if e["track_id"] == track_id:
                return e
        return None

    def by_slug(self, slug: str) -> dict | None:
        for e in self.visible():
            if e["slug"] == slug:
                return e
        return None

    def by_name(self, title: str, artist: str = "") -> dict | None:
        t = (title or "").strip().lower()
        a = (artist or "").strip().lower()
        if not t:
            return None
        for e in self.visible():
            if e["title"].lower() == t and (not a or e["artist"].lower() == a):
                return e
        for e in self.visible():  # title-only fallback
            if e["title"].lower() == t:
                return e
        return None


# ---- Musixmatch-shaped serialisation -------------------------------------


def as_track(entry: dict) -> dict:
    """One `track` object, in the shape the frontend's MxmTrack type expects.

    `track_rating` is deliberately omitted: inventing a popularity score for a
    local file would be fabricated data. The UI simply shows no rating.
    """
    genres = []
    if entry["genre"]:
        genres.append({
            "music_genre": {
                "music_genre_id": entry["genre_id"],
                "music_genre_name": entry["genre"],
            }
        })
    return {
        "track_id": entry["track_id"],
        "commontrack_id": entry["track_id"],
        "track_name": entry["title"],
        "artist_name": entry["artist"],
        "album_name": entry["album"],
        "album_cover": entry["cover_url"],
        "album_coverart_100x100": entry["cover_url"],
        "album_coverart_350x350": entry["cover_url"],
        "album_coverart_500x500": entry["cover_url"],
        "track_length": int(entry["duration"]),
        "explicit": entry["explicit"],
        "has_lyrics": entry["has_lyrics"],
        "has_subtitles": entry["has_subtitles"],
        "has_richsync": entry["has_richsync"],
        "primary_genres": {"music_genre_list": genres},
        "track_share_url": "",
        # Encore extras — the honest provenance the UI labels itself with.
        "stem_source": entry["stem_source"],
        "license_name": (entry["license"] or {}).get("name", ""),
    }


def as_track_list(entries: list[dict]) -> dict:
    return {"track_list": [{"track": as_track(e)} for e in entries]}


def as_saved_song(entry: dict) -> dict:
    """The SavedSong shape, so a catalog track drops straight into the lobby /
    sing pages without the frontend needing a separate code path."""
    return {
        "id": entry["track_id"],
        "musixmatch_track_id": entry["track_id"],
        "track_name": entry["title"],
        "artist_name": entry["artist"],
        "album_name": entry["album"],
        "album_cover": entry["cover_url"],
        "audio_url": entry["audio_url"],
        "lead_vocals_url": entry["vocals_url"],
        "no_vocals_url": entry["instrumental_url"],
        "has_richsync": entry["has_richsync"],
        "has_subtitles": entry["has_subtitles"],
        "created_at": "",
        "stem_source": entry["stem_source"],
        "stem_note": entry["stem_note"],
        "license": entry["license"],
        "from_catalog": True,
    }


def search(entries: list[dict], *, q: str = "", q_artist: str = "", q_lyrics: str = "",
           genre_id: int | None = None, has_subtitle: int | None = None,
           language: str = "") -> list[dict]:
    """Substring matching over the local catalog — the local stand-in for
    track.search. Ranked so a title hit beats an artist hit beats a lyrics hit."""
    results = []
    ql = (q or "").strip().lower()
    qa = (q_artist or "").strip().lower()
    qly = (q_lyrics or "").strip().lower()

    for e in entries:
        if genre_id is not None and e["genre_id"] != genre_id:
            continue
        if has_subtitle is not None and e["has_subtitles"] != (1 if has_subtitle else 0):
            continue
        if language and e["language"].lower() != language.lower():
            continue
        if qa and qa not in e["artist"].lower():
            continue
        if qly and qly not in e["lyrics_text"].lower():
            continue

        rank = 0
        if ql:
            title = e["title"].lower()
            artist = e["artist"].lower()
            album = e["album"].lower()
            if title == ql:
                rank = 5
            elif title.startswith(ql):
                rank = 4
            elif ql in title:
                rank = 3
            elif ql in artist:
                rank = 2
            elif ql in album:
                rank = 1
            elif ql in e["lyrics_text"].lower():
                rank = 1
            else:
                # Also match "artist title" / "title artist" typed together.
                joined = f"{title} {artist}"
                if all(tok in joined for tok in ql.split()):
                    rank = 1
                else:
                    continue
        results.append((rank, e))

    results.sort(key=lambda pair: (-pair[0], pair[1]["title"].lower()))
    return [e for _, e in results]


def genre_list(entries: list[dict]) -> dict:
    """Only the genres actually present in the catalog — so the filter row never
    offers a genre with nothing behind it."""
    seen: dict[int, str] = {}
    for e in entries:
        if e["genre"] and e["genre_id"]:
            seen[e["genre_id"]] = e["genre"]
    return {
        "music_genre_list": [
            {"music_genre": {"music_genre_id": gid, "music_genre_name": name}}
            for gid, name in sorted(seen.items(), key=lambda kv: kv[1])
        ]
    }
