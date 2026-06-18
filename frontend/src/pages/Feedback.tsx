import { useState, useEffect } from "react";
import { useNavigate, useLocation, useParams } from "react-router-dom";
import { getTake, type SavedSong } from "../services/api";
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
  takeId?: number;
}

const getScoreColor = (score: number) => {
  if (score >= 80) return "#4ade80";
  if (score >= 60) return "#facc15";
  if (score >= 40) return "#fb923c";
  return "#f87171";
};

const getBarColor = (score: number) => {
  if (score >= 80) return "#22c55e";
  if (score >= 60) return "#eab308";
  if (score >= 40) return "#f97316";
  return "#ef4444";
};

const getGrade = (score: number): { letter: string; glow: string; bg: string } => {
  if (score >= 95) return { letter: "S", glow: "#38bdf8", bg: "rgba(56,189,248,0.08)" };
  if (score >= 85) return { letter: "A", glow: "#4ade80", bg: "rgba(74,222,128,0.06)" };
  if (score >= 70) return { letter: "B", glow: "#facc15", bg: "rgba(250,204,21,0.06)" };
  if (score >= 50) return { letter: "C", glow: "#fb923c", bg: "rgba(249,115,22,0.06)" };
  return { letter: "D", glow: "#f87171", bg: "rgba(248,113,113,0.06)" };
};

const ProblemIcon = ({ type }: { type: string }) => {
  if (type === "pitch") return <span className="text-red-400 text-sm">&#9839;</span>;
  if (type === "timing") return <span className="text-yellow-400 text-sm">&#9201;</span>;
  if (type === "stability") return <span className="text-orange-400 text-sm">&#8776;</span>;
  return <span className="text-blue-400 text-sm">&#8226;</span>;
};

function useAnimatedValue(target: number, duration: number, delay: number): number {
  const [value, setValue] = useState(0);
  useEffect(() => {
    let startTime: number | null = null;
    let raf: number;
    const startVal = 0;
    const animate = (ts: number) => {
      if (startTime === null) startTime = ts;
      const elapsed = ts - startTime;
      if (elapsed < delay) { raf = requestAnimationFrame(animate); return; }
      const progress = Math.min((elapsed - delay) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setValue(Math.round(startVal + (target - startVal) * eased));
      if (progress < 1) raf = requestAnimationFrame(animate);
    };
    raf = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(raf);
  }, [target, duration, delay]);
  return value;
}

function AnimatedBar({ value, delay }: { value: number; delay: number }) {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => setWidth(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return (
    <div
      className="h-1.5 rounded-full transition-all duration-1000 ease-out"
      style={{ width: `${width}%`, backgroundColor: getBarColor(value) }}
    />
  );
}

const Feedback = () => {
  const { trackId } = useParams<{ trackId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state as LocationState) || {};

  const [loadedTake, setLoadedTake] = useState<TakeScore | null>(null);
  const [loading, setLoading] = useState(false);

  const songTitle = state.songTitle || "Unknown Song";
  const artistName = state.artistName || "Unknown Artist";
  const albumCover = state.albumCover;
  const duration = state.duration || 0;

  const emptyTake: TakeScore = { pitch_score: 0, stability_score: 0, timing_score: 0, vibrato_pct: 0, breath_gaps: 0, overall_score: 0, problem_spots: [], segment_scores: [] };
  const rawTake = state.takeScore && typeof state.takeScore.overall_score === "number" ? state.takeScore : null;
  const takeScore: TakeScore = loadedTake || rawTake || emptyTake;
  const problemSpots = Array.isArray(takeScore.problem_spots) ? takeScore.problem_spots : [];
  const segmentScores = Array.isArray(takeScore.segment_scores) ? takeScore.segment_scores : [];

  useEffect(() => {
    if (state.takeId && !state.takeScore && !loadedTake) {
      setLoading(true);
      getTake(state.takeId!)
        .then(data => {
          let parsedSpots: TakeScore["problem_spots"] = [];
          let parsedSegments: TakeScore["segment_scores"] = [];
          try {
            parsedSpots = typeof data.problem_spots === "string" ? JSON.parse(data.problem_spots) : data.problem_spots || [];
            if (typeof parsedSpots === "string") parsedSpots = JSON.parse(parsedSpots);
          } catch { parsedSpots = []; }
          try {
            parsedSegments = typeof data.segment_scores === "string" ? JSON.parse(data.segment_scores) : data.segment_scores || [];
            if (typeof parsedSegments === "string") parsedSegments = JSON.parse(parsedSegments);
          } catch { parsedSegments = []; }
          const ts: TakeScore = {
            pitch_score: data.pitch_score ?? 0,
            stability_score: data.stability_score ?? 0,
            timing_score: data.timing_score ?? 0,
            vibrato_pct: data.vibrato_pct ?? 0,
            breath_gaps: data.breath_gaps ?? 0,
            overall_score: data.overall_score ?? 0,
            problem_spots: parsedSpots,
            segment_scores: parsedSegments,
          };
          setLoadedTake(ts);
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    }
  }, [state.takeId, state.takeScore]);

  const overallScore = takeScore.overall_score;
  const grade = getGrade(overallScore);
  const animatedOverall = useAnimatedValue(overallScore, 1200, 300);
  const animatedPitch = useAnimatedValue(takeScore.pitch_score, 1000, 500);
  const animatedStability = useAnimatedValue(takeScore.stability_score, 1000, 600);
  const animatedTiming = useAnimatedValue(takeScore.timing_score, 1000, 700);
  const animatedVibrato = useAnimatedValue(Math.min(100, takeScore.vibrato_pct * 2), 1000, 800);

  const getTips = (): string[] => {
    const tips: string[] = [];
    if (takeScore.pitch_score < 60) {
      tips.push(`Pitch at ${takeScore.pitch_score}%. Hum the melody slowly before singing.`);
      tips.push("Record and compare against the original to spot drift.");
    } else if (takeScore.pitch_score < 80) {
      tips.push(`Pitch decent at ${takeScore.pitch_score}%. Focus on sections where you drifted.`);
    } else {
      tips.push(`Strong pitch at ${takeScore.pitch_score}%!`);
    }
    if (takeScore.stability_score < 50) tips.push("Pitch wavered on held notes. Practice sustaining a single tone.");
    if (takeScore.timing_score < 50) tips.push("Timing off in some sections. Try at reduced speed.");
    if (takeScore.vibrato_pct < 10) tips.push("Add gentle vibrato on long held notes.");
    if (takeScore.breath_gaps > 3) tips.push("Several long pauses — work on breath support.");
    return tips;
  };

  const tips = getTips();

  if (loading) {
    return (
      <div className="bg-[#0a0a0f] w-full min-h-screen text-white flex items-center justify-center">
        <div className="flex items-center gap-3">
          <div className="w-5 h-5 border-2 border-sky-400 border-t-transparent rounded-full animate-spin" />
          <span className="text-white/40">Loading take...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[#0a0a0f] w-full min-h-screen text-white relative overflow-hidden">
      {/* Video background */}
      <video
        autoPlay
        loop
        muted
        playsInline
        className="absolute inset-0 w-full h-full object-cover opacity-[0.15]"
        style={{ filter: `blur(3px)` }}
      >
        <source src="/bg-video.mp4" type="video/mp4" />
      </video>
      <div className="absolute inset-0" style={{ background: `linear-gradient(135deg, ${grade.glow}22 0%, transparent 60%)` }} />
      <div className="absolute inset-0 bg-[#0a0a0f]/60" />
      <div className="absolute top-0 right-0 w-[600px] h-[600px] opacity-[0.12] rounded-full blur-[150px] pointer-events-none" style={{ background: grade.glow }} />
      <div className="absolute bottom-0 left-1/3 w-[400px] h-[400px] opacity-[0.06] rounded-full blur-[120px] pointer-events-none" style={{ background: "#818cf8" }} />
      {/* Content */}
      <div className="relative z-10">
      {/* Header */}
      <div className="flex items-center justify-between px-8 py-2.5 border-b border-white/[0.04]">
        <span className="text-base font-extrabold tracking-tight text-white/80">Musicathon</span>
      </div>

      <div className="flex flex-col lg:flex-row min-h-[calc(100vh-44px)]">
        {/* LEFT PANEL */}
        <div className="relative lg:w-[340px] flex-shrink-0 flex flex-col p-6 lg:p-8 lg:border-r border-white/5" style={{ background: `radial-gradient(ellipse at 30% 20%, ${grade.bg}, transparent 70%), linear-gradient(180deg, #080c18 0%, #0a0a0f 100%)` }}>
          {/* Glow behind grade */}
          <div className="absolute top-4 -left-4 w-64 h-64 rounded-full opacity-40 blur-3xl pointer-events-none" style={{ background: grade.glow }} />

          <div className="relative z-10 p-6 flex flex-col h-full">
            {/* Grade + Score */}
            <div className="flex items-baseline gap-5 mb-1">
              <span
                className="text-[120px] font-black leading-none"
                style={{ color: grade.glow, textShadow: `0 0 20px ${grade.glow}44, 0 2px 0 rgba(0,0,0,0.3)` }}
              >
                {grade.letter}
              </span>
              <div>
                <span className="text-5xl font-extrabold tabular-nums" style={{ color: getScoreColor(overallScore) }}>
                  {animatedOverall}
                </span>
                <span className="text-base text-white/25 ml-0.5">/100</span>
              </div>
            </div>
            <p className="text-[10px] uppercase tracking-[0.2em] text-white/25 mb-6">Overall Score</p>

            {/* Song Card */}
            <div className="flex items-center gap-3 mb-6 bg-white/[0.03] rounded-xl p-3 border border-white/[0.04]">
              {albumCover ? (
                <img src={albumCover} alt="" className="w-12 h-12 rounded-lg object-cover" />
              ) : (
                <div className="w-12 h-12 rounded-lg bg-white/5 flex items-center justify-center text-lg text-white/20">&#9835;</div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-white/80 truncate">{songTitle}</p>
                <p className="text-[11px] text-white/30 truncate">{artistName}</p>
                {duration > 0 && <p className="text-[10px] text-white/15">{Math.floor(duration / 60)}:{String(Math.floor(duration % 60)).padStart(2, "0")}</p>}
              </div>
            </div>

            {/* Stat Bars */}
            <div className="space-y-3 mb-6">
              {[
                { label: "Pitch Accuracy", value: animatedPitch, raw: takeScore.pitch_score },
                { label: "Steadiness", value: animatedStability, raw: takeScore.stability_score },
                { label: "Timing", value: animatedTiming, raw: takeScore.timing_score },
                { label: "Vibrato", value: animatedVibrato, raw: Math.min(100, takeScore.vibrato_pct * 2) },
              ].map((s) => (
                <div key={s.label} className="group">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[11px] text-white/40 group-hover:text-white/60 transition-colors">{s.label}</span>
                    <span className="text-xs font-bold tabular-nums" style={{ color: getScoreColor(s.raw) }}>{s.value}</span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-white/[0.04] overflow-hidden">
                    <AnimatedBar value={s.raw} delay={s.label === "Pitch Accuracy" ? 400 : s.label === "Steadiness" ? 500 : s.label === "Timing" ? 600 : 700} />
                  </div>
                </div>
              ))}
            </div>

            {/* Quick Stats */}
            <div className="grid grid-cols-2 gap-2 mb-6">
              <div className="rounded-xl bg-white/[0.03] border border-white/[0.04] px-3 py-2.5 text-center">
                <p className="text-xl font-bold tabular-nums text-white/70">{takeScore.breath_gaps}</p>
                <p className="text-[9px] uppercase tracking-wider text-white/20">Long Pauses</p>
              </div>
              <div className="rounded-xl bg-white/[0.03] border border-white/[0.04] px-3 py-2.5 text-center">
                <p className="text-xl font-bold tabular-nums text-white/70">{problemSpots.length}</p>
                <p className="text-[9px] uppercase tracking-wider text-white/20">Pitch Drifts</p>
              </div>
            </div>

            {/* Tips */}
            {tips.length > 0 && (
              <div className="flex-1 min-h-0 mb-4">
                <p className="text-[10px] uppercase tracking-[0.15em] text-white/30 mb-2">Practice Tips</p>
                <ul className="space-y-1.5 overflow-y-auto">
                  {tips.map((tip, i) => (
                    <li key={i} className="flex items-start gap-2 text-[11px] text-white/40 leading-relaxed">
                      <span className="flex-shrink-0 w-4 h-4 rounded bg-white/[0.04] flex items-center justify-center text-[9px] text-white/30 font-bold mt-0.5">
                        {i + 1}
                      </span>
                      {tip}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Actions */}
            <div className="flex items-center gap-2 mt-auto pt-4 border-t border-white/[0.04]">
              <button
                onClick={() => navigate(`/lobby/${trackId}`, {
                  state: { trackName: songTitle, artistName, albumName: state.albumName, albumCover: state.albumCover, hasSubtitles: state.hasSubtitles, hasRichsync: state.hasRichsync, savedSong: state.savedSong },
                })}
                className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-center transition-all duration-200 hover:scale-[1.02] active:scale-[0.98]"
                style={{ background: `linear-gradient(135deg, ${grade.glow}33, ${grade.glow}11)`, boxShadow: `0 0 20px ${grade.glow}15` }}
              >
                Try Again
              </button>
              <button
                onClick={() => navigate("/menu")}
                className="flex-1 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.07] border border-white/[0.06] text-sm font-semibold text-center text-white/50 transition-colors"
              >
                Menu
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT PANEL */}
        <div className="flex-1 p-6 lg:p-8">
          {/* Line-by-Line */}
          {segmentScores.length > 0 && (
            <div className="mb-8">
              <p className="text-[10px] uppercase tracking-[0.2em] text-white/25 mb-4">Line-by-Line Breakdown</p>
              <div className="space-y-1">
                {segmentScores.map((seg, i) => (
                  <div
                    key={i}
                    className="flex items-center gap-4 py-2.5 px-4 rounded-xl hover:bg-white/[0.03] transition-colors group"
                    style={{ animationDelay: `${i * 30}ms` }}
                  >
                    <p className="text-xs text-white/50 w-[180px] truncate shrink-0 group-hover:text-white/70 transition-colors">{seg.text}</p>
                    <div className="flex-1 flex items-center gap-5">
                      <div className="flex-1">
                        <div className="flex items-center justify-between mb-0.5">
                          <span className="text-[9px] text-white/25">Pitch</span>
                          <span className="text-[11px] font-bold tabular-nums" style={{ color: getScoreColor(seg.pitch_score) }}>{Math.round(seg.pitch_score)}</span>
                        </div>
                        <div className="w-full h-1 rounded-full bg-white/[0.04]">
                          <div className="h-full rounded-full transition-all duration-700" style={{ width: `${seg.pitch_score}%`, backgroundColor: getBarColor(seg.pitch_score) }} />
                        </div>
                      </div>
                      <div className="flex-1">
                        <div className="flex items-center justify-between mb-0.5">
                          <span className="text-[9px] text-white/25">Steadiness</span>
                          <span className="text-[11px] font-bold tabular-nums" style={{ color: getScoreColor(seg.stability_score) }}>{Math.round(seg.stability_score)}</span>
                        </div>
                        <div className="w-full h-1 rounded-full bg-white/[0.04]">
                          <div className="h-full rounded-full transition-all duration-700" style={{ width: `${seg.stability_score}%`, backgroundColor: getBarColor(seg.stability_score) }} />
                        </div>
                      </div>
                      <div className="flex-1">
                        <div className="flex items-center justify-between mb-0.5">
                          <span className="text-[9px] text-white/25">Timing</span>
                          <span className="text-[11px] font-bold tabular-nums" style={{ color: getScoreColor(seg.timing_score) }}>{Math.round(seg.timing_score)}</span>
                        </div>
                        <div className="w-full h-1 rounded-full bg-white/[0.04]">
                          <div className="h-full rounded-full transition-all duration-700" style={{ width: `${seg.timing_score}%`, backgroundColor: getBarColor(seg.timing_score) }} />
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-5 mt-2 px-4">
                <span className="text-[9px] text-white/15">Pitch = note accuracy</span>
                <span className="text-[9px] text-white/15">Steadiness = pitch stability</span>
                <span className="text-[9px] text-white/15">Timing = hit notes on time</span>
              </div>
            </div>
          )}

          {/* Problem Spots */}
          {problemSpots.length > 0 && (
            <div className="mb-8">
              <p className="text-[10px] uppercase tracking-[0.2em] text-white/25 mb-4">Problem Spots</p>
              <div className="space-y-1.5">
                {problemSpots.map((spot, i) => (
                  <div key={i} className="flex items-center gap-3 py-2 px-4 rounded-xl bg-white/[0.015] hover:bg-white/[0.03] transition-colors">
                    <ProblemIcon type={spot.type} />
                    <span className="text-[11px] font-mono text-white/50 tabular-nums w-10">{formatTime(spot.time)}</span>
                    <span className="text-[11px] text-white/40 flex-1">{spot.detail}</span>
                    {spot.segment_text && (
                      <span className="text-[10px] text-white/20 truncate max-w-[120px]">&ldquo;{spot.segment_text.slice(0, 25)}&rdquo;</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Empty state */}
          {segmentScores.length === 0 && (
            <div className="flex flex-col items-center justify-center h-full text-center opacity-40">
              <p className="text-lg font-bold mb-2">No Data</p>
              <p className="text-xs text-white/40">Start the mic before singing to capture pitch data.</p>
            </div>
          )}
        </div>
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