import { useNavigate, useLocation, useParams } from "react-router-dom";
import type { SavedSong } from "../services/api";
import type { NoteEvent } from "../utils/music";
import type { TakeScore } from "../utils/scoreTake";

interface PitchRecord {
  note: string;
  start: number;
  end: number;
  cents_off: number;
  vibrato: boolean;
}

interface LocationState {
  songTitle?: string;
  artistName?: string;
  albumName?: string;
  albumCover?: string;
  hasSubtitles?: boolean;
  hasRichsync?: boolean;
  savedSong?: SavedSong;
  pitchRecords?: PitchRecord[];
  duration?: number;
  targetNotes?: NoteEvent[];
  takeScore?: TakeScore;
}

const getScoreColor = (score: number) => {
  if (score >= 80) return "text-green-400";
  if (score >= 60) return "text-yellow-400";
  if (score >= 40) return "text-orange-400";
  return "text-red-400";
};

const getBarColor = (score: number) => {
  if (score >= 80) return "bg-green-500";
  if (score >= 60) return "bg-yellow-500";
  if (score >= 40) return "bg-orange-500";
  return "bg-red-500";
};

const getBarBgColor = (score: number) => {
  if (score >= 80) return "bg-green-500/10";
  if (score >= 60) return "bg-yellow-500/10";
  if (score >= 40) return "bg-orange-500/10";
  return "bg-red-500/10";
};

const getGrade = (score: number): { letter: string; color: string } => {
  if (score >= 95) return { letter: "S", color: "text-sky-400" };
  if (score >= 85) return { letter: "A", color: "text-green-400" };
  if (score >= 70) return { letter: "B", color: "text-yellow-400" };
  if (score >= 50) return { letter: "C", color: "text-orange-400" };
  return { letter: "D", color: "text-red-400" };
};

const ProblemIcon = ({ type }: { type: string }) => {
  if (type === "pitch") return <span className="text-red-400 text-sm">&#9839;</span>;
  if (type === "timing") return <span className="text-yellow-400 text-sm">&#9201;</span>;
  if (type === "stability") return <span className="text-orange-400 text-sm">&#8776;</span>;
  return <span className="text-blue-400 text-sm">&#8226;</span>;
};

const Feedback = () => {
  const { trackId } = useParams<{ trackId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state as LocationState) || {};

  const songTitle = state.songTitle || "Unknown Song";
  const artistName = state.artistName || "Unknown Artist";
  const albumCover = state.albumCover;
  const duration = state.duration || 0;
  const takeScore: TakeScore = state.takeScore || {
    pitch_score: 0,
    stability_score: 0,
    timing_score: 0,
    vibrato_pct: 0,
    breath_gaps: 0,
    overall_score: 0,
    problem_spots: [],
    segment_scores: [],
  };

  const overallScore = takeScore.overall_score;
  const grade = getGrade(overallScore);

  const getTips = (): string[] => {
    const tips: string[] = [];
    if (takeScore.pitch_score < 60) {
      tips.push(`Pitch accuracy at ${takeScore.pitch_score}%. Hum the melody slowly before singing to internalize each note.`);
      tips.push("Record and compare against the original — spot where you drift sharp or flat.");
    } else if (takeScore.pitch_score < 80) {
      tips.push(`Pitch was decent at ${takeScore.pitch_score}%. Practice the sections where you drifted most.`);
    } else {
      tips.push(`Strong pitch at ${takeScore.pitch_score}%! Keep it up.`);
    }
    if (takeScore.stability_score < 50) {
      tips.push("Pitch wavered on held notes. Practice sustaining a single tone steadily.");
    }
    if (takeScore.timing_score < 50) {
      tips.push("Timing was off in some sections. Practice at reduced speed to nail entrances.");
    }
    if (takeScore.vibrato_pct < 10) {
      tips.push("Try adding gentle vibrato on long held notes for expressiveness.");
    }
    if (takeScore.breath_gaps > 3) {
      tips.push("Several long pauses between phrases — work on breath support.");
    }
    return tips;
  };

  const tips = getTips();

  return (
    <div className="bg-black w-full min-h-screen text-white">
      <div className="flex items-center justify-between px-8 py-3 border-b border-white/5">
        <span className="text-lg font-extrabold tracking-tight text-white/90">Musicathon</span>
      </div>

      <div className="flex min-h-[calc(100vh-52px)]">
        {/* LEFT PANEL — Score + Song Info + Stats */}
        <div
          className="w-[380px] flex-shrink-0 flex flex-col p-8 border-r border-white/5"
          style={{ background: "linear-gradient(180deg, #02122b 0%, #0a1a3a 50%, #000 100%)" }}
        >
          {/* Grade + Score */}
          <div className="flex items-center gap-5 mb-6">
            <div className={`text-7xl font-black ${grade.color} leading-none`}>
              {grade.letter}
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.2em] text-white/40 mb-0.5">Overall</p>
              <p className={`text-4xl font-extrabold tabular-nums leading-none ${getScoreColor(overallScore)}`}>
                {Math.round(overallScore)}
              </p>
              <p className="text-[10px] text-white/30 mt-0.5">out of 100</p>
            </div>
          </div>

          {/* Song Info */}
          <div className="flex items-center gap-3 mb-6">
            {albumCover ? (
              <img src={albumCover} alt="" className="w-14 h-14 rounded-lg object-cover border border-white/10" />
            ) : (
              <div className="w-14 h-14 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-xl text-white/30">&#9835;</div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-white/90 truncate">{songTitle}</p>
              <p className="text-xs text-white/40 truncate">{artistName}</p>
              {duration > 0 && (
                <p className="text-[10px] text-white/25 mt-0.5">{Math.floor(duration / 60)}:{String(Math.floor(duration % 60)).padStart(2, "0")}</p>
              )}
            </div>
          </div>

          {/* Stat Bars */}
          <div className="space-y-3 mb-6">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs text-white/50">Pitch Accuracy</span>
                <span className={`text-xs font-bold tabular-nums ${getScoreColor(takeScore.pitch_score)}`}>{Math.round(takeScore.pitch_score)}</span>
              </div>
              <div className={`w-full h-1.5 rounded-full overflow-hidden ${getBarBgColor(takeScore.pitch_score)}`}>
                <div className={`h-full rounded-full transition-all duration-700 ${getBarColor(takeScore.pitch_score)}`} style={{ width: `${takeScore.pitch_score}%` }} />
              </div>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs text-white/50">Steadiness</span>
                <span className={`text-xs font-bold tabular-nums ${getScoreColor(takeScore.stability_score)}`}>{Math.round(takeScore.stability_score)}</span>
              </div>
              <div className={`w-full h-1.5 rounded-full overflow-hidden ${getBarBgColor(takeScore.stability_score)}`}>
                <div className={`h-full rounded-full transition-all duration-700 ${getBarColor(takeScore.stability_score)}`} style={{ width: `${takeScore.stability_score}%` }} />
              </div>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs text-white/50">Timing</span>
                <span className={`text-xs font-bold tabular-nums ${getScoreColor(takeScore.timing_score)}`}>{Math.round(takeScore.timing_score)}</span>
              </div>
              <div className={`w-full h-1.5 rounded-full overflow-hidden ${getBarBgColor(takeScore.timing_score)}`}>
                <div className={`h-full rounded-full transition-all duration-700 ${getBarColor(takeScore.timing_score)}`} style={{ width: `${takeScore.timing_score}%` }} />
              </div>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs text-white/50">Vibrato</span>
                <span className={`text-xs font-bold tabular-nums ${getScoreColor(Math.min(100, takeScore.vibrato_pct * 2))}`}>{Math.round(takeScore.vibrato_pct)}%</span>
              </div>
              <div className={`w-full h-1.5 rounded-full overflow-hidden ${getBarBgColor(Math.min(100, takeScore.vibrato_pct * 2))}`}>
                <div className={`h-full rounded-full transition-all duration-700 ${getBarColor(Math.min(100, takeScore.vibrato_pct * 2))}`} style={{ width: `${Math.min(100, takeScore.vibrato_pct * 2)}%` }} />
              </div>
            </div>
          </div>

          {/* Quick Stats */}
          <div className="grid grid-cols-2 gap-2 mb-6">
            <div className="rounded-lg bg-white/[0.03] border border-white/5 px-3 py-2 text-center">
              <p className="text-lg font-bold tabular-nums text-white/80">{takeScore.breath_gaps}</p>
              <p className="text-[10px] text-white/30">Breath Gaps</p>
            </div>
            <div className="rounded-lg bg-white/[0.03] border border-white/5 px-3 py-2 text-center">
              <p className="text-lg font-bold tabular-nums text-white/80">{takeScore.problem_spots.length}</p>
              <p className="text-[10px] text-white/30">Problem Spots</p>
            </div>
          </div>

          {/* Tips */}
          {tips.length > 0 && (
            <div className="flex-1 min-h-0">
              <p className="text-xs font-semibold text-white/50 mb-2 uppercase tracking-wider">Practice Tips</p>
              <ul className="space-y-1.5 overflow-y-auto">
                {tips.map((tip, i) => (
                  <li key={i} className="flex items-start gap-2 text-xs text-white/50">
                    <span className="flex-shrink-0 w-4 h-4 rounded bg-sky-500/10 flex items-center justify-center text-[10px] text-sky-400 font-bold">
                      {i + 1}
                    </span>
                    <span className="leading-relaxed">{tip}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center gap-2 mt-6 pt-4 border-t border-white/5">
            <button
              onClick={() => navigate(`/sing/${trackId}`, {
                state: { trackName: songTitle, artistName, albumName: state.albumName, albumCover: state.albumCover, hasSubtitles: state.hasSubtitles, hasRichsync: state.hasRichsync, savedSong: state.savedSong },
              })}
              className="flex-1 py-2.5 rounded-full bg-sky-600 hover:bg-sky-500 text-sm font-semibold text-center transition-colors"
            >
              Try Again
            </button>
            <button
              onClick={() => navigate("/menu")}
              className="flex-1 py-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-sm font-semibold text-center transition-colors"
            >
              Menu
            </button>
          </div>
        </div>

        {/* RIGHT PANEL — Breakdown + Problem Spots */}
        <div className="flex-1 p-8 overflow-y-auto">
          {/* Line-by-Line Breakdown */}
          {takeScore.segment_scores.length > 0 && (
            <div className="mb-6">
              <p className="text-sm font-semibold text-white/60 mb-3 uppercase tracking-wider">Line-by-Line</p>
              <div className="space-y-1.5">
                {takeScore.segment_scores.map((seg, i) => (
                  <div key={i} className="flex items-center gap-4 py-2 px-4 rounded-lg bg-white/[0.02] hover:bg-white/[0.04] transition-colors">
                    <p className="text-xs text-white/60 w-[200px] truncate shrink-0">{seg.text}</p>
                    <div className="flex-1 flex items-center gap-5">
                      <div className="flex-1">
                        <div className="flex items-center justify-between mb-0.5">
                          <span className="text-[10px] text-white/30">Pitch</span>
                          <span className={`text-[11px] font-bold tabular-nums ${getScoreColor(seg.pitch_score)}`}>{Math.round(seg.pitch_score)}</span>
                        </div>
                        <div className="w-full h-1 rounded-full bg-white/5">
                          <div className={`h-full rounded-full ${getBarColor(seg.pitch_score)}`} style={{ width: `${seg.pitch_score}%` }} />
                        </div>
                      </div>
                      <div className="flex-1">
                        <div className="flex items-center justify-between mb-0.5">
                          <span className="text-[10px] text-white/30">Steadiness</span>
                          <span className={`text-[11px] font-bold tabular-nums ${getScoreColor(seg.stability_score)}`}>{Math.round(seg.stability_score)}</span>
                        </div>
                        <div className="w-full h-1 rounded-full bg-white/5">
                          <div className={`h-full rounded-full ${getBarColor(seg.stability_score)}`} style={{ width: `${seg.stability_score}%` }} />
                        </div>
                      </div>
                      <div className="flex-1">
                        <div className="flex items-center justify-between mb-0.5">
                          <span className="text-[10px] text-white/30">Timing</span>
                          <span className={`text-[11px] font-bold tabular-nums ${getScoreColor(seg.timing_score)}`}>{Math.round(seg.timing_score)}</span>
                        </div>
                        <div className="w-full h-1 rounded-full bg-white/5">
                          <div className={`h-full rounded-full ${getBarColor(seg.timing_score)}`} style={{ width: `${seg.timing_score}%` }} />
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-5 mt-2 px-4">
                <span className="text-[10px] text-white/25">Pitch = note accuracy</span>
                <span className="text-[10px] text-white/25">Steadiness = pitch stability</span>
                <span className="text-[10px] text-white/25">Timing = hit notes on time</span>
              </div>
            </div>
          )}

          {/* Problem Spots */}
          {takeScore.problem_spots.length > 0 && (
            <div className="mb-6">
              <p className="text-sm font-semibold text-white/60 mb-3 uppercase tracking-wider">Problem Spots</p>
              <div className="space-y-2">
                {takeScore.problem_spots.map((spot, i) => (
                  <div key={i} className="flex items-center gap-3 py-2 px-4 rounded-lg bg-white/[0.02]">
                    <ProblemIcon type={spot.type} />
                    <span className="text-xs font-mono text-white/60 tabular-nums">{formatTime(spot.time)}</span>
                    <span className="text-xs text-white/40">—</span>
                    <span className="text-xs text-white/50 flex-1">{spot.detail}</span>
                    {spot.segment_text && (
                      <span className="text-[10px] text-white/25 truncate max-w-[140px]">&ldquo;{spot.segment_text.slice(0, 30)}&rdquo;</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Summary (fallback if no segments) */}
          {takeScore.segment_scores.length === 0 && (
            <div className="rounded-xl border border-white/5 bg-white/[0.02] p-6 text-center">
              <p className="text-white/40 text-sm">No detailed breakdown available for this take.</p>
              <p className="text-white/25 text-xs mt-1">Make sure to start the mic before singing to capture pitch data.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds)) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export default Feedback;