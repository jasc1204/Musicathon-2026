const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export const noteToFreq = (note: string): number | null => {
  const match = note.match(/^([A-G]#?)(\d+)$/);
  if (!match) return null;
  const [, name, octaveText] = match;
  const semitone = NOTE_NAMES.indexOf(name);
  const octave = Number(octaveText);
  if (semitone === -1 || !Number.isFinite(octave)) return null;
  const midi = (octave + 1) * 12 + semitone;
  return 440 * Math.pow(2, (midi - 69) / 12);
};

// Fold a cents offset into the nearest octave, i.e. the range [-600, +600].
// Pitch detectors (and singers) frequently land an octave away from the target
// while singing the correct pitch class. An un-folded offset reads as ~±1200¢
// — scored as catastrophically off and drawn as a flat line pinned to the floor
// of the lane — even though the note is "right". Folding only changes values
// beyond 6 semitones, so ordinary in-tune singing is untouched.
export const foldCentsToOctave = (cents: number): number =>
  cents - 1200 * Math.round(cents / 1200);

export const freqToCentsOffset = (freq: number, targetNote: string): number => {
  const target = noteToFreq(targetNote);
  if (!Number.isFinite(freq) || freq <= 0 || target === null || target <= 0) return 0;
  return foldCentsToOctave(Math.round(1200 * Math.log2(freq / target)));
};

// Turn a raw cents-offset into plain language a singer actually understands.
// Reference: 100 cents = one semitone (half-step), 50 cents = a quarter-step.
export const centsDescriptor = (cents: number): string => {
  const a = Math.abs(Math.round(cents));
  if (a <= 15) return "spot on";
  const dir = cents > 0 ? "sharp" : "flat";
  if (a <= 35) return `slightly ${dir}`;
  if (a <= 50) return `noticeably ${dir}`;
  return `off-key (${cents > 0 ? "too high" : "too low"})`;
};

export const formatTime = (seconds: number): string => {
  if (!Number.isFinite(seconds)) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
};

export interface NoteEvent {
  start: number;
  end: number;
  note: string;
  duration?: number;
  vibrato?: boolean;
  slide_in?: boolean;
  slide_out?: boolean;
  is_ornament?: boolean;
  is_staccato?: boolean;
}

export interface LyricSegment {
  start: number;
  end: number;
  text: string;
  words?: Array<{ start: number; end: number; text: string }>;
}

export interface SongData {
  song: string;
  model: string;
  notes: NoteEvent[];
  lyric_segments: LyricSegment[];
  frontend_audio_path: string;
  sample_rate?: number;
  note_count?: number;
}

export interface MusixmatchTrack {
  track_id: number;
  track_name: string;
  artist_name: string;
  album_name?: string;
  track_share_url?: string;
  commontrack_id?: number;
  has_lyrics?: number;
  has_subtitles?: number;
}

export interface MusixmatchLyrics {
  lyrics_id: number;
  lyrics_body: string;
  language: string;
  explicit?: number;
}

export interface MusixmatchSubtitles {
  subtitle_id: number;
  subtitle_body: string;
  language: string;
}

export interface CoachFeedback {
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

export interface TranslationResult {
  original_language: string;
  target_language: string;
  translated_segments: LyricSegment[];
  translated_text: string;
}
