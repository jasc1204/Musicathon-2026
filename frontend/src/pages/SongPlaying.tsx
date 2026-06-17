import React, { useEffect, useRef, useState, useCallback } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import Lyrics from "../components/Lyrics";
import PitchTracker from "../components/PitchTracker";
import ProfileBar from "../components/ProfileBar";
import usePitchAnalysis from "../hooks/usePitchAnalysis";
import { getLyrics, getRichSync, lalalUpload, lalalSeparate, lalalCheck, uploadAudio, saveSong } from "../services/api";
import { NoteEvent, LyricSegment, freqToCentsOffset, formatTime } from "../utils/music";
import { analyzeVocals } from "../utils/analyzeVocals";
import type { SavedSong } from "../services/api";

interface RichSyncLine {
  ts: number;
  te: number;
  l: Array<{ c: string; o: number }>;
  x?: string;
}

const parseRichSync = (body: string): LyricSegment[] => {
  const lines: RichSyncLine[] = JSON.parse(body);
  const segments: LyricSegment[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const text = (line.x || line.l.map((w) => w.c).join("")).trim();
    if (!text) continue;
    const lineEnd = line.te || (i + 1 < lines.length ? lines[i + 1].ts : line.ts + 3);
    const words: Array<{ start: number; end: number; text: string }> = [];
    for (let j = 0; j < line.l.length; j++) {
      const w = line.l[j];
      if (!w.c.trim()) continue;
      const wordStart = line.ts + w.o;
      let wordEnd = lineEnd;
      for (let k = j + 1; k < line.l.length; k++) {
        if (line.l[k].c.trim()) {
          wordEnd = line.ts + line.l[k].o;
          break;
        }
      }
      words.push({ start: wordStart, end: wordEnd, text: w.c });
    }
    if (words.length === 0) {
      segments.push({ start: line.ts, end: lineEnd, text });
    } else {
      segments.push({ start: line.ts, end: lineEnd, text, words });
    }
  }
  return segments;
};

type PipelineStage = "idle" | "uploading" | "separating" | "analyzing" | "ready";

const SongPlaying = (): React.ReactElement => {
  const { trackId } = useParams<{ trackId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const trackState = location.state as {
    trackName?: string;
    artistName?: string;
    albumName?: string;
    albumCover?: string;
    hasSubtitles?: boolean;
    hasRichsync?: boolean;
    savedSong?: SavedSong;
  } | null;

  const songTitle = trackState?.trackName || "Unknown Song";
  const artistName = trackState?.artistName || "Unknown Artist";

  const [lyricSegments, setLyricSegments] = useState<LyricSegment[]>([]);
  const [targetNotes, setTargetNotes] = useState<NoteEvent[]>([]);
  const [loadingLyrics, setLoadingLyrics] = useState(true);
  const [lyricsError, setLyricsError] = useState("");
  const [audioSource, setAudioSource] = useState<string>("");
  const [noVocalsUrl, setNoVocalsUrl] = useState<string>("");
  const [audioMode, setAudioMode] = useState<"full" | "instrumental">("full");
  const [pipelineStage, setPipelineStage] = useState<PipelineStage>("idle");
  const [pipelineProgress, setPipelineProgress] = useState("");
  const [pipelinePercent, setPipelinePercent] = useState(0);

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

  const latestPitchRef = useRef<{
    detectedNote: string | null;
    centsOff: number;
    micVibrato: boolean;
  }>({ detectedNote: null, centsOff: 0, micVibrato: false });
  const pitchUiRafRef = useRef<number | null>(null);

  const pitchAnalysis = usePitchAnalysis();
  const performanceStartTime = useRef<number>(0);
  const savedSongLoaded = useRef(false);

  useEffect(() => {
    if (savedSongLoaded.current) return;
    const saved = trackState?.savedSong;
    if (!saved) return;
    savedSongLoaded.current = true;

    const loadSavedSong = async () => {
      const audioUrl = saved.lead_vocals_url || saved.audio_url;
      if (!audioUrl) return;

      setAudioSource(saved.audio_url);
      if (saved.no_vocals_url) setNoVocalsUrl(saved.no_vocals_url);
      setPipelineStage("analyzing");
      setPipelinePercent(85);
      setPipelineProgress(saved.lead_vocals_url ? "Loading saved lead vocals..." : "Loading saved audio...");

      try {
        const notes = await analyzeVocals(audioUrl);
        setTargetNotes(notes);
        setPipelinePercent(100);
        setPipelineStage("ready");
        setPipelineProgress("");
      } catch (err) {
        console.error("Failed to analyze saved song:", err);
        setPipelineStage("idle");
        setPipelineProgress("");
        setPipelinePercent(0);
      }
    };

    loadSavedSong();
  }, [trackState?.savedSong]);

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
        const richData = await getRichSync(id);
        if (richData.richsync?.richsync_body && !cancelled) {
          const segments = parseRichSync(richData.richsync.richsync_body);
          setLyricSegments(segments);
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

  const saveSongToLibrary = async (audioUrl: string, leadVocalsUrl: string, noVocalsUrlArg: string = "") => {
    try {
      await saveSong({
        musixmatch_track_id: parseInt(trackId || "0", 10),
        track_name: songTitle,
        artist_name: artistName,
        album_name: trackState?.albumName || "",
        album_cover: trackState?.albumCover || "",
        audio_url: audioUrl,
        lead_vocals_url: leadVocalsUrl,
        no_vocals_url: noVocalsUrlArg,
        has_richsync: trackState?.hasRichsync ? 1 : 0,
        has_subtitles: trackState?.hasSubtitles ? 1 : 0,
      });
    } catch (e) {
      console.error("Failed to save song:", e);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    let uploadedAudioUrl = "";
    try {
      setPipelineStage("uploading");
      setPipelineProgress("Uploading audio...");
      setPipelinePercent(5);

      const uploadResult = await uploadAudio(file);
      uploadedAudioUrl = uploadResult.url;
      setAudioSource(uploadedAudioUrl);

      setPipelineStage("separating");
      setPipelineProgress("Uploading to LALAL.AI...");
      setPipelinePercent(10);

      const lalalUploadResult = await lalalUpload(file);
      const sourceId = lalalUploadResult.id;

      setPipelineProgress("Extracting lead vocals + backing...");
      setPipelinePercent(15);
      const sepResult = await lalalSeparate(sourceId, "vocals", "lead_back");
      const taskId = sepResult.task_id;

      let leadVocalsUrl = "";
      let noVocalsUrl = "";
      for (let i = 0; i < 60; i++) {
        await new Promise((r) => setTimeout(r, 3000));
        let checkResult: Record<string, { status: string; progress?: number; result?: { tracks: Array<{ label: string; local_url?: string }> } }>;
        try {
          checkResult = await lalalCheck([taskId]);
        } catch (e) {
          setPipelineProgress(`Separating vocals... check failed, retrying (${i * 3}s)`);
          continue;
        }
        const taskData = checkResult[taskId];

        if (!taskData) {
          setPipelineProgress(`Separating vocals... waiting (${i * 3}s)`);
          continue;
        }

        if (taskData.status === "success" && taskData.result?.tracks) {
          for (const track of taskData.result.tracks) {
            if (track.label === "vocals@0" && track.local_url) {
              leadVocalsUrl = track.local_url;
            }
            if ((track.label === "no_vocals" || track.label === "mix_no_lead") && track.local_url) {
              noVocalsUrl = track.local_url;
            }
          }
          console.log("[LALAL] Separation complete. leadVocalsUrl:", leadVocalsUrl, "noVocalsUrl:", noVocalsUrl);
          break;
        }
        if (taskData.status === "error" || taskData.status === "cancelled") {
          throw new Error("LALAL.AI separation failed");
        }
        const pct = taskData.progress ?? 0;
        const displayPct = 15 + Math.round(pct * 0.65);
        setPipelinePercent(displayPct);
        setPipelineProgress(`Separating vocals... ${pct}%`);
      }

      if (noVocalsUrl) setNoVocalsUrl(noVocalsUrl);

      saveSongToLibrary(uploadResult.url, leadVocalsUrl, noVocalsUrl);

      const analyzeUrl = leadVocalsUrl || uploadResult.url;
      setPipelineStage("analyzing");
      setPipelinePercent(85);
      setPipelineProgress(leadVocalsUrl ? "Analyzing lead vocals for notes..." : "Analyzing original audio for notes...");
      const notes = await analyzeVocals(analyzeUrl);
      setTargetNotes(notes);

      setPipelinePercent(100);
      setPipelineStage("ready");
      setPipelineProgress("");
    } catch (err) {
      console.error("Pipeline error:", err);
      if (!uploadedAudioUrl) {
        setPipelineStage("idle");
        setPipelineProgress("Upload failed. Please try again.");
        setPipelinePercent(0);
        return;
      }
      try {
        setPipelineStage("analyzing");
        setPipelineProgress("LALAL failed — analyzing original audio directly...");
        const notes = await analyzeVocals(uploadedAudioUrl);
        setTargetNotes(notes);
        setPipelinePercent(100);
        setPipelineStage("ready");
        setPipelineProgress("");
      } catch {
        setPipelineStage("idle");
        setPipelineProgress("");
        setPipelinePercent(0);
      }
    }
  };

  const handleSkipLALAL = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setPipelineStage("uploading");
      setPipelineProgress("Uploading audio...");
      setPipelinePercent(10);
      const uploadResult = await uploadAudio(file);
      setAudioSource(uploadResult.url);

      setPipelineStage("analyzing");
      setPipelinePercent(50);
      setPipelineProgress("Analyzing audio for notes...");

      saveSongToLibrary(uploadResult.url, "");

      const notes = await analyzeVocals(uploadResult.url);
      setTargetNotes(notes);

      setPipelinePercent(100);
      setPipelineStage("ready");
      setPipelineProgress("");
    } catch (err) {
      console.error("Upload/analyze error:", err);
      setPipelineStage("idle");
      setPipelineProgress("");
      setPipelinePercent(0);
    }
  };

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
          albumName: trackState?.albumName,
          albumCover: trackState?.albumCover,
          hasSubtitles: trackState?.hasSubtitles,
          hasRichsync: trackState?.hasRichsync,
          savedSong: trackState?.savedSong,
          pitchRecords: records,
          centsHistory: pitchAnalysis.getCentsHistory(),
          duration,
          targetNotes,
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

  const isPipelineWorking = pipelineStage !== "idle" && pipelineStage !== "ready";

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

          {!audioSource && (
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-2 px-4 py-2 rounded-full bg-sky-900 hover:bg-sky-800 text-sm font-semibold transition-all duration-200 cursor-pointer">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" />
                </svg>
                Upload MP3
                <input type="file" accept="audio/*" onChange={handleFileUpload} className="hidden" disabled={isPipelineWorking} />
              </label>
              <label className="flex items-center gap-2 px-4 py-2 rounded-full bg-white/[0.05] border border-white/10 hover:bg-white/[0.08] text-sm font-semibold text-white/60 transition-all duration-200 cursor-pointer">
                Skip LALAL
                <input type="file" accept="audio/*" onChange={handleSkipLALAL} className="hidden" disabled={isPipelineWorking} />
              </label>
            </div>
          )}

          {isPipelineWorking && (
             <div className="w-full space-y-2">
               <div className="flex items-center gap-2">
                 <div className="w-3 h-3 border-2 border-sky-400 border-t-transparent rounded-full animate-spin" />
                 <span className="text-xs text-sky-300">{pipelineProgress}</span>
               </div>
               <div className="w-full h-1.5 rounded-full bg-white/5 overflow-hidden">
                 <div
                   className="h-full rounded-full bg-gradient-to-r from-sky-500 to-sky-300 transition-all duration-500"
                   style={{ width: `${pipelinePercent}%` }}
                 />
               </div>
             </div>
           )}

          {audioSource && (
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

              {noVocalsUrl && (
                <button
                  onClick={() => {
                    const next = audioMode === "full" ? "instrumental" : "full";
                    setAudioMode(next);
                    const wasPlaying = songPlaying;
                    const currentTime = audioElementRef.current?.currentTime ?? 0;
                    if (audioElementRef.current) {
                      audioElementRef.current.src = next === "instrumental" ? noVocalsUrl : audioSource;
                      audioElementRef.current.currentTime = currentTime;
                      if (wasPlaying) audioElementRef.current.play();
                    }
                  }}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-semibold transition-all duration-200 ${
                    audioMode === "instrumental"
                      ? "bg-purple-500/20 border border-purple-500/30 text-purple-300"
                      : "bg-white/[0.05] border border-white/10 text-white/50 hover:text-white/80"
                  }`}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
                  </svg>
                  {audioMode === "instrumental" ? "Instrumental" : "Full Mix"}
                </button>
              )}
            </div>
          )}

          {audioSource && (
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
          )}

          {targetNotes.length > 0 && (
            <span className="text-xs text-sky-400/60">{targetNotes.length} notes detected</span>
          )}
        </div>
      </div>

      {audioSource && (
        <audio
          ref={audioElementRef}
          src={audioMode === "instrumental" && noVocalsUrl ? noVocalsUrl : audioSource}
          onLoadedMetadata={handleLoadedMetadata}
          onTimeUpdate={handleTimeUpdate}
          onEnded={handleSongEnded}
          className="hidden"
        />
      )}

      <div className="flex-1 flex gap-0 min-h-0 overflow-hidden">
        {!audioSource ? (
          <div className="flex-1 flex items-center justify-center">
            <div className="text-center space-y-3">
              <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-white/10 mx-auto">
                <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
              </svg>
              <p className="text-sm text-white/30">Upload the official MP3 of this song to start practicing</p>
              <p className="text-xs text-white/15">Use the official release for synced lyrics to align correctly</p>
            </div>
          </div>
        ) : lyricsError ? (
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
