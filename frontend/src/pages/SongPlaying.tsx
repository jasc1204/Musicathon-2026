import React, { useEffect, useRef, useState, useCallback } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import Lyrics from "../components/Lyrics";
import PitchTracker from "../components/PitchTracker";
import usePitchAnalysis from "../hooks/usePitchAnalysis";
import { getLyrics, getRichSync, getSyncedLyrics, getSong, uploadAudio, saveSong, saveTake, mediaUrl } from "../services/api";
import { centreCancel, CentreCancelUnavailable, describeStems, type StemMethod } from "../utils/separateStems";
import { NoteEvent, LyricSegment, freqToCentsOffset, formatTime } from "../utils/music";
import { analyzeVocals } from "../utils/analyzeVocals";
import { scoreTake } from "../utils/scoreTake";
import { getSavedMicId, applySpeaker } from "../utils/audioDevices";
import useAudioDevices from "../hooks/useAudioDevices";
import useSpotifyCover from "../hooks/useSpotifyCover";
import Vinyl from "../components/Vinyl";
import DevicePickers from "../components/DevicePickers";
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
    const lineEnd = line.te != null && line.te > 0 ? line.te : (i + 1 < lines.length ? lines[i + 1].ts : line.ts + 3);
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

/** Parse a line-timed LRC body ("[mm:ss.cc]text") into lyric segments. Used when
 *  a song has line timing but not word timing — better than showing the words
 *  with no timing at all, and far better than inventing timings. */
const parseLrc = (body: string): LyricSegment[] => {
  const segments: LyricSegment[] = [];
  for (const raw of body.split("\n")) {
    const m = raw.match(/^\[(\d+):(\d+(?:[.:]\d+)?)\](.*)$/);
    if (!m) continue;
    const text = m[3].trim();
    if (!text) continue;
    segments.push({
      start: parseInt(m[1], 10) * 60 + parseFloat(m[2].replace(":", ".")),
      end: 0,
      text,
    });
  }
  segments.sort((a, b) => a.start - b.start);
  segments.forEach((s, i) => {
    s.end = i + 1 < segments.length ? segments[i + 1].start : s.start + 4;
  });
  return segments;
};

interface CentsHistoryPoint {
  time: number;
  centsOff: number;
  note: string;
  targetNote: string;
}

function downsampleCentsHistory(history: CentsHistoryPoint[], hz = 10): CentsHistoryPoint[] {
  if (history.length === 0) return [];
  const interval = 1 / hz;
  const result: CentsHistoryPoint[] = [];
  let idx = 0;
  for (let t = 0; t <= history[history.length - 1].time + interval; t += interval) {
    let best = idx;
    let bestDist = Infinity;
    while (idx < history.length && history[idx].time <= t + interval) {
      const d = Math.abs(history[idx].time - t);
      if (d < bestDist) { bestDist = d; best = idx; }
      idx++;
    }
    if (best < history.length) result.push(history[best]);
  }
  return result;
}

type PipelineStage = "idle" | "uploading" | "separating" | "analyzing" | "ready" | "error";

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

  // Recover the saved song on refresh / shared deep-link — navigation state is
  // in-memory only, so a hard load of /sing/<id> showed "Unknown Song" and an
  // Upload MP3 prompt for a song the library already has (2026-08-09 sweep).
  // Same recovery SongLobby does.
  const [recoveredSong, setRecoveredSong] = useState<SavedSong | undefined>(undefined);
  useEffect(() => {
    const id = Number(trackId);
    if (!Number.isFinite(id) || id <= 0 || trackState?.savedSong) return;
    let cancelled = false;
    getSong(id)
      .then((s) => { if (!cancelled && s) setRecoveredSong(s); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [trackId, trackState?.savedSong]);
  const savedSong = trackState?.savedSong || recoveredSong;

  const songTitle = savedSong?.track_name || trackState?.trackName || "Unknown Song";
  const artistName = savedSong?.artist_name || trackState?.artistName || "Unknown Artist";
  // Covers come from Spotify (Musixmatch usually has none) — resolve once and
  // reuse for display, the saved library row, and the feedback hand-off.
  const albumCover = useSpotifyCover(savedSong?.album_cover || trackState?.albumCover, songTitle, artistName);

  const [lyricSegments, setLyricSegments] = useState<LyricSegment[]>([]);
  // Words we have, but with no timing to scroll them by.
  const [untimedLyrics, setUntimedLyrics] = useState("");
  const [targetNotes, setTargetNotes] = useState<NoteEvent[]>([]);
  const [loadingLyrics, setLoadingLyrics] = useState(true);
  const [lyricsError, setLyricsError] = useState("");
  const [audioSource, setAudioSource] = useState<string>("");
  const [noVocalsUrl, setNoVocalsUrl] = useState<string>("");
  const [audioMode, setAudioMode] = useState<"full" | "instrumental">("full");

  // Where the karaoke (vocal-free) track came from — drives the label the singer
  // sees. "studio" only ever means real pre-separated files shipped with the song.
  const [stemMethod, setStemMethod] = useState<StemMethod | null>(null);
  const [stemNote, setStemNote] = useState("");
  const [separating, setSeparating] = useState(false);
  const [separateError, setSeparateError] = useState("");
  // Blob URLs we minted locally, so they can be revoked on unmount.
  const localStemUrlRef = useRef<string>("");
  const [debugMode, setDebugMode] = useState(false);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "`" || e.key === "~") {
        e.preventDefault();
        setDebugMode(prev => !prev);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  const [pipelineStage, setPipelineStage] = useState<PipelineStage>("idle");
  const [pipelineProgress, setPipelineProgress] = useState("");
  const [pipelinePercent, setPipelinePercent] = useState(0);
  const [revealing, setRevealing] = useState(false);
  const [micError, setMicError] = useState(false);
  const [takeStarted, setTakeStarted] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const revealTimerRef = useRef<number | null>(null);

  // Device pickers load only while the pre-song "get ready" gate is showing.
  const devices = useAudioDevices(pipelineStage === "ready" && !!audioSource && !takeStarted);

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
  const micChunksRef = useRef<Blob[]>([]);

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
    const saved = savedSong;
    if (!saved) return;
    savedSongLoaded.current = true;

    const loadSavedSong = async () => {
      const audioUrl = saved.lead_vocals_url || saved.audio_url;
      if (!audioUrl) return;

      setAudioSource(saved.audio_url);
      if (saved.no_vocals_url) {
        // Real pre-separated files that shipped with the song. We are only
        // allowed to call this "studio" because the files genuinely exist.
        setNoVocalsUrl(saved.no_vocals_url);
        setStemMethod("studio");
        setStemNote(saved.stem_note || "");
      }
      setPipelineStage("analyzing");
      setPipelinePercent(85);
      setPipelineProgress(saved.lead_vocals_url ? "Reading the vocal stem for notes..." : "Reading the track for notes...");

      try {
        const notes = await analyzeVocals(mediaUrl(audioUrl));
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedSong]);

  // Auto-run the pipeline when an MP3 was picked on the lobby and handed off
  // via navigation state — so there's no redundant upload step on this page.
  const uploadStarted = useRef(false);
  useEffect(() => {
    const file = (trackState as { uploadFile?: File } | null)?.uploadFile;
    if (!file || uploadStarted.current || trackState?.savedSong) return;
    uploadStarted.current = true;
    runPipeline(file);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
        // Best timing first: word-level, then line-level. If a song only has
        // untimed words we show nothing rather than inventing timings — a lyric
        // that scrolls to a made-up clock is worse than no lyric at all.
        const richData = await getRichSync(id);
        if (richData.richsync?.richsync_body && !cancelled) {
          setLyricSegments(parseRichSync(richData.richsync.richsync_body));
          return;
        }

        const subs = await getSyncedLyrics(id);
        if (subs.subtitle?.subtitle_body && !cancelled) {
          const segments = parseLrc(subs.subtitle.subtitle_body);
          if (segments.length) {
            setLyricSegments(segments);
            return;
          }
        }

        // Nothing timed. Confirm whether words exist at all, purely so the
        // message can be accurate about why they aren't scrolling.
        const lyricsData = await getLyrics(id);
        if (!cancelled) {
          setLyricSegments([]);
          if (lyricsData.lyrics?.lyrics_body?.trim()) {
            setUntimedLyrics(lyricsData.lyrics.lyrics_body.trim());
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
        album_cover: albumCover || "",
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

  const runPipeline = async (file: File) => {
    let uploadedAudioUrl = "";
    try {
      setPipelineStage("uploading");
      setPipelineProgress("Uploading audio...");
      setPipelinePercent(5);

      const uploadResult = await uploadAudio(file);
      uploadedAudioUrl = uploadResult.url;
      setAudioSource(uploadedAudioUrl);

      // Make the karaoke track here in the browser by cancelling the centre
      // channel. This is real work happening locally — the progress below tracks
      // it, and if it can't be done we say so rather than pretending.
      setPipelineStage("separating");
      setPipelineProgress("Removing the centre channel in your browser…");
      setPipelinePercent(35);

      try {
        const result = await centreCancel(mediaUrl(uploadResult.url));
        localStemUrlRef.current = result.url;
        setNoVocalsUrl(result.url);
        setStemMethod("centre-cancel");
        setStemNote(
          result.nearlyMono
            ? "This mix is almost entirely centre-panned, so removing the centre leaves very little behind."
            : `About ${Math.round(result.centreRatio * 100)}% of this mix sits in the centre and was cancelled.`
        );
      } catch (sepErr) {
        // Not fatal: the singer can still do a full take against the original mix.
        const why = sepErr instanceof CentreCancelUnavailable ? sepErr.message : "The centre channel could not be removed.";
        console.warn("Centre cancellation unavailable:", sepErr);
        setSeparateError(why);
        setStemMethod(null);
      }

      // Only the original upload is stored server-side; the karaoke render lives
      // in this tab as a blob and is remade next time (it costs milliseconds).
      saveSongToLibrary(uploadResult.url, "", "");

      setPipelineStage("analyzing");
      setPipelinePercent(85);
      setPipelineProgress("Reading the track for notes...");
      const notes = await analyzeVocals(mediaUrl(uploadResult.url));
      setTargetNotes(notes);

      setPipelinePercent(100);
      setPipelineStage("ready");
      setPipelineProgress("");
    } catch (err) {
      console.error("Pipeline error:", err);
      setPipelineStage("error");
      setPipelineProgress(err instanceof Error ? err.message : "That track could not be prepared. Please try again.");
      setPipelinePercent(0);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) runPipeline(file);
  };

  /**
   * Switch between the full mix and the vocal-free mix. If the song shipped with
   * real stems we just point at them; otherwise the browser renders a centre-
   * cancelled version on the spot. The spinner is genuine local work.
   */
  const chooseAudioMode = useCallback(async (mode: "full" | "instrumental") => {
    setSeparateError("");
    if (mode === "full" || noVocalsUrl) {
      setAudioMode(mode);
      return;
    }
    if (!audioSource) return;
    try {
      setSeparating(true);
      const result = await centreCancel(mediaUrl(audioSource));
      localStemUrlRef.current = result.url;
      setNoVocalsUrl(result.url);
      setStemMethod("centre-cancel");
      setStemNote(
        result.nearlyMono
          ? "This mix is almost entirely centre-panned, so removing the centre leaves very little behind."
          : `About ${Math.round(result.centreRatio * 100)}% of this mix sits in the centre and was cancelled.`
      );
      setAudioMode("instrumental");
    } catch (err) {
      setSeparateError(
        err instanceof CentreCancelUnavailable ? err.message : "The centre channel could not be removed for this track."
      );
      setAudioMode("full");
    } finally {
      setSeparating(false);
    }
  }, [audioSource, noVocalsUrl]);

  // Free the karaoke render when leaving the page.
  useEffect(() => () => {
    if (localStemUrlRef.current) URL.revokeObjectURL(localStemUrlRef.current);
  }, []);

  const handleLoadedMetadata = () => {
    if (!audioElementRef.current) return;
    setDuration(audioElementRef.current.duration || 0);
    applySpeaker(audioElementRef.current);
  };

  // playbackTime is driven entirely by the rAF loop below while the song plays.
  // The audio element's onTimeUpdate fires at an irregular, browser-throttled
  // rate from the same source (currentTime), so wiring it up only adds a second
  // redundant stream of full-page re-renders during a take.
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
    if (songPlaying) return;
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
      setMicError(false);
      performanceStartTime.current = Date.now();
      pitchAnalysis.reset();
      const audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;

      const micId = getSavedMicId();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          // Prefer (not require) the chosen device, so an unplugged mic falls
          // back to the system default instead of failing the whole take.
          ...(micId ? { deviceId: micId } : {}),
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      streamRef.current = stream;

      micChunksRef.current = [];
      if (typeof MediaRecorder !== "undefined") {
        try {
          const recorder = new MediaRecorder(stream);
          recorder.ondataavailable = (e) => {
            if (e.data && e.data.size > 0) micChunksRef.current.push(e.data);
          };
          recorder.start();
          mediaRecorderRef.current = recorder;
        } catch (e) {
          console.warn("MediaRecorder not available, mic playback disabled:", e);
        }
      }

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
      setMicError(true);
      stopDetection();
    }
  };

  const stopDetection = useCallback(() => {
    setListening(false);
    if (pitchUiRafRef.current !== null) {
      cancelAnimationFrame(pitchUiRafRef.current);
      pitchUiRafRef.current = null;
    }
    if (mediaRecorderRef.current) {
      if (mediaRecorderRef.current.state === "recording") {
        mediaRecorderRef.current.stop();
      }
      mediaRecorderRef.current = null;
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

  const endTake = useCallback(async () => {
    setSongPlaying(false);
    if (listening) {
      const records = pitchAnalysis.finalize();
      const centsHistory = pitchAnalysis.getCentsHistory() as CentsHistoryPoint[];

      let micBlob: Blob | null = null;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
        micBlob = await new Promise<Blob | null>((resolve) => {
          const recorder = mediaRecorderRef.current!;
          const chunks = micChunksRef.current;
          recorder.onstop = () => {
            if (chunks.length > 0) {
              resolve(new Blob(chunks, { type: "audio/webm" }));
            } else {
              resolve(null);
            }
          };
          recorder.stop();
        });
      }

      stopDetection();
      const takeScore = scoreTake(records, centsHistory, targetNotes, lyricSegments, duration);
      const trackIdNum = parseInt(trackId || "0", 10);

      let micRecordingUrl = "";
      if (micBlob && micBlob.size > 0) {
        try {
          const micFile = new File([micBlob], `mic_${Date.now()}.webm`, { type: "audio/webm" });
          const uploadResult = await uploadAudio(micFile);
          micRecordingUrl = uploadResult.url;
        } catch (e) {
          console.error("Failed to upload mic recording:", e);
        }
      }

      const downsampledHistory = downsampleCentsHistory(centsHistory, 10);

      let savedTakeId: number | undefined;
      try {
        const result = await saveTake({
          musixmatch_track_id: trackIdNum,
          pitch_score: takeScore.pitch_score,
          stability_score: takeScore.stability_score,
          timing_score: takeScore.timing_score,
          vibrato_pct: takeScore.vibrato_pct,
          breath_gaps: takeScore.breath_gaps,
          overall_score: takeScore.overall_score,
          problem_spots: takeScore.problem_spots as any,
          segment_scores: takeScore.segment_scores as any,
          duration,
          mic_recording_url: micRecordingUrl,
          cents_history: JSON.stringify(downsampledHistory),
          target_notes: JSON.stringify(targetNotes),
        });
        savedTakeId = result.id;
      } catch (e) {
        console.error("Failed to save take:", e);
      }
      navigate(`/feedback/${trackId}`, {
        state: {
          songTitle,
          artistName,
          albumName: trackState?.albumName,
          albumCover,
          hasSubtitles: trackState?.hasSubtitles,
          hasRichsync: trackState?.hasRichsync,
          savedSong,
          audioSource,
          micRecordingUrl,
          pitchRecords: records,
          centsHistory,
          duration,
          targetNotes,
          takeScore,
          takeId: savedTakeId,
          lyricSegments,
        },
      });
    }
  }, [listening, pitchAnalysis, stopDetection, targetNotes, lyricSegments, duration, trackId, songTitle, artistName, trackState, savedSong, navigate, audioSource]);

  const handleSongEnded = () => {
    endTake();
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

  // Started from the "get ready" gate (after the user confirms mic/speaker),
  // rather than auto-playing — so device selection is a required first step.
  // A 3-2-1 countdown runs first so the track doesn't start the instant the
  // button is pressed.
  const handleStart = () => {
    if (!audioSource) return;
    setTakeStarted(true);
    setCountdown(3);
  };

  const beginPlayback = () => {
    const audio = audioElementRef.current;
    applySpeaker(audio);
    if (audio) {
      audio.play().then(() => {
        setSongPlaying(true);
        startDetection();
      }).catch(() => {
        setSongPlaying(false);
        startDetection();
      });
    } else {
      startDetection();
    }
  };

  // Tick the countdown down once per second; when it hits zero, start the take.
  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      beginPlayback();
      setCountdown(null);
      return;
    }
    const t = window.setTimeout(() => setCountdown((c) => (c === null ? null : c - 1)), 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countdown]);

  useEffect(() => {
    if (pipelineStage !== "ready") return;
    setRevealing(true);
    if (revealTimerRef.current) clearTimeout(revealTimerRef.current);
    revealTimerRef.current = window.setTimeout(() => setRevealing(false), 900);
    return () => {
      if (revealTimerRef.current) { clearTimeout(revealTimerRef.current); revealTimerRef.current = null; }
    };
  }, [pipelineStage]);

  const progressPercent = duration > 0 ? (playbackTime / duration) * 100 : 0;

  const isPipelineWorking = pipelineStage !== "idle" && pipelineStage !== "ready" && pipelineStage !== "error";

return (
    <div className={`w-full h-screen bg-black flex flex-col overflow-hidden ${revealing ? "shadow-reveal" : ""}`}>
      {/* Loading overlay — full screen, covers the half-built page during pipeline */}
      {isPipelineWorking && (
        <div className={`fixed inset-0 z-40 bg-[#04060a] flex flex-col items-center justify-center ${revealing ? "overlay-fade-out" : ""}`}>
          <button
            onClick={() => { if (listening) endTake(); navigate(-1); }}
            className="absolute top-4 left-4 flex items-center gap-2 px-3 py-1.5 rounded-lg text-white/60 hover:text-white bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.06] hover:border-white/15 text-xs font-semibold transition-colors"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M19 12H5m7-7l-7 7 7 7" />
            </svg>
            Back
          </button>

          <div className="text-center px-6 max-w-md">
            <h2 className="text-2xl font-extrabold tracking-tight text-white mb-1">{songTitle}</h2>
            <p className="text-sm text-white/40 mb-8">{artistName}</p>

            {/* Equalizer bars — musical loading indicator */}
            <div className="flex items-end justify-center gap-1.5 mb-8 h-8">
              <div className="eq-bar" />
              <div className="eq-bar" />
              <div className="eq-bar" />
              <div className="eq-bar" />
              <div className="eq-bar" />
              <div className="eq-bar" />
              <div className="eq-bar" />
            </div>

            <p className="text-xs text-sky-200/70 mb-4 min-h-[1em]">{pipelineProgress}</p>

            <div className="w-56 mx-auto h-1 rounded-full bg-white/[0.04] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-600 via-sky-400 to-cyan-300 transition-all duration-500"
                style={{ width: `${pipelinePercent}%` }}
              />
            </div>
          </div>

          {/* Every step above runs on this device — say so, rather than crediting
              a service that is not involved. */}
          <p className="absolute bottom-6 left-1/2 -translate-x-1/2 text-[10px] tracking-wide text-white/25">
            Processed in your browser
          </p>
        </div>
      )}

      {/* Vignette — darkness recedes from center during reveal */}
      {revealing && (
        <div className="fixed inset-0 z-40 pointer-events-none vignette-contract" />
      )}

      {/* Pre-song gate — required device check, centered, before playback */}
      {pipelineStage === "ready" && audioSource && !takeStarted && (
        <div className="fixed inset-0 z-40 bg-[#04060a]/95 backdrop-blur-sm flex flex-col items-center justify-center px-6">
          <button
            onClick={() => navigate("/menu")}
            className="absolute top-4 left-4 flex items-center gap-2 text-white/30 hover:text-white/60 text-xs font-semibold transition-colors"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M19 12H5m7-7l-7 7 7 7" /></svg>
            Back
          </button>

          <div className="w-full max-w-sm">
            <div className="flex flex-col items-center text-center mb-7">
              {albumCover ? (
                <img src={albumCover} alt="" className="w-20 h-20 rounded-2xl object-cover border border-white/10 shadow-xl shadow-black/50 mb-4" />
              ) : (
                <Vinyl className="w-20 h-20 rounded-2xl border border-white/10 shadow-xl shadow-black/50 mb-4" />
              )}
              <p className="text-[10px] font-bold uppercase tracking-[0.25em] text-sky-400/60 mb-2">Get ready</p>
              <h2 className="text-xl font-extrabold tracking-tight text-white">{songTitle}</h2>
              <p className="text-sm text-white/40">{artistName}</p>
            </div>

            <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-5 mb-4">
              <p className="text-[11px] uppercase tracking-[0.2em] text-white/25 font-bold mb-4">Check your devices</p>
              <DevicePickers {...devices} />
            </div>

            {/* Which mix to sing against. The label under it names exactly how the
                vocal-free version was produced — never implying a service ran. */}
            <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-5 mb-5">
              <p className="text-[11px] uppercase tracking-[0.2em] text-white/25 font-bold mb-3">Backing track</p>
              <div className="flex gap-2">
                {([
                  { key: "full" as const, label: "Full mix" },
                  { key: "instrumental" as const, label: "Vocals removed" },
                ]).map((opt) => (
                  <button
                    key={opt.key}
                    onClick={() => chooseAudioMode(opt.key)}
                    disabled={separating}
                    className={`flex-1 py-2 rounded-xl text-[13px] font-semibold border transition-colors disabled:opacity-50 ${
                      audioMode === opt.key
                        ? "bg-sky-500/20 border-sky-400/40 text-sky-100"
                        : "bg-white/[0.03] border-white/[0.08] text-white/45 hover:text-white/80"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {separating && (
                <p className="mt-3 flex items-center gap-2 text-[11px] text-sky-200/70">
                  <span className="w-3 h-3 border-2 border-sky-300/60 border-t-transparent rounded-full animate-spin" />
                  Subtracting the stereo channels…
                </p>
              )}

              {!separating && separateError && (
                <p className="mt-3 text-[11px] text-amber-200/80">{separateError}</p>
              )}

              {!separating && !separateError && audioMode === "instrumental" && stemMethod && (
                <div className="mt-3">
                  <p className="text-[11px] font-semibold text-sky-200/80">
                    {describeStems(stemMethod).label}
                  </p>
                  <p className="text-[10px] leading-relaxed text-white/35 mt-0.5">
                    {stemNote || describeStems(stemMethod).detail}
                  </p>
                </div>
              )}
            </div>

            <button
              onClick={handleStart}
              className="w-full py-4 rounded-2xl text-lg font-bold bg-sky-500/15 border border-sky-500/30 text-sky-100 hover:bg-sky-500/25 hover:border-sky-400/45 transition-all duration-200 hover:scale-[1.01] active:scale-[0.99] flex items-center justify-center gap-2.5"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" className="text-sky-300"><path d="M8 5v14l11-7z" /></svg>
              Start Singing
            </button>
            <p className="text-[11px] text-white/25 text-center mt-3">The song starts as soon as you press play, so pick the right mic first.</p>
          </div>
        </div>
      )}

      {/* Countdown — 3-2-1 before the track starts */}
      {countdown !== null && countdown > 0 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#04060a]/70 backdrop-blur-sm pointer-events-none">
          <span
            key={countdown}
            className="countdown-pop font-black text-sky-200 tabular-nums leading-none"
            style={{ fontSize: "9rem", textShadow: "0 0 50px rgba(56,189,248,0.55)" }}
          >
            {countdown}
          </span>
        </div>
      )}

      {/* Header */}
      <div
        className="relative shrink-0 px-6 py-3"
        style={{ background: "linear-gradient(180deg, #0a1c33 0%, #050e1c 100%)" }}
      >
        {/* top sheen + hairline accent glow along the bottom edge */}
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/10 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-sky-400/50 to-transparent" />
        <div className="flex items-center gap-3">
          <button
            onClick={() => { if (listening) endTake(); navigate("/menu"); }}
            className="flex items-center justify-center w-9 h-9 rounded-xl bg-white/[0.04] border border-white/[0.08] text-white/50 hover:text-white hover:bg-white/[0.08] hover:border-white/20 transition-all duration-200 -ml-1 shrink-0"
            aria-label="Back"
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M15 18l-6-6 6-6" />
            </svg>
          </button>
          {albumCover && (
            <img
              src={albumCover}
              alt=""
              className="w-11 h-11 rounded-lg object-cover ring-1 ring-white/15 shadow-lg shadow-black/40 flex-shrink-0"
            />
          )}
          <div className="min-w-0">
            <h1 className="text-xl font-extrabold tracking-tight text-white truncate leading-tight">{songTitle}</h1>
            <p className="text-xs text-white/45 truncate">{artistName}</p>
          </div>
          {listening && (
            <div className="hidden sm:flex items-center gap-1.5 ml-1 px-2.5 py-1 rounded-full bg-red-500/10 border border-red-500/25 flex-shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-red-400 animate-pulse" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-red-300">Rec</span>
            </div>
          )}

          <div className="ml-auto flex items-center gap-3">
            {!audioSource && !isPipelineWorking && pipelineStage !== "error" && (
              <label
                className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold text-white cursor-pointer transition-all duration-200 hover:scale-[1.03] active:scale-[0.98]"
                style={{ background: "linear-gradient(135deg, rgba(56,189,248,0.28), rgba(37,99,235,0.28))", border: "1px solid rgba(56,189,248,0.35)", boxShadow: "0 4px 18px -5px rgba(56,189,248,0.5)" }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-sky-200">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" />
                </svg>
                Upload MP3
                <input type="file" accept="audio/*" onChange={handleFileUpload} className="hidden" />
              </label>
            )}

            {pipelineStage === "error" && (
              <div className="flex items-center gap-3">
                <span className="text-sm text-red-300 truncate max-w-xs">{pipelineProgress}</span>
                <label
                  className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold text-white cursor-pointer transition-all duration-200 hover:scale-[1.03] active:scale-[0.98]"
                  style={{ background: "linear-gradient(135deg, rgba(56,189,248,0.28), rgba(37,99,235,0.28))", border: "1px solid rgba(56,189,248,0.35)", boxShadow: "0 4px 18px -5px rgba(56,189,248,0.5)" }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-sky-200">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" />
                  </svg>
                  Retry
                  <input type="file" accept="audio/*" onChange={(e) => { setPipelineStage("idle"); setPipelineProgress(""); handleFileUpload(e); }} className="hidden" />
                </label>
              </div>
            )}

            {isPipelineWorking && (
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-3 h-3 border-2 border-sky-400/70 border-t-transparent rounded-full animate-spin flex-shrink-0" />
                <span className="text-xs text-sky-200/80 truncate max-w-[260px]">{pipelineProgress}</span>
              </div>
            )}

            {pipelineStage === "ready" && (
              <div className="flex items-center gap-2">
                {listening && (
                  <button
                    onClick={endTake}
                    className="flex items-center gap-2 px-5 py-2 rounded-xl text-sm font-semibold text-white transition-all duration-200 hover:scale-[1.03] active:scale-[0.98]"
                    style={{ background: "linear-gradient(135deg, rgba(244,63,94,0.32), rgba(220,38,38,0.26))", border: "1px solid rgba(248,113,113,0.4)", boxShadow: "0 4px 18px -5px rgba(244,63,94,0.5)" }}
                  >
                    <span className="w-2 h-2 rounded-full bg-red-300 animate-pulse shadow-[0_0_8px_rgba(248,113,113,0.8)]" />
                    Finish Take
                  </button>
                )}
                {songPlaying && !listening && (
                  <span className="text-xs text-white/30 animate-pulse">Starting mic...</span>
                )}
                {/* Only flag instrumental mode — "Full Mix" is the default and
                    just added clutter next to the Finish Take button. The wording
                    states which method produced the track being sung against. */}
                {audioMode === "instrumental" && noVocalsUrl && stemMethod && (
                  <span
                    className="text-[10px] text-sky-300/40 uppercase tracking-wider"
                    title={stemNote || describeStems(stemMethod).detail}
                  >
                    {stemMethod === "studio" ? "Studio stem" : "Centre removed"}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Bar row: loading bar during pipeline, seek bar when ready */}
        {(isPipelineWorking || pipelineStage === "ready") && (
          <div className="flex items-center gap-2 mt-2">
            {isPipelineWorking ? (
              <div className="flex-1 h-1 rounded-full bg-white/[0.04] overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-600 via-sky-400 to-cyan-300 transition-all duration-500"
                  style={{ width: `${pipelinePercent}%` }}
                />
              </div>
            ) : (
              <>
                <span className="text-[11px] text-white/35 w-10 text-right tabular-nums font-mono">{formatTime(playbackTime)}</span>
                <div className="flex-1 relative">
                  <input
                    type="range"
                    min="0"
                    max={duration || 0}
                    step="0.01"
                    value={playbackTime}
                    onChange={handleSeek}
                    disabled={!duration || songPlaying}
                    className={`seek-bar w-full h-1 rounded-full ${songPlaying ? "pointer-events-none" : "cursor-pointer"} disabled:opacity-40`}
                    style={{
                      background: `linear-gradient(to right, #0ea5e9 ${progressPercent}%, rgba(255,255,255,0.06) ${progressPercent}%)`,
                    }}
                  />
                </div>
                <span className="text-[11px] text-white/35 w-10 tabular-nums font-mono">{formatTime(duration)}</span>
              </>
            )}
          </div>
        )}
      </div>

      {micError && pipelineStage === "ready" && (
        <div className="flex-shrink-0 px-6 py-2 bg-amber-500/10 border-b border-amber-500/15 flex items-center gap-3">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-amber-300 flex-shrink-0">
            <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" /><path d="M19 10v2a7 7 0 0 1-14 0v-2" /><line x1="12" y1="19" x2="12" y2="23" /><line x1="8" y1="23" x2="16" y2="23" />
          </svg>
          <span className="text-xs text-amber-200/90 flex-1">Microphone unavailable — pitch scoring is disabled for this take. Check your browser mic permissions.</span>
          <button
            onClick={() => { setMicError(false); startDetection(); }}
            className="text-xs font-semibold text-amber-200 hover:text-white px-3 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/20 transition-all"
          >
            Retry mic
          </button>
        </div>
      )}

      {audioSource && (
        <audio
          ref={audioElementRef}
          src={mediaUrl(audioMode === "instrumental" && noVocalsUrl ? noVocalsUrl : audioSource)}
          onLoadedMetadata={handleLoadedMetadata}
          onEnded={handleSongEnded}
          className="hidden"
        />
      )}

      <div className="flex-1 flex flex-col gap-3 min-h-0 overflow-hidden pt-3 px-4 pb-4">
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
          <>
            <div
              className="flex-shrink-0 rounded-2xl border border-white/[0.06] overflow-hidden py-1"
              style={{ background: "linear-gradient(180deg, rgba(10,22,40,0.45) 0%, rgba(2,6,12,0.55) 100%)" }}
            >
              {!loadingLyrics && lyricSegments.length === 0 && untimedLyrics ? (
                // Words without timing: shown once, static. Scrolling them to an
                // invented clock would teach the singer the wrong entry points.
                <div className="px-4 py-3">
                  <p className="text-[10px] uppercase tracking-[0.2em] text-white/25 font-bold mb-1.5">
                    Lyrics · not timed for this track
                  </p>
                  <p className="text-sm text-white/55 leading-relaxed whitespace-pre-line max-h-24 overflow-y-auto">
                    {untimedLyrics}
                  </p>
                </div>
              ) : (
                <Lyrics
                  segments={lyricSegments}
                  playbackTime={playbackTime}
                  loading={loadingLyrics}
                  error={lyricsError}
                  debug={debugMode}
                />
              )}
            </div>

            {targetNotes.length > 0 && (
              <div className="flex-1 min-h-0">
                <PitchTracker
                  targetNotes={targetNotes}
                  playbackTime={playbackTime}
                  detectedNote={detectedNote}
                  centsOff={centsOff}
                  currentTargetNote={currentTargetNote}
                />
              </div>
            )}
          </>
        )}
      </div>
      {debugMode && (
        <div className="fixed bottom-0 left-0 right-0 bg-black/90 text-[10px] font-mono text-green-400 p-2 z-50 max-h-32 overflow-y-auto">
          <div>t={playbackTime.toFixed(2)} note={currentTargetNote ? `${currentTargetNote.note} ${currentTargetNote.start.toFixed(2)}-${currentTargetNote.end.toFixed(2)}` : "none"}</div>
          <div>segments={lyricSegments.length} notes={targetNotes.length} detected={detectedNote ?? "-"} cents={centsOff}</div>
          {lyricSegments.filter(s => s.words).flatMap(s => s.words!).filter(w => playbackTime >= w.start - 0.5 && playbackTime <= w.end + 0.5).slice(0, 5).map((w, i) => (
            <div key={i}>"{w.text}" {w.start.toFixed(2)}-{w.end.toFixed(2)} {(w.end - w.start).toFixed(2)}s {playbackTime >= w.start && playbackTime < w.end ? " ACTIVE" : ""}</div>
          ))}
        </div>
      )}
    </div>
  );
};

export default SongPlaying;
