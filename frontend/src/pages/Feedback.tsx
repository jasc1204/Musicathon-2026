import { useState, useEffect } from "react";
import { useNavigate, useLocation, useParams } from "react-router-dom";
import ProfileBar from "../components/ProfileBar";
import { getCoachFeedback, getCoachVoiceFeedback } from "../services/api";
import type { SavedSong } from "../services/api";
import type { NoteEvent } from "../utils/music";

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
  pitchRecords?: PitchRecord[];
  centsHistory?: CentsHistoryPoint[];
  duration?: number;
  targetNotes?: NoteEvent[];
}

interface FeedbackData {
  overall_score: number;
  pitch_score: number;
  timing_score: number;
  rhythm_score: number;
  pronunciation_score: number;
  emotion_score: number;
  summary: string;
  tips: string[];
  audio_feedback_url?: string;
}

const Feedback = () => {
  const { trackId } = useParams<{ trackId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state as LocationState) || {};

  const songTitle = state.songTitle || "Unknown Song";
  const artistName = state.artistName || "Unknown Artist";
  const pitchRecords = state.pitchRecords || [];
  const centsHistory = state.centsHistory || [];
  const duration = state.duration || 0;
  const targetNotes = state.targetNotes || [];

  const [feedback, setFeedback] = useState<FeedbackData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [voiceLoading, setVoiceLoading] = useState(false);
  const [playingVoice, setPlayingVoice] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError("");
      try {
        const data = await getCoachFeedback({
          pitch_history: pitchRecords,
          target_notes: targetNotes.length > 0
            ? targetNotes.map((n) => ({ note: n.note, start: n.start, end: n.end }))
            : centsHistory.map((c) => ({
                note: c.targetNote,
                start: c.time,
                end: c.time + 0.5,
              })),
          song_title: songTitle,
          artist: artistName,
        });
        if (!cancelled) setFeedback(data);
      } catch (err) {
        if (!cancelled) setError((err as Error).message || "Failed to get feedback.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, []);

  const handleHearFeedback = async () => {
    if (!feedback) return;
    setVoiceLoading(true);
    try {
      const res = await getCoachVoiceFeedback(feedback.summary);
      const audio = new Audio(res.audio_url);
      setPlayingVoice(true);
      audio.onended = () => setPlayingVoice(false);
      audio.play();
    } catch {
      if (feedback.audio_feedback_url) {
        const audio = new Audio(feedback.audio_feedback_url);
        setPlayingVoice(true);
        audio.onended = () => setPlayingVoice(false);
        audio.play();
      }
    } finally {
      setVoiceLoading(false);
    }
  };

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

  const ScoreBar = ({ label, score }: { label: string; score: number }) => (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-sm text-white/60">{label}</span>
        <span className={`text-sm font-bold tabular-nums ${getScoreColor(score)}`}>
          {Math.round(score)}
        </span>
      </div>
      <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-700 ${getBarColor(score)}`}
          style={{ width: `${score}%` }}
        />
      </div>
    </div>
  );

  if (loading) {
    return (
      <div className="bg-black w-full min-h-screen text-white flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-10 h-10 border-2 border-sky-400 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-white/50">Analyzing your performance...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-black w-full min-h-screen text-white flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <p className="text-red-400 text-sm">{error}</p>
          <button
            onClick={() => navigate("/menu")}
            className="px-5 py-2 rounded-full bg-sky-900 hover:bg-sky-800 text-sm font-semibold transition-colors"
          >
            Back to Menu
          </button>
        </div>
      </div>
    );
  }

  const overallScore = feedback?.overall_score ?? 0;

  return (
    <div className="bg-black w-full min-h-screen text-white">
      <div className="flex items-center justify-between px-8 py-3 border-b border-white/5">
        <span className="text-lg font-extrabold tracking-tight text-white/90">Musicathon</span>
        <ProfileBar />
      </div>

      <div
        className="relative px-8 pt-8 pb-6"
        style={{
          background: "linear-gradient(135deg, #02122b 0%, #0a1a3a 40%, #0f2847 70%, #0a1a3a 100%)",
        }}
      >
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
        <div className="relative z-10">
          <p className="text-xs font-medium uppercase tracking-[0.25em] text-sky-300 mb-1">
            Performance Review
          </p>
          <h1 className="text-3xl font-extrabold tracking-tight mb-1">{songTitle}</h1>
          <p className="text-sm text-white/40">{artistName}</p>
          {duration > 0 && (
            <p className="text-xs text-white/30 mt-1">
              Duration: {Math.floor(duration / 60)}:{String(Math.floor(duration % 60)).padStart(2, "0")}
            </p>
          )}
        </div>
      </div>

      <div className="px-8 pt-6 pb-20 space-y-6">
        <div className="flex items-center gap-8">
          <div className="flex flex-col items-center justify-center w-36 h-36 rounded-2xl border border-white/5 bg-white/[0.025]">
            <span className={`text-5xl font-extrabold tabular-nums ${getScoreColor(overallScore)}`}>
              {Math.round(overallScore)}
            </span>
            <span className="text-xs text-white/40 mt-1 uppercase tracking-wider">Overall</span>
          </div>

          <div className="flex-1 space-y-4">
            <ScoreBar label="Pitch Accuracy" score={feedback?.pitch_score ?? 0} />
            <ScoreBar label="Timing" score={feedback?.timing_score ?? 0} />
            <ScoreBar label="Rhythm" score={feedback?.rhythm_score ?? 0} />
            <ScoreBar label="Pronunciation" score={feedback?.pronunciation_score ?? 0} />
            <ScoreBar label="Emotion" score={feedback?.emotion_score ?? 0} />
          </div>
        </div>

        <div className="flex gap-3">
          <button
            onClick={handleHearFeedback}
            disabled={voiceLoading || playingVoice}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-semibold transition-all duration-200 ${
              playingVoice
                ? "bg-sky-500/20 border border-sky-500/30 text-sky-300"
                : "bg-sky-900 hover:bg-sky-800 text-white"
            } disabled:opacity-50 disabled:cursor-not-allowed`}
          >
            {playingVoice ? (
              <>
                <span className="w-2 h-2 rounded-full bg-sky-400 animate-pulse" />
                Playing...
              </>
            ) : voiceLoading ? (
              <>
                <span className="w-2 h-2 rounded-full border border-sky-400 border-t-transparent animate-spin" />
                Loading...
              </>
            ) : (
              "Hear Feedback"
            )}
          </button>
        </div>

        {feedback?.summary && (
          <div className="rounded-2xl border border-white/5 bg-white/[0.025] p-6">
            <p className="text-sm font-semibold text-white/70 mb-2">Coach Summary</p>
            <p className="text-sm text-white/60 leading-relaxed">{feedback.summary}</p>
          </div>
        )}

        {feedback?.tips && feedback.tips.length > 0 && (
          <div className="rounded-2xl border border-white/5 bg-white/[0.025] p-6">
            <p className="text-sm font-semibold text-white/70 mb-3">Practice Tips</p>
            <ul className="space-y-2">
              {feedback.tips.map((tip, i) => (
                <li key={i} className="flex items-start gap-2.5 text-sm text-white/60">
                  <span className="flex-shrink-0 w-5 h-5 rounded-md bg-sky-500/10 flex items-center justify-center text-xs text-sky-400 font-bold">
                    {i + 1}
                  </span>
                  <span className="leading-relaxed">{tip}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex items-center gap-3 pt-2">
          <button
            onClick={() => navigate(`/sing/${trackId}`, {
              state: {
                trackName: songTitle,
                artistName,
                albumName: state.albumName,
                albumCover: state.albumCover,
                hasSubtitles: state.hasSubtitles,
                hasRichsync: state.hasRichsync,
                savedSong: state.savedSong,
              },
            })}
            className="px-6 py-2.5 rounded-full bg-sky-900 hover:bg-sky-800 text-sm font-semibold transition-colors"
          >
            Try Again
          </button>
          <button
            onClick={() => navigate("/menu")}
            className="px-6 py-2.5 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-sm font-semibold transition-colors"
          >
            Back to Menu
          </button>
        </div>
      </div>
    </div>
  );
};

export default Feedback;
