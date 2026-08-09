import { useEffect, useState } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import Navbar from "../components/Navbar";
import { listTakes, getSong, type SavedSong } from "../services/api";
import useSpotifyCover from "../hooks/useSpotifyCover";
import Vinyl from "../components/Vinyl";

interface LocationState {
  trackName?: string;
  artistName?: string;
  albumName?: string;
  albumCover?: string;
  hasSubtitles?: boolean;
  hasRichsync?: boolean;
  savedSong?: SavedSong;
}

interface TakeData {
  id: number;
  musixmatch_track_id: number;
  pitch_score: number;
  stability_score: number;
  timing_score: number;
  vibrato_pct: number;
  breath_gaps: number;
  overall_score: number;
  created_at: string;
}

const getScoreColor = (score: number) => {
  if (score >= 80) return "#4ade80";
  if (score >= 60) return "#facc15";
  if (score >= 40) return "#fb923c";
  return "#f87171";
};

const getGrade = (score: number) => {
  if (score >= 95) return "S";
  if (score >= 85) return "A";
  if (score >= 70) return "B";
  if (score >= 50) return "C";
  return "D";
};

const SongDetail = () => {
  const { trackId } = useParams<{ trackId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state as LocationState) || {};

  const [savedSong, setSavedSong] = useState<SavedSong | undefined>(state.savedSong);
  const [takes, setTakes] = useState<TakeData[]>([]);
  const [takesLoading, setTakesLoading] = useState(true);

  const trackName = savedSong?.track_name || state.trackName || "Unknown Song";
  const artistName = savedSong?.artist_name || state.artistName || "Unknown Artist";
  const albumCover = useSpotifyCover(savedSong?.album_cover || state.albumCover, trackName, artistName);

  useEffect(() => {
    const id = Number(trackId);
    if (!Number.isFinite(id) || id <= 0) { setTakesLoading(false); return; }
    let cancelled = false;
    listTakes(id)
      .then((data) => { if (!cancelled) setTakes(data as TakeData[]); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setTakesLoading(false); });
    return () => { cancelled = true; };
  }, [trackId]);

  // Make sure we have the full saved song (with audio) so "Sing Again" works
  // even when we arrived here without complete navigation state.
  useEffect(() => {
    const id = Number(trackId);
    if (!Number.isFinite(id) || id <= 0 || savedSong?.audio_url) return;
    let cancelled = false;
    getSong(id)
      .then((s) => { if (!cancelled && s) setSavedSong(s); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [trackId, savedSong?.audio_url]);

  const finiteScores = takes.map((t) => t.overall_score).filter((s) => Number.isFinite(s));
  const bestScore = finiteScores.length > 0 ? Math.max(...finiteScores) : null;
  const takeCount = takes.length;

  // Lyric sync quality — the one piece of metadata that actually changes the
  // experience, so it gets headline treatment instead of a tiny pill.
  const sync = savedSong?.has_richsync
    ? { label: "Word-by-word lyrics", desc: "Karaoke highlights every word as you sing" }
    : savedSong?.has_subtitles
    ? { label: "Line-synced lyrics", desc: "Karaoke highlights the current line" }
    : { label: "Plain lyrics", desc: "Shown without timing" };

  const startSinging = () =>
    navigate(`/sing/${trackId}`, { state: { ...state, savedSong } });

  return (
    <div className="bg-[#0a0a0f] w-full min-h-screen text-white relative overflow-hidden">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[55vh]" style={{ background: "radial-gradient(50% 60% at 50% 0%, rgba(56,189,248,0.1), transparent 70%)" }} />

      <div className="relative z-10">
        <Navbar />
      </div>

      <main className="relative z-10 max-w-2xl mx-auto px-8 py-10">
        {/* Hero */}
        <div className="flex items-center gap-6 mb-9">
          {albumCover ? (
            <img src={albumCover} alt="" className="w-28 h-28 rounded-2xl object-cover border border-white/10 shadow-2xl shadow-black/50" />
          ) : (
            <Vinyl className="w-28 h-28 rounded-2xl border border-white/10 shadow-2xl shadow-black/50" />
          )}
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.25em] text-sky-400/60 mb-2">In your library</p>
            <h1 className="text-3xl font-extrabold tracking-tight mb-1 truncate">{trackName}</h1>
            <p className="text-sm text-white/45 truncate">{artistName}</p>
          </div>
        </div>

        {/* Lyrics card — sync quality */}
        <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-5 mb-7">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-sky-500/12 flex items-center justify-center shrink-0" style={{ boxShadow: "0 0 22px rgba(56,189,248,0.14)" }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-sky-300">
                <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
              </svg>
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-white">{sync.label}</p>
              <p className="text-xs text-white/40 mt-0.5">{sync.desc}</p>
            </div>
          </div>
        </div>

        {/* Stats */}
        {takeCount > 0 && (
          <div className="grid grid-cols-3 gap-3 mb-7">
            <div className="px-5 py-3.5 rounded-xl bg-white/[0.03] border border-white/[0.06] text-center">
              <p className="text-2xl font-extrabold tabular-nums" style={{ color: getScoreColor(bestScore!) }}>{bestScore}</p>
              <p className="text-[9px] uppercase tracking-wider text-white/25 mt-0.5">Best Score</p>
            </div>
            <div className="px-5 py-3.5 rounded-xl bg-white/[0.03] border border-white/[0.06] text-center">
              <p className="text-2xl font-extrabold tabular-nums text-white/60">{takeCount}</p>
              <p className="text-[9px] uppercase tracking-wider text-white/25 mt-0.5">{takeCount === 1 ? "Take" : "Takes"}</p>
            </div>
            <div className="px-5 py-3.5 rounded-xl bg-white/[0.03] border border-white/[0.06] text-center">
              <p className="text-2xl font-extrabold tabular-nums text-white/60">{getGrade(bestScore!)}</p>
              <p className="text-[9px] uppercase tracking-wider text-white/25 mt-0.5">Best Grade</p>
            </div>
          </div>
        )}

        {/* Past takes */}
        <div className="mb-8">
          <p className="text-[10px] uppercase tracking-[0.2em] text-white/25 mb-3">Your Analyses</p>

          {takesLoading ? (
            <div className="flex items-center gap-2 py-2">
              <div className="w-4 h-4 border-2 border-sky-400 border-t-transparent rounded-full animate-spin" />
              <span className="text-xs text-white/30">Loading takes...</span>
            </div>
          ) : takes.length === 0 ? (
            <div className="rounded-xl border border-white/[0.06] bg-white/[0.015] px-4 py-6 text-center">
              <p className="text-sm text-white/40">No takes yet</p>
              <p className="text-xs text-white/20 mt-1">Sing it once to see your pitch, timing and stability breakdown here.</p>
            </div>
          ) : (
            <div className="space-y-1.5 max-h-72 overflow-y-auto">
              {takes.map((take) => (
                <div
                  key={take.id}
                  className="flex items-center gap-4 py-2.5 px-3 rounded-lg bg-white/[0.015] hover:bg-white/[0.04] transition-colors cursor-pointer group"
                  onClick={() => navigate(`/feedback/${trackId}`, { state: { takeId: take.id, songTitle: trackName, artistName, albumCover, savedSong } })}
                >
                  <span className="text-xs text-white/20 w-6 tabular-nums">#{take.id}</span>
                  <div className="flex-1 flex items-center gap-4">
                    <span className="text-xs font-bold tabular-nums" style={{ color: getScoreColor(take.pitch_score) }}>{Math.round(take.pitch_score)}</span>
                    <span className="text-[10px] text-white/25">Pitch</span>
                    <span className="text-xs font-bold tabular-nums" style={{ color: getScoreColor(take.stability_score) }}>{Math.round(take.stability_score)}</span>
                    <span className="text-[10px] text-white/25">Steady</span>
                    <span className="text-xs font-bold tabular-nums" style={{ color: getScoreColor(take.timing_score) }}>{Math.round(take.timing_score)}</span>
                    <span className="text-[10px] text-white/25">Timing</span>
                  </div>
                  <span className="text-xs font-extrabold tabular-nums" style={{ color: getScoreColor(take.overall_score) }}>{Math.round(take.overall_score)}</span>
                  <svg className="w-3.5 h-3.5 text-white/0 group-hover:text-white/40 transition-colors" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 18l6-6-6-6" /></svg>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Sing */}
        <button
          onClick={startSinging}
          className="w-full py-4 rounded-2xl text-lg font-bold bg-sky-500/10 border border-sky-500/25 text-sky-100 hover:bg-sky-500/20 hover:border-sky-400/40 transition-all duration-200 hover:scale-[1.01] active:scale-[0.99] flex items-center justify-center gap-2.5"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" className="text-sky-300">
            <path d="M8 5v14l11-7z" />
          </svg>
          {takeCount > 0 ? "Sing Again" : "Start Singing"}
        </button>
      </main>
    </div>
  );
};

export default SongDetail;
