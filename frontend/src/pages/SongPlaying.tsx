import React, { useEffect, useRef, useState, useCallback } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import Lyrics from "../components/Lyrics";
import PitchTracker from "../components/PitchTracker";
import ProfileBar from "../components/ProfileBar";
import usePitchAnalysis from "../hooks/usePitchAnalysis";
import { getLyrics, getSyncedLyrics } from "../services/api";
import { NoteEvent, LyricSegment, freqToCentsOffset, formatTime } from "../utils/music";

interface SyncedLine {
  startTimeMs: number;
  endTimeMs: number;
  text: string;
  words?: Array<{ startTimeMs: number; endTimeMs: number; text: string }>;
}

const parseSyncedLyrics = (body: string): SyncedLine[] => {
  const lines: SyncedLine[] = [];
  for (const raw of body.split("\n")) {
    const m = raw.match(/^\[(\d{2}):(\d{2})\.(\d{2})\](.*)/);
    if (!m) continue;
    const ms = parseInt(m[1]) * 60000 + parseInt(m[2]) * 1000 + parseInt(m[3]) * 10;
    lines.push({ startTimeMs: ms, endTimeMs: ms + 2000, text: m[4].trim() });
  }
  for (let i = 0; i < lines.length - 1; i++) {
    lines[i].endTimeMs = lines[i + 1].startTimeMs;
  }
  return lines;
};

const SongPlaying = (): React.ReactElement => {
  const { trackId } = useParams<{ trackId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const trackState = location.state as {
    trackName?: string;
    artistName?: string;
    albumName?: string;
    hasSubtitles?: boolean;
  } | null;

  const songTitle = trackState?.trackName || "Unknown Song";
  const artistName = trackState?.artistName || "Unknown Artist";

  const [lyricSegments, setLyricSegments] = useState<LyricSegment[]>([]);
  const [targetNotes] = useState<NoteEvent[]>([]);
  const [loadingLyrics, setLoadingLyrics] = useState(true);
  const [lyricsError, setLyricsError] = useState("");
  const [audioSource] = useState<string>("");

  const [playbackTime, setPlaybackTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [songPlaying, setSongPlaying] = useState(false);
  const [detectedNote, setDetectedNote] = useState<string | null>(null);
  const [centsOff, setCentsOff] = useState(0);
  const [listening, setListening] = useState(false);

  const audioElementRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const playbackRafRef = useRef<number | null>(null);
  const currentTargetRef = useRef<NoteEvent | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  const latestPitchRef = useRef<{
    detectedNote: string | null;
    centsOff: number;
    micVibrato: boolean;
  }>({ detectedNote: null, centsOff: 0, micVibrato: false });
  const pitchUiRafRef = useRef<number | null>(null);

  const pitchAnalysis = usePitchAnalysis();
  const performanceStartTime = useRef<number>(0);

  useEffect(() => {
    let cancelled = false;
    const id = parseInt(trackId || "0", 10);
    if (!id) {
      setLoadingLyrics(false);
      setLyricsError("No track selected.");
      return;
    }

    const load = async () => {
      setLoadingLyrics(true);
      setLyricsError("");
      try {
        const subData = await getSyncedLyrics(id);
        if (subData.subtitle?.subtitle_body) {
          const parsed = parseSyncedLyrics(subData.subtitle.subtitle_body);
          if (!cancelled) {
            const segments: LyricSegment[] = parsed.map((l) => ({
              start: l.startTimeMs / 1000,
              end: l.endTimeMs / 1000,
              text: l.text,
            }));
            setLyricSegments(segments);
          }
        } else {
          const lyricsData = await getLyrics(id);
          if (!cancelled && lyricsData.lyrics?.lyrics_body) {
            const lines = lyricsData.lyrics.lyrics_body.split("\n").filter((l: string) => l.trim());
            const segments: LyricSegment[] = lines.map((l: string, i: number) => ({
              start: i * 3,
              end: (i + 1) * 3,
              text: l,
            }));
            setLyricSegments(segments);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setLyricsError((err as Error).message || "Failed to load lyrics.");
          setLyricSegments([]);
        }
      } finally {
        if (!cancelled) setLoadingLyrics(false);
      }
    };

    load();
    return () => { cancelled = true; };
  }, [trackId]);

  const togglePlayback = async () => {
    const audio = audioElementRef.current;
    if (!audio) return;
    if (audio.paused) {
      try {
        await audio.play();
        setSongPlaying(true);
      } catch {
        setSongPlaying(false);
      }
    } else {
      audio.pause();
      setSongPlaying(false);
    }
  };

  const handleLoadedMetadata = () => {
    if (!audioElementRef.current) return;
    setDuration(audioElementRef.current.duration || 0);
  };

  const handleTimeUpdate = () => {
    if (!audioElementRef.current) return;
    setPlaybackTime(audioElementRef.current.currentTime);
  };

  useEffect(() => {
    const tick = () => {
      if (audioElementRef.current && !audioElementRef.current.paused) {
        setPlaybackTime(audioElementRef.current.currentTime);
        playbackRafRef.current = requestAnimationFrame(tick);
      }
    };
    if (songPlaying) {
      playbackRafRef.current = requestAnimationFrame(tick);
    }
    return () => {
      if (playbackRafRef.current) cancelAnimationFrame(playbackRafRef.current);
    };
  }, [songPlaying]);

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = Number(e.target.value);
    setPlaybackTime(next);
    if (audioElementRef.current) audioElementRef.current.currentTime = next;
  };

  const flushPitchToUi = () => {
    const latest = latestPitchRef.current;
    setDetectedNote(latest.detectedNote);
    setCentsOff(latest.centsOff);
    pitchUiRafRef.current = null;
  };

  const startDetection = async () => {
    if (listening || audioCtxRef.current || streamRef.current) return;
    try {
      setListening(true);
      performanceStartTime.current = Date.now();
      pitchAnalysis.reset();
      const audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      streamRef.current = stream;

      await audioCtx.audioWorklet.addModule("/pitchProcessor.worklet.js");

      const micSource = audioCtx.createMediaStreamSource(stream);
      const highpass = audioCtx.createBiquadFilter();
      highpass.type = "highpass";
      highpass.frequency.value = 80;

      const lowpass = audioCtx.createBiquadFilter();
      lowpass.type = "lowpass";
      lowpass.frequency.value = 1200;
      lowpass.Q.value = 0.7;

      const workletNode = new AudioWorkletNode(audioCtx, "pitch-processor");
      workletNodeRef.current = workletNode;

      workletNode.port.onmessage = (e) => {
        const msg = e.data;
        const now = (Date.now() - performanceStartTime.current) / 1000;
        if (msg.type === "silence") {
          latestPitchRef.current = { detectedNote: null, centsOff: 0, micVibrato: false };
          pitchAnalysis.recordPitch({ detectedNote: null, centsOff: 0, micVibrato: false, timestamp: now }, currentTargetRef.current);
        } else if (msg.type === "pitch") {
          const target = currentTargetRef.current;
          const freq = Number(msg.correctedFreq);
          const cents = target && msg.note && Number.isFinite(freq) && freq > 0
            ? freqToCentsOffset(freq, target.note)
            : 0;
          latestPitchRef.current = {
            detectedNote: msg.note ?? null,
            centsOff: cents,
            micVibrato: Boolean(msg.vibrato),
          };
          pitchAnalysis.recordPitch({ detectedNote: msg.note ?? null, centsOff: cents, micVibrato: Boolean(msg.vibrato), timestamp: now }, target);
        }
        if (pitchUiRafRef.current === null) {
          pitchUiRafRef.current = requestAnimationFrame(flushPitchToUi);
        }
      };

      micSource.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(workletNode);

      const silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;
      workletNode.connect(silentGain);
      silentGain.connect(audioCtx.destination);

      try {
        const recorder = new MediaRecorder(stream);
        mediaRecorderRef.current = recorder;
        recordedChunksRef.current = [];
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) recordedChunksRef.current.push(e.data);
        };
        recorder.start(1000);
      } catch {
        console.warn("MediaRecorder not available");
      }
    } catch (err) {
      console.error("Microphone access denied:", err);
      stopDetection();
    }
  };

  const stopDetection = useCallback(() => {
    setListening(false);
    if (pitchUiRafRef.current !== null) {
      cancelAnimationFrame(pitchUiRafRef.current);
      pitchUiRafRef.current = null;
    }
    if (workletNodeRef.current) {
      workletNodeRef.current.disconnect();
      workletNodeRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
    mediaRecorderRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close();
      audioCtxRef.current = null;
    }
    latestPitchRef.current = { detectedNote: null, centsOff: 0, micVibrato: false };
    setDetectedNote(null);
    setCentsOff(0);
  }, []);

  useEffect(() => {
    return () => { stopDetection(); };
  }, [stopDetection]);

  const handleSongEnded = () => {
    setSongPlaying(false);
    if (listening) {
      const records = pitchAnalysis.finalize();
      stopDetection();
      navigate(`/feedback/${trackId}`, {
        state: {
          songTitle,
          artistName,
          pitchRecords: records,
          centsHistory: pitchAnalysis.getCentsHistory(),
          duration,
        },
      });
    }
  };

  const currentTargetNote = targetNotes.length > 0
    ? targetNotes.find((n) => playbackTime >= n.start && playbackTime < n.end) || null
    : null;

  useEffect(() => {
    currentTargetRef.current = currentTargetNote;
    if (workletNodeRef.current) {
      if (currentTargetNote) {
        workletNodeRef.current.port.postMessage({ type: "targetNote", note: currentTargetNote.note });
      } else {
        workletNodeRef.current.port.postMessage({ type: "targetClear" });
      }
    }
  }, [currentTargetNote]);

  const progressPercent = duration > 0 ? (playbackTime / duration) * 100 : 0;

  return (
    <div className="w-full h-screen bg-black flex flex-col overflow-hidden">
      <div
        className="relative flex-shrink-0 px-6 pt-3 pb-2"
        style={{ background: "linear-gradient(135deg, #02122b 0%, #0a1a3a 40%, #0f2847 70%, #0a1a3a 100%)" }}
      >
        <div className="flex items-center justify-between mb-1">
          <div className="flex items-center gap-3">
            <button
              onClick={() => { stopDetection(); navigate("/menu"); }}
              className="flex items-center gap-1.5 text-sm text-white/40 hover:text-white/80 transition-colors"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M19 12H5m7-7l-7 7 7 7" />
              </svg>
              Back
            </button>
          </div>
          <ProfileBar />
        </div>

        <div className="flex items-center gap-4">
          <div>
            <h1 className="text-xl font-extrabold tracking-tight text-white">{songTitle}</h1>
            <p className="text-xs text-white/40">{artistName}</p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={togglePlayback}
              className="flex items-center gap-2 px-4 py-2 rounded-full bg-sky-500 hover:bg-sky-400 text-sm font-semibold transition-all duration-200"
            >
              {songPlaying ? "⏸ Pause" : "▶ Play"}
            </button>

            <button
              onClick={listening ? stopDetection : startDetection}
              className={`flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold transition-all duration-200 ${
                listening
                  ? "bg-red-500/20 border border-red-500/30 text-red-300 hover:bg-red-500/30"
                  : "bg-green-500 hover:bg-green-400 text-white"
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${listening ? "bg-red-400 animate-pulse" : "bg-white"}`} />
              {listening ? "Stop Mic" : "Start Mic"}
            </button>
          </div>

          <div className="flex-1 flex items-center gap-2">
            <span className="text-xs text-white/40 w-10 text-right tabular-nums">{formatTime(playbackTime)}</span>
            <div className="flex-1 relative">
              <input
                type="range"
                min="0"
                max={duration || 0}
                step="0.01"
                value={playbackTime}
                onChange={handleSeek}
                disabled={!duration}
                className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed"
                style={{
                  background: `linear-gradient(to right, #0ea5e9 ${progressPercent}%, rgba(255,255,255,0.1) ${progressPercent}%)`,
                }}
              />
            </div>
            <span className="text-xs text-white/40 w-10 tabular-nums">{formatTime(duration)}</span>

            {detectedNote && (
              <div className="flex items-center gap-1.5 ml-1 px-2.5 py-1 rounded-md bg-white/5 border border-white/10">
                <span className="text-sm font-bold font-mono text-sky-300">{detectedNote}</span>
                <span className={`text-[10px] font-mono tabular-nums ${
                  Math.abs(centsOff) <= 25 ? "text-green-400" : Math.abs(centsOff) <= 50 ? "text-yellow-400" : "text-red-400"
                }`}>
                  {centsOff > 0 ? "+" : ""}{centsOff}c
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {audioSource && (
        <audio
          ref={audioElementRef}
          src={audioSource}
          onLoadedMetadata={handleLoadedMetadata}
          onTimeUpdate={handleTimeUpdate}
          onEnded={handleSongEnded}
          className="hidden"
        />
      )}

      <div className="flex-1 flex gap-0 min-h-0 overflow-hidden">
        {lyricsError ? (
          <div className="flex-1 flex items-center justify-center">
            <p className="text-red-400 text-sm">{lyricsError}</p>
          </div>
        ) : (
          <div className="flex-1 flex flex-col min-h-0 overflow-y-auto pt-2 px-3 gap-2">
            <Lyrics
              segments={lyricSegments}
              playbackTime={playbackTime}
              loading={loadingLyrics}
              error={lyricsError}
            />

            {targetNotes.length > 0 && (
              <PitchTracker
                targetNotes={targetNotes}
                playbackTime={playbackTime}
                detectedNote={detectedNote}
                centsOff={centsOff}
                currentTargetNote={currentTargetNote}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default SongPlaying;
