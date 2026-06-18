import { useEffect, useState } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import Navbar from "../components/Navbar";
import { listTakes, type SavedSong } from "../services/api";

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

const SongLobby = () => {
  const { trackId } = useParams<{ trackId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state as LocationState) || {};

  const trackName = state.trackName || "Unknown Song";
  const artistName = state.artistName || "Unknown Artist";
  const albumCover = state.albumCover;
  const savedSong = state.savedSong;

  const [takes, setTakes] = useState<TakeData[]>([]);
  const [takesLoading, setTakesLoading] = useState(true);
  const [audioMode, setAudioMode] = useState<"full" | "instrumental">("full");

  useEffect(() => {
    if (!trackId) return;
    let cancelled = false;
    listTakes(parseInt(trackId, 10))
      .then(data => { if (!cancelled) setTakes(data as TakeData[]); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setTakesLoading(false); });
    return () => { cancelled = true; };
  }, [trackId]);

  const hasInstrumental = !!(savedSong?.no_vocals_url);
  const bestScore = takes.length > 0 ? Math.max(...takes.map(t => t.overall_score)) : null;
  const takeCount = takes.length;

  const handleStart = () => {
    navigate(`/sing/${trackId}`, {
      state: {
        ...state,
        audioMode,
      },
    });
  };

  return (
    <div className="bg-[#0a0a0f] w-full min-h-screen text-white relative overflow-hidden">
      {/* Header */}
      <div className="relative z-10">
        <Navbar />
      </div>

      <div className="relative z-10 max-w-2xl mx-auto px-8 py-10">
        {/* Song Card */}
        <div className="flex items-center gap-5 mb-8">
          {albumCover ? (
            <img src={albumCover} alt="" className="w-24 h-24 rounded-2xl object-cover border border-white/10 shadow-2xl" />
          ) : (
            <div className="w-24 h-24 rounded-2xl bg-gradient-to-br from-sky-500/10 to-purple-500/10 border border-white/5 flex items-center justify-center text-3xl text-white/20">&#9835;</div>
          )}
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight mb-1">{trackName}</h1>
            <p className="text-sm text-white/40">{artistName}</p>
            <div className="flex items-center gap-2 mt-2">
              {savedSong?.has_richsync ? (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-400 border border-sky-500/20">Word Synced</span>
              ) : savedSong?.has_subtitles ? (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-yellow-500/10 text-yellow-400 border border-yellow-500/20">Line Synced</span>
              ) : null}
              {savedSong?.lead_vocals_url && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-400 border border-purple-500/20">Vocals Separated</span>
              )}
            </div>
          </div>
        </div>

        {/* Stats */}
        {takeCount > 0 && (
          <div className="flex items-center gap-4 mb-8">
            <div className="px-5 py-3 rounded-xl bg-white/[0.03] border border-white/[0.06] text-center">
              <p className="text-2xl font-extrabold tabular-nums" style={{ color: getScoreColor(bestScore!) }}>{bestScore}</p>
              <p className="text-[9px] uppercase tracking-wider text-white/25 mt-0.5">Best Score</p>
            </div>
            <div className="px-5 py-3 rounded-xl bg-white/[0.03] border border-white/[0.06] text-center">
              <p className="text-2xl font-extrabold tabular-nums text-white/60">{takeCount}</p>
              <p className="text-[9px] uppercase tracking-wider text-white/25 mt-0.5">{takeCount === 1 ? "Take" : "Takes"}</p>
            </div>
            <div className="px-5 py-3 rounded-xl bg-white/[0.03] border border-white/[0.06] text-center">
              <p className="text-2xl font-extrabolds tabular-nums text-white/60">{getGrade(bestScore!)}</p>
              <p className="text-[9px] uppercase tracking-wider text-white/25 mt-0.5">Best Grade</p>
            </div>
          </div>
        )}

        {/* Past Takes */}
        {takes.length > 0 && (
          <div className="mb-8">
            <p className="text-[10px] uppercase tracking-[0.2em] text-white/25 mb-3">Past Takes</p>
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {takes.map((take) => (
                <div key={take.id} className="flex items-center gap-4 py-2 px-3 rounded-lg bg-white/[0.015] hover:bg-white/[0.03] transition-colors cursor-pointer group" onClick={() => navigate(`/feedback/${trackId}`, { state: { takeId: take.id, songTitle: trackName, artistName, albumCover, savedSong } })}>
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
          </div>
        )}

        {takesLoading && (
          <div className="mb-8">
            <div className="flex items-center gap-2">
              <div className="w-4 h-4 border-2 border-sky-400 border-t-transparent rounded-full animate-spin" />
              <span className="text-xs text-white/30">Loading takes...</span>
            </div>
          </div>
        )}

        {/* Audio Mode */}
        <div className="mb-8">
          <p className="text-[10px] uppercase tracking-[0.2em] text-white/25 mb-3">Audio Mode</p>
          <div className="flex gap-2">
            <button
              onClick={() => setAudioMode("full")}
              className={`flex-1 py-3 rounded-xl text-sm font-semibold transition-all duration-200 ${
                audioMode === "full"
                  ? "bg-sky-500/10 text-sky-300 border border-sky-500/20"
                  : "bg-white/[0.02] text-white/40 hover:bg-white/[0.05] border border-white/[0.06]"
              }`}
            >
               Full Mix
            </button>
            <button
              onClick={() => setAudioMode("instrumental")}
              disabled={!hasInstrumental}
              className={`flex-1 py-3 rounded-xl text-sm font-semibold transition-all duration-200 ${
                audioMode === "instrumental"
                  ? "bg-sky-500/10 text-sky-300 border border-sky-500/20"
                  : hasInstrumental
                    ? "bg-white/[0.02] text-white/40 hover:bg-white/[0.05] border border-white/[0.06]"
                    : "bg-white/[0.02] text-white/15 border border-white/[0.04] cursor-not-allowed"
              }`}
            >
               Instrumental
              {!hasInstrumental && <span className="text-[9px] ml-1 opacity-50">(no track)</span>}
            </button>
          </div>
        </div>

        {/* Start Button */}
        <button
          onClick={handleStart}
          className="w-full py-4 rounded-2xl text-lg font-bold bg-sky-500/10 border border-sky-500/20 text-sky-200 hover:bg-sky-500/15 transition-all duration-200 hover:scale-[1.01] active:scale-[0.99]"
        >
          Start Singing
        </button>

        {!savedSong?.audio_url && (
          <p className="text-[10px] text-white/20 text-center mt-3">You'll need to upload an MP3 file before singing</p>
        )}
      </div>
    </div>
  );
};

export default SongLobby;