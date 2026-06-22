import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import Navbar from "../components/Navbar";
import PitchReplayLane, { type LaneMarker } from "../components/PitchReplayLane";
import Vinyl from "../components/Vinyl";
import { useNavigate, useLocation, useParams } from "react-router-dom";
import { getTake, listTakes, getCoachVoiceFeedback, mediaUrl, type SavedSong, type TakeData } from "../services/api";
import { centsDescriptor, type NoteEvent } from "../utils/music";
import type { TakeScore, ProblemSpot } from "../utils/scoreTake";
import { getHighlights, getPitchTendency, getRangeCoverage, getProgressDelta } from "../utils/feedbackInsights";
import { buildCoachInput, getCoachSummary, type CoachSummary } from "../utils/coachVoice";

interface PitchRecord {
  note: string;
  start: number;
  end: number;
  cents_off: number;
  vibrato: boolean;
}

interface CentsHistoryPoint {
  time: number;
  centsOff: number;
  note: string;
  targetNote: string;
}

interface LocationState {
  songTitle?: string;
  artistName?: string;
  albumName?: string;
  albumCover?: string;
  hasSubtitles?: boolean;
  hasRichsync?: boolean;
  savedSong?: SavedSong;
  audioSource?: string;
  micRecordingUrl?: string;
  pitchRecords?: PitchRecord[];
  centsHistory?: CentsHistoryPoint[];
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
  if (score >= 95) return { letter: "S", glow: "#38bdf8", bg: "rgba(56,189,248,0.15)" };
  if (score >= 85) return { letter: "A", glow: "#4ade80", bg: "rgba(74,222,128,0.12)" };
  if (score >= 70) return { letter: "B", glow: "#facc15", bg: "rgba(250,204,21,0.12)" };
  if (score >= 50) return { letter: "C", glow: "#fb923c", bg: "rgba(249,115,22,0.12)" };
  return { letter: "D", glow: "#f87171", bg: "rgba(248,113,113,0.12)" };
};

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds)) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

const ProblemIcon = ({ type }: { type: string }) => {
  if (type === "pitch") return <span className="text-red-400 text-sm">&#9839;</span>;
  if (type === "timing") return <span className="text-yellow-400 text-sm">&#9201;</span>;
  if (type === "stability") return <span className="text-orange-400 text-sm">&#8776;</span>;
  if (type === "breath") return <span className="text-sky-300 text-sm">&#8769;</span>;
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
  const [loadError, setLoadError] = useState(false);
  const [loadedMicUrl, setLoadedMicUrl] = useState("");
  const [loadedCentsHistory, setLoadedCentsHistory] = useState<CentsHistoryPoint[]>([]);
  const [loadedTargetNotes, setLoadedTargetNotes] = useState<NoteEvent[]>([]);
  const [allTakes, setAllTakes] = useState<TakeData[]>([]);
  const [coach, setCoach] = useState<CoachSummary | null>(null);
  const [coachLoading, setCoachLoading] = useState(false);
  const [openLine, setOpenLine] = useState<number | null>(null);

  // Coach voice — ElevenLabs reads the coach's notes aloud
  const [coachAudioUrl, setCoachAudioUrl] = useState("");
  const [coachVoiceLoading, setCoachVoiceLoading] = useState(false);
  const [coachVoicePlaying, setCoachVoicePlaying] = useState(false);
  const coachVoiceRef = useRef<HTMLAudioElement | null>(null);

  // Replay engine (single shared audio element + rAF)
  const [replay, setReplay] = useState<{ key: string; start: number; end: number } | null>(null);
  const [playheadTime, setPlayheadTime] = useState(0);
  const [replaySource, setReplaySource] = useState<"mic" | "original">("mic");
  const replayAudioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);

  const songTitle = state.songTitle || "Unknown Song";
  const artistName = state.artistName || "Unknown Artist";
  const albumCover = state.albumCover;
  const duration = state.duration || 0;
  const audioSource = state.audioSource || state.savedSong?.audio_url;
  const micRecordingUrl = state.micRecordingUrl || loadedMicUrl;
  const centsHistory = state.centsHistory || loadedCentsHistory;
  const targetNotes = state.targetNotes || loadedTargetNotes;
  const emptyTake: TakeScore = { pitch_score: 0, stability_score: 0, timing_score: 0, vibrato_pct: 0, breath_gaps: 0, overall_score: 0, problem_spots: [], segment_scores: [] };
  const rawTake = state.takeScore && typeof state.takeScore.overall_score === "number" ? state.takeScore : null;
  const takeScore: TakeScore = loadedTake || rawTake || emptyTake;
  const problemSpots = Array.isArray(takeScore.problem_spots) ? takeScore.problem_spots : [];
  const segmentScores = Array.isArray(takeScore.segment_scores) ? takeScore.segment_scores : [];

  const problemsBySegment = useMemo(() => {
    const bySeg: ProblemSpot[][] = segmentScores.map(() => []);
    problemSpots.forEach((spot) => {
      for (let si = 0; si < segmentScores.length; si++) {
        const seg = segmentScores[si];
        if (spot.time >= seg.start - 0.5 && spot.time <= seg.end + 0.5) {
          bySeg[si].push(spot);
          break;
        }
      }
    });
    return bySeg;
  }, [segmentScores, problemSpots]);

  useEffect(() => {
    if (state.takeId && !state.takeScore && !loadedTake) {
      setLoading(true);
      getTake(state.takeId!)
        .then(data => {
          let parsedSpots: TakeScore["problem_spots"] = [];
          let parsedSegments: TakeScore["segment_scores"] = [];
          let parsedCents: CentsHistoryPoint[] = [];
          let parsedNotes: NoteEvent[] = [];
          try {
            parsedSpots = typeof data.problem_spots === "string" ? JSON.parse(data.problem_spots) : data.problem_spots || [];
            if (typeof parsedSpots === "string") parsedSpots = JSON.parse(parsedSpots);
          } catch { parsedSpots = []; }
          try {
            parsedSegments = typeof data.segment_scores === "string" ? JSON.parse(data.segment_scores) : data.segment_scores || [];
            if (typeof parsedSegments === "string") parsedSegments = JSON.parse(parsedSegments);
          } catch { parsedSegments = []; }
          try {
            parsedCents = typeof data.cents_history === "string" ? JSON.parse(data.cents_history) : [];
            if (typeof parsedCents === "string") parsedCents = JSON.parse(parsedCents);
          } catch { parsedCents = []; }
          try {
            parsedNotes = typeof data.target_notes === "string" ? JSON.parse(data.target_notes) : [];
            if (typeof parsedNotes === "string") parsedNotes = JSON.parse(parsedNotes);
          } catch { parsedNotes = []; }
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
          setLoadedMicUrl(data.mic_recording_url || "");
          setLoadedCentsHistory(parsedCents);
          setLoadedTargetNotes(parsedNotes);
        })
        .catch(() => { setLoadError(true); })
        .finally(() => setLoading(false));
    }
  }, [state.takeId, state.takeScore]);

  const overallScore = takeScore.overall_score;
  const grade = getGrade(overallScore);
  const animatedOverall = useAnimatedValue(overallScore, 1200, 300);
  const animatedPitch = useAnimatedValue(takeScore.pitch_score, 1000, 500);
  const animatedStability = useAnimatedValue(takeScore.stability_score, 1000, 600);
  const animatedTiming = useAnimatedValue(takeScore.timing_score, 1000, 700);

  const noMicData = takeScore.pitch_score === 0
    && takeScore.timing_score === 0
    && takeScore.stability_score === 0
    && problemSpots.length === 0
    && segmentScores.length === 0;

  // Default replay source: prefer mic if available
  useEffect(() => {
    if (!micRecordingUrl && audioSource) setReplaySource("original");
  }, [micRecordingUrl, audioSource]);

  const stopReplay = useCallback(() => {
    if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    const a = replayAudioRef.current;
    if (a) a.pause();
    setReplay(null);
  }, []);

  const startReplay = useCallback((key: string, start: number, end: number, sourcePref?: "mic" | "original") => {
    const a = replayAudioRef.current;
    if (!a) return;
    coachVoiceRef.current?.pause(); // don't overlap the song replay with the coach voice
    if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }

    let source = sourcePref ?? replaySource;
    if (source === "mic" && !micRecordingUrl) source = "original";
    if (source === "original" && !audioSource) source = "mic";
    const url = source === "mic" ? micRecordingUrl : audioSource;
    if (!url) return;

    if (a.getAttribute("data-src") !== url) {
      a.src = mediaUrl(url);
      a.setAttribute("data-src", url);
      a.load();
    }
    setReplay({ key, start, end });
    setPlayheadTime(start);

    const run = () => {
      try { a.currentTime = Math.max(0, start); } catch { /* seek may fail on webm */ }
      a.play().then(() => {
        // verify mic seek worked; fall back to original if it didn't
        if (source === "mic" && start > 1.5 && audioSource) {
          window.setTimeout(() => {
            if (a.currentTime < start - 1.5) {
              stopReplay();
              startReplay(key, start, end, "original");
            }
          }, 220);
        }
        const tick = () => {
          const t = a.currentTime;
          setPlayheadTime(t);
          if (t >= end || a.paused || a.ended) { stopReplay(); return; }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      }).catch(() => stopReplay());
    };

    if (a.readyState >= 1) run();
    else { a.onloadedmetadata = run; }
  }, [replaySource, micRecordingUrl, audioSource, stopReplay]);

  useEffect(() => () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    // Stop any audio still playing when leaving the page — a detached <audio>
    // keeps playing in browsers otherwise.
    coachVoiceRef.current?.pause();
    replayAudioRef.current?.pause();
  }, []);

  // Fetch all takes for progress comparison
  useEffect(() => {
    const id = parseInt(trackId || "0", 10);
    if (!id) return;
    listTakes(id).then(setAllTakes).catch(() => {});
  }, [trackId]);

  const insights = useMemo(() => {
    if (centsHistory.length === 0 && segmentScores.length === 0) return null;
    return {
      highlights: getHighlights(segmentScores, centsHistory),
      tendency: getPitchTendency(centsHistory),
      range: getRangeCoverage(targetNotes, centsHistory),
    };
  }, [segmentScores, centsHistory, targetNotes]);

  const progress = useMemo(
    () => getProgressDelta(allTakes, state.takeId, takeScore),
    [allTakes, state.takeId, takeScore],
  );

  // Build the coach's notes. Async so swapping in the Claude API later needs no UI change.
  useEffect(() => {
    if (noMicData || (!insights && segmentScores.length === 0)) {
      setCoach(null);
      return;
    }
    const input = buildCoachInput({
      songTitle,
      artistName,
      take: takeScore,
      durationSec: duration,
      tendency: insights?.tendency ?? null,
      range: insights?.range ?? null,
      highlights: insights?.highlights ?? null,
      topProblem: problemSpots[0] ?? null,
    });
    let cancelled = false;
    setCoach(null);
    setCoachLoading(true);
    getCoachSummary(input)
      .then((c) => { if (!cancelled) setCoach(c); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setCoachLoading(false); });
    return () => { cancelled = true; };
  }, [insights, takeScore, noMicData, songTitle, artistName, duration, problemSpots, segmentScores.length]);

  // New coach notes → drop any previously synthesized voice (e.g. switching takes).
  useEffect(() => {
    setCoachAudioUrl("");
    setCoachVoicePlaying(false);
    if (coachVoiceRef.current) coachVoiceRef.current.pause();
  }, [coach?.headline, coach?.summary, coach?.drill]);

  const handlePlayCoachVoice = useCallback(async () => {
    const el = coachVoiceRef.current;
    if (!coach || !el) return;
    if (coachVoicePlaying) { el.pause(); return; }
    stopReplay(); // don't overlap with the song/mic replay
    if (coachAudioUrl) {
      try { el.currentTime = 0; } catch { /* ignore */ }
      el.play().catch(() => setCoachVoicePlaying(false));
      return;
    }
    try {
      setCoachVoiceLoading(true);
      const text = `${coach.headline} ${coach.summary} ${coach.drill}`;
      const { audio_url } = await getCoachVoiceFeedback(text);
      if (!audio_url) return; // ElevenLabs not configured on the backend
      setCoachAudioUrl(audio_url);
      el.src = mediaUrl(audio_url);
      el.load();
      await el.play();
    } catch {
      /* TTS unavailable — leave the written notes as-is */
    } finally {
      setCoachVoiceLoading(false);
    }
  }, [coach, coachAudioUrl, coachVoicePlaying, stopReplay]);

  const timelineWindow = useMemo(() => {
    if (centsHistory.length > 0) {
      return { start: centsHistory[0].time, end: centsHistory[centsHistory.length - 1].time };
    }
    return { start: 0, end: duration || 1 };
  }, [centsHistory, duration]);

  const timelineMarkers: LaneMarker[] = useMemo(
    () => problemSpots.map((s) => ({ time: s.time, type: s.type })),
    [problemSpots],
  );

  const getTips = (): string[] => {
    const tips: string[] = [];
    const pitchSpots = problemSpots.filter(s => s.type === "pitch");
    const stabilitySpots = problemSpots.filter(s => s.type === "stability");

    if (takeScore.pitch_score < 60) {
      tips.push(`Pitch at ${takeScore.pitch_score}%. Hum the melody slowly before singing.`);
    } else if (takeScore.pitch_score < 80) {
      tips.push(`Pitch decent at ${takeScore.pitch_score}%.`);
    } else {
      tips.push(`Strong pitch at ${takeScore.pitch_score}%!`);
    }

    if (pitchSpots.length > 0) {
      const spot = pitchSpots[0];
      const lyric = spot.segment_text ? ` ("${spot.segment_text.slice(0, 30)}")` : "";
      tips.push(`Biggest pitch drift at ${formatTime(spot.time)}${lyric} — ${spot.detail}.`);
    }
    if (stabilitySpots.length > 0) {
      const spot = stabilitySpots[0];
      const lyric = spot.segment_text ? ` ("${spot.segment_text.slice(0, 30)}")` : "";
      tips.push(`Pitch wavered at ${formatTime(spot.time)}${lyric}. Practice sustaining that phrase.`);
    } else if (takeScore.stability_score < 50) {
      tips.push("Pitch wavered on held notes. Practice sustaining a single tone.");
    }
    if (takeScore.timing_score < 50) tips.push("Missed some notes entirely. Try singing along with the original first.");
    const breathRate = duration > 0 ? takeScore.breath_gaps / (duration / 60) : takeScore.breath_gaps;
    if (breathRate > 2) tips.push(`${takeScore.breath_gaps} long pauses — work on breath support to stay in the phrase.`);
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

  if (loadError) {
    return (
      <div className="bg-[#0a0a0f] w-full min-h-screen text-white flex items-center justify-center">
        <Navbar />
        <div className="relative z-10 text-center max-w-md px-6">
          <div className="w-14 h-14 rounded-2xl bg-red-500/10 border border-red-500/20 flex items-center justify-center mx-auto mb-4">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-red-300">
              <circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
          </div>
          <p className="text-lg font-bold mb-1">Couldn't load this take</p>
          <p className="text-sm text-white/40 mb-6">It may have been deleted or a network error occurred.</p>
          <div className="flex items-center justify-center gap-2">
            <button
              onClick={() => navigate(`/song/${trackId}`, { state: { trackName: songTitle, artistName, albumCover: state.albumCover, savedSong: state.savedSong } })}
              className="px-5 py-2.5 rounded-xl bg-sky-500/15 border border-sky-400/20 text-sky-200 hover:bg-sky-500/25 text-sm font-semibold transition-all"
            >
              Back to Song
            </button>
            <button
              onClick={() => navigate("/menu")}
              className="px-5 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.07] border border-white/[0.06] text-sm font-semibold text-white/50 transition-colors"
            >
              Menu
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[#0a0a0f] w-full min-h-screen text-white relative overflow-hidden">
      <div className="absolute inset-0" style={{ background: `linear-gradient(135deg, ${grade.glow}22 0%, transparent 60%)` }} />
      <div className="absolute top-0 right-0 w-[600px] h-[600px] opacity-[0.12] rounded-full blur-[150px] pointer-events-none" style={{ background: grade.glow }} />
      <div className="absolute bottom-0 left-1/3 w-[400px] h-[400px] opacity-[0.06] rounded-full blur-[120px] pointer-events-none" style={{ background: "#818cf8" }} />
      {/* Content */}
      <div className="relative z-10">
      {/* Header */}
      <Navbar />

      <div className="flex flex-col lg:flex-row min-h-[calc(100vh-44px)]">
        {/* LEFT PANEL */}
        <div className="relative lg:w-[340px] flex-shrink-0 flex flex-col p-6 lg:p-8 lg:border-r border-white/5" style={{ background: `radial-gradient(ellipse at 30% 20%, ${grade.bg}, transparent 70%), linear-gradient(180deg, #080c18 0%, #0a0a0f 100%)` }}>
          {/* Glow behind grade */}
          <div className="absolute top-4 -left-4 w-64 h-64 rounded-full opacity-40 blur-3xl pointer-events-none" style={{ background: grade.glow }} />

          <div className="relative z-10 p-6 flex flex-col h-full">
            {noMicData ? (
              <>
                {/* No mic data — don't show a misleading D/0 grade */}
                <div className="flex flex-col items-center text-center py-8 mb-6">
                  <div className="w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center mb-4">
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-amber-300">
                      <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" /><path d="M19 10v2a7 7 0 0 1-14 0v-2" /><line x1="12" y1="19" x2="12" y2="23" /><line x1="8" y1="23" x2="16" y2="23" />
                    </svg>
                  </div>
                  <p className="text-lg font-bold mb-2">No Mic Data</p>
                  <p className="text-xs text-white/40 leading-relaxed max-w-[240px]">
                    Pitch scoring is off because no microphone input was captured.
                    Check your browser mic permissions and make sure you sing after
                    pressing start.
                  </p>
                </div>
              </>
            ) : (
              <>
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
                <div className="flex items-center gap-2 mb-6">
                  <p className="text-[10px] uppercase tracking-[0.2em] text-white/25">Overall Score</p>
                  {progress && progress.overall !== 0 && (
                    <span
                      className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                      style={{
                        color: progress.overall > 0 ? "#4ade80" : "#f87171",
                        background: progress.overall > 0 ? "rgba(74,222,128,0.12)" : "rgba(248,113,113,0.12)",
                      }}
                      title={`Previous take: ${progress.prevOverall}/100`}
                    >
                      {progress.overall > 0 ? "▲" : "▼"} {Math.abs(progress.overall)} vs last
                    </span>
                  )}
                </div>

                {/* Stat Bars */}
                <div className="space-y-3 mb-6">
                  {[
                    { label: "Pitch Accuracy", value: animatedPitch, raw: takeScore.pitch_score },
                    { label: "Steadiness", value: animatedStability, raw: takeScore.stability_score },
                    { label: "Timing", value: animatedTiming, raw: takeScore.timing_score },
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
              </>
            )}

            {/* Song Card — always visible */}
            <div className="flex items-center gap-3 mb-6 bg-white/[0.03] rounded-xl p-3 border border-white/[0.04]">
              {albumCover ? (
                <img src={albumCover} alt="" className="w-12 h-12 rounded-lg object-cover" />
              ) : (
                <Vinyl className="w-12 h-12 rounded-lg" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-white/80 truncate">{songTitle}</p>
                <p className="text-[11px] text-white/30 truncate">{artistName}</p>
                {duration > 0 && <p className="text-[10px] text-white/15">{Math.floor(duration / 60)}:{String(Math.floor(duration % 60)).padStart(2, "0")}</p>}
              </div>
            </div>

            {/* Actions */}
            <div className="flex items-center gap-2 mt-auto pt-4 border-t border-white/[0.04]">
              <button
                onClick={() => navigate(`/song/${trackId}`, {
                  state: { trackName: songTitle, artistName, albumName: state.albumName, albumCover: state.albumCover, hasSubtitles: state.hasSubtitles, hasRichsync: state.hasRichsync, savedSong: state.savedSong },
                })}
                className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-center transition-all duration-200 hover:scale-[1.02] active:scale-[0.98]"
                style={{ background: noMicData ? "linear-gradient(135deg, rgba(251,191,36,0.25), rgba(251,191,36,0.08))" : `linear-gradient(135deg, ${grade.glow}33, ${grade.glow}11)`, boxShadow: noMicData ? "0 0 20px rgba(251,191,36,0.12)" : `0 0 20px ${grade.glow}15` }}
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
          <audio ref={replayAudioRef} preload="auto" style={{ display: "none" }} />

          {/* Coach's Notes — loading */}
          {coachLoading && !coach && !noMicData && (
            <div className="mb-6 rounded-2xl border border-sky-400/15 bg-gradient-to-br from-sky-500/[0.07] via-sky-500/[0.02] to-transparent p-5">
              <div className="flex items-center gap-2.5 mb-3">
                <p className="text-[10px] uppercase tracking-[0.2em] text-sky-200/60 font-semibold">Coach's Notes</p>
                <span className="w-3.5 h-3.5 border-2 border-sky-300/50 border-t-transparent rounded-full animate-spin" />
                <span className="text-[11px] text-white/35">Reviewing your take…</span>
              </div>
              <div className="space-y-2 animate-pulse">
                <div className="h-3.5 w-2/3 rounded bg-white/10" />
                <div className="h-3 w-full rounded bg-white/[0.06]" />
                <div className="h-3 w-5/6 rounded bg-white/[0.06]" />
              </div>
            </div>
          )}

          {/* Coach's Notes */}
          {coach && !noMicData && (
            <div className="mb-6 rounded-2xl border border-sky-400/15 bg-gradient-to-br from-sky-500/[0.07] via-sky-500/[0.02] to-transparent p-5">
              <audio
                ref={coachVoiceRef}
                style={{ display: "none" }}
                onPlay={() => setCoachVoicePlaying(true)}
                onPause={() => setCoachVoicePlaying(false)}
                onEnded={() => setCoachVoicePlaying(false)}
              />
              <div className="flex items-center gap-2.5 mb-2.5">
                <p className="text-[10px] uppercase tracking-[0.2em] text-sky-200/60 font-semibold">Coach's Notes</p>
                <button
                  onClick={handlePlayCoachVoice}
                  disabled={coachVoiceLoading}
                  title="Hear your coach read this aloud — voice by ElevenLabs"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-400/20 text-sky-200 hover:bg-sky-500/25 text-[11px] font-semibold transition-colors disabled:opacity-60"
                >
                  {coachVoiceLoading ? (
                    <span className="w-3 h-3 border-2 border-sky-200/60 border-t-transparent rounded-full animate-spin" />
                  ) : coachVoicePlaying ? (
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>
                  ) : (
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><polygon points="5,3 19,12 5,21" /></svg>
                  )}
                  {coachVoiceLoading ? "Synthesizing…" : coachVoicePlaying ? "Stop" : "Listen"}
                </button>
              </div>
              <p className="text-[15px] font-bold text-white/90 leading-snug mb-2">{coach.headline}</p>
              <p className="text-[13px] text-white/55 leading-relaxed mb-4">{coach.summary}</p>
              <div className="rounded-xl bg-white/[0.03] p-3">
                <p className="text-[9px] font-bold uppercase tracking-wider text-sky-300/60 mb-1">Try this</p>
                <p className="text-[13px] text-white/70 leading-relaxed">{coach.drill}</p>
              </div>
              <p className="mt-2.5 text-[9px] font-bold uppercase tracking-[0.25em] text-white/20">Analysis by <span className="text-white/55">Claude</span> · Voice by <span className="text-white/55">ElevenLabs</span></p>
              {insights?.highlights?.worstLine?.text && (
                <button
                  onClick={() => {
                    const wl = insights.highlights!.worstLine!;
                    if (replay?.key === "coach-focus") { stopReplay(); return; }
                    startReplay("coach-focus", wl.start, wl.end);
                  }}
                  className="mt-3 inline-flex items-center gap-2 max-w-full text-[11px] text-white/45 hover:text-white/70 transition-colors"
                >
                  {replay?.key === "coach-focus" ? (
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" className="flex-shrink-0"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>
                  ) : (
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" className="flex-shrink-0"><polygon points="5,3 19,12 5,21" /></svg>
                  )}
                  <span className="truncate">Replay focus line: &ldquo;{insights.highlights.worstLine.text}&rdquo;</span>
                </button>
              )}
            </div>
          )}

          {/* Insights Row */}
          {insights && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
              {/* Pitch Tendency */}
              {insights.tendency && (
                <div className="rounded-xl bg-white/[0.015] p-3">
                  <p className="text-[9px] uppercase tracking-[0.15em] text-white/25 mb-2">Pitch Tendency</p>
                  <p className="text-lg font-bold mb-1" style={{
                    color: insights.tendency.direction === "sharp" ? "#f87171"
                         : insights.tendency.direction === "flat" ? "#60a5fa"
                         : "#34d399",
                  }}>
                    {insights.tendency.direction === "sharp" ? "Sharp" : insights.tendency.direction === "flat" ? "Flat" : "On Pitch"}
                  </p>
                  <div className="flex gap-2 text-[10px] text-white/40">
                    <span>Sharp {insights.tendency.pctSharp}%</span>
                    <span>Flat {insights.tendency.pctFlat}%</span>
                    <span>On {insights.tendency.pctOn}%</span>
                  </div>
                  <p className="text-[10px] text-white/30 mt-1">
                    {Math.abs(insights.tendency.meanCents) <= 15 ? "Centered on the note" : `On average ${centsDescriptor(insights.tendency.meanCents)}`}
                    <span className="text-white/15"> ({insights.tendency.meanCents > 0 ? "+" : ""}{insights.tendency.meanCents}¢)</span>
                  </p>
                </div>
              )}

              {/* Range Coverage */}
              {insights.range && (
                <div className="rounded-xl bg-white/[0.015] p-3">
                  <p className="text-[9px] uppercase tracking-[0.15em] text-white/25 mb-2">Range Coverage</p>
                  <div className="flex items-baseline gap-2 mb-1">
                    <span className="text-lg font-bold text-white/80">{insights.range.userLowNote}</span>
                    <span className="text-xs text-white/20">to</span>
                    <span className="text-lg font-bold text-white/80">{insights.range.userHighNote}</span>
                  </div>
                  <p className="text-[10px] text-white/40">
                    Song range {insights.range.songLowNote}–{insights.range.songHighNote}
                  </p>
                </div>
              )}

              {/* Highlights */}
              {insights.highlights && (
                <div className="rounded-xl bg-white/[0.015] p-3">
                  <p className="text-[9px] uppercase tracking-[0.15em] text-white/25 mb-2">Highlights</p>
                  {insights.highlights.longestStreakSec > 0 && (
                    <p className="text-lg font-bold text-emerald-400">{insights.highlights.longestStreakSec.toFixed(1)}s</p>
                  )}
                  {!insights.highlights.longestStreakSec && <p className="text-lg font-bold text-white/40">—</p>}
                  <p className="text-[10px] text-white/40">Longest on-pitch streak</p>
                  {insights.highlights.bestLine?.text && (
                    <p className="text-[10px] text-white/25 mt-1 truncate">Best: “{insights.highlights.bestLine.text}”</p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Performance Timeline */}
          {centsHistory.length > 0 && (
            <div className="mb-8">
              <p className="text-[10px] uppercase tracking-[0.2em] text-white/25 mb-4">Performance Timeline</p>
              <div className="rounded-xl bg-white/[0.015] p-4">
                <div className="flex items-center gap-3 mb-3">
                  {/* Global Play */}
                  <button
                    onClick={() => {
                      if (replay?.key === "timeline") { stopReplay(); return; }
                      startReplay("timeline", timelineWindow.start, timelineWindow.end);
                    }}
                    className="w-8 h-8 rounded-full flex items-center justify-center transition-colors"
                    style={{
                      background: replay?.key === "timeline" ? "rgba(239,68,68,0.2)" : "rgba(255,255,255,0.06)",
                    }}
                  >
                    {replay?.key === "timeline" ? (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>
                    ) : (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><polygon points="5,3 19,12 5,21" /></svg>
                    )}
                  </button>
                  {/* Source toggle */}
                  {micRecordingUrl && (
                    <div className="flex text-[10px] rounded-lg overflow-hidden border border-white/[0.06]">
                      <button
                        onClick={() => setReplaySource("mic")}
                        className={`px-2 py-1 ${replaySource === "mic" ? "bg-white/10 text-white/80" : "text-white/30"}`}
                      >Mic</button>
                      <button
                        onClick={() => setReplaySource("original")}
                        className={`px-2 py-1 ${replaySource === "original" ? "bg-white/10 text-white/80" : "text-white/30"}`}
                      >Song</button>
                    </div>
                  )}
                  <div className="flex-1" />
                  <span className="text-[9px] text-white/20">
                    {formatTime(Math.max(0, timelineWindow.start))} – {formatTime(timelineWindow.end)}
                  </span>
                </div>
                <PitchReplayLane
                  variant="timeline"
                  startTime={timelineWindow.start}
                  endTime={timelineWindow.end}
                  centsHistory={centsHistory}
                  targetNotes={targetNotes}
                  playheadTime={replay?.key === "timeline" ? playheadTime : null}
                  markers={timelineMarkers}
                  onScrub={(t) => {
                    stopReplay();
                    startReplay("timeline", t, timelineWindow.end);
                  }}
                />
                {/* Legend */}
                <div className="flex items-center gap-4 mt-2 text-[9px] text-white/20">
                  <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-400" /> On pitch</span>
                  <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-yellow-400" /> Slight drift</span>
                  <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-400" /> Off pitch</span>
                  <span className="flex items-center gap-1"><span className="w-2.5 h-1 rounded bg-blue-300/30" /> Target note</span>
                  {problemSpots.length > 0 && <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-red-400" /> Problem spot</span>}
                </div>
              </div>
            </div>
          )}

          {/* Line-by-Line Breakdown with replay lanes */}
          {segmentScores.length > 0 && (
            <div className="mb-8">
              <p className="text-[10px] uppercase tracking-[0.2em] text-white/25 mb-4">
                Line-by-Line Breakdown
              </p>
              <div className="max-h-[55vh] overflow-y-auto pr-2 space-y-1">
                {segmentScores.map((seg, i) => {
                  const segProblems = problemsBySegment[i] || [];
                  const isActive = replay?.key === `line-${i}`;
                  const isOpen = openLine === i;
                  const laneKey = `line-${i}`;
                  const lineScore = (seg.pitch_score + seg.stability_score + seg.timing_score) / 3;
                  const lineColor = getScoreColor(lineScore);
                  const canCompare = !!micRecordingUrl && !!audioSource;
                  return (
                    <div
                      key={i}
                      className="relative rounded-xl pl-4 pr-3 py-2 transition-all duration-200"
                      style={{
                        background: isOpen ? "rgba(56,189,248,0.06)" : "rgba(255,255,255,0.015)",
                        boxShadow: isActive
                          ? "0 0 0 1px rgba(56,189,248,0.35), 0 0 18px rgba(56,189,248,0.18)"
                          : isOpen ? "0 0 0 1px rgba(56,189,248,0.15)" : "none",
                      }}
                    >
                      {/* Score heatmap edge */}
                      <span className="absolute left-1 top-2 bottom-2 w-1 rounded-full" style={{ background: lineColor, opacity: 0.7 }} />
                      <div className="flex items-center gap-3 min-w-0">
                        {/* Play chevron */}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenLine(i);
                            if (isActive) { stopReplay(); return; }
                            startReplay(laneKey, seg.start, seg.end);
                          }}
                          className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-colors"
                          style={{
                            background: isActive ? "rgba(239,68,68,0.2)" : "rgba(255,255,255,0.04)",
                          }}
                        >
                          {isActive ? (
                            <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>
                          ) : (
                            <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><polygon points="5,3 19,12 5,21" /></svg>
                          )}
                        </button>
                        {/* Text */}
                        <p className="text-xs text-white/50 w-[160px] truncate shrink-0">{seg.text}</p>
                        {/* Pitch Replay Lane */}
                        <div className="flex-1 min-w-[300px]">
                          <PitchReplayLane
                            variant="line"
                            startTime={seg.start}
                            endTime={seg.end}
                            centsHistory={centsHistory}
                            targetNotes={targetNotes}
                            playheadTime={isActive ? playheadTime : null}
                          />
                        </div>
                        {/* Compact P/S/T pills */}
                        <span className="text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded" style={{ color: getScoreColor(seg.pitch_score), background: `${getScoreColor(seg.pitch_score)}11` }}>
                          P{Math.round(seg.pitch_score)}
                        </span>
                        <span className="text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded" style={{ color: getScoreColor(seg.stability_score), background: `${getScoreColor(seg.stability_score)}11` }}>
                          S{Math.round(seg.stability_score)}
                        </span>
                        <span className="text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded" style={{ color: getScoreColor(seg.timing_score), background: `${getScoreColor(seg.timing_score)}11` }}>
                          T{Math.round(seg.timing_score)}
                        </span>
                        {/* Problem count */}
                        {segProblems.length > 0 && (
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-red-500/10 text-red-300 border border-red-500/15 shrink-0">
                            {segProblems.length}
                          </span>
                        )}
                      </div>
                      {/* Expanded controls + problem details (on the open line) */}
                      {isOpen && (canCompare || segProblems.length > 0) && (
                        <div className="mt-2 ml-[44px] space-y-2">
                          {canCompare && (
                            <div className="flex items-center gap-2">
                              <span className="text-[9px] uppercase tracking-wider text-white/25">Hear</span>
                              <div className="flex text-[10px] rounded-lg overflow-hidden border border-white/[0.06]">
                                <button
                                  onClick={() => { setReplaySource("mic"); startReplay(laneKey, seg.start, seg.end, "mic"); }}
                                  className={`px-2.5 py-1 transition-colors ${replaySource === "mic" ? "bg-white/10 text-white/80" : "text-white/30 hover:text-white/50"}`}
                                >Mic</button>
                                <button
                                  onClick={() => { setReplaySource("original"); startReplay(laneKey, seg.start, seg.end, "original"); }}
                                  className={`px-2.5 py-1 transition-colors ${replaySource === "original" ? "bg-white/10 text-white/80" : "text-white/30 hover:text-white/50"}`}
                                >Song</button>
                              </div>
                            </div>
                          )}
                          {segProblems.length > 0 && (
                            <div className="space-y-1">
                              {segProblems.map((spot, pi) => (
                                <div key={pi} className="flex items-center gap-2 py-0.5">
                                  <ProblemIcon type={spot.type} />
                                  <span className="text-[9px] font-mono text-white/40 tabular-nums">{formatTime(spot.time)}</span>
                                  <span className="text-[10px] text-white/50">{spot.detail}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center gap-4 mt-2 px-1 text-[9px] text-white/15">
                <span>P = Pitch</span>
                <span>S = Steadiness</span>
                <span>T = Timing</span>
              </div>
            </div>
          )}

          {/* Empty state — only when there's no breakdown AND no problem spots */}
          {segmentScores.length === 0 && problemSpots.length === 0 && (
            <div className="flex flex-col items-center justify-center h-full text-center opacity-40">
              {takeScore.pitch_score === 0 && takeScore.timing_score === 0 ? (
                <>
                  <p className="text-lg font-bold mb-2">No Mic Data</p>
                  <p className="text-xs text-white/40">Start the mic before singing to capture pitch data.</p>
                </>
              ) : (
                <>
                  <p className="text-lg font-bold mb-2">No Line Breakdown</p>
                  <p className="text-xs text-white/40">No synced lyrics were available to score this song line-by-line.</p>
                </>
              )}
            </div>
          )}
        </div>
      </div>
      </div>
    </div>
  );
};

export default Feedback;