import type { NoteEvent } from "./music";
import type { SegmentScore } from "./scoreTake";
import type { TakeData } from "../services/api";

export interface CentsPoint {
  time: number;
  centsOff: number;
  note: string;
  targetNote: string;
}

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export function noteToMidi(note: string): number | null {
  const m = note.match(/^([A-G]#?)(-?\d+)$/);
  if (!m) return null;
  const idx = NOTE_NAMES.indexOf(m[1]);
  if (idx === -1) return null;
  return (parseInt(m[2], 10) + 1) * 12 + idx;
}

export function midiToNote(midi: number): string {
  const r = Math.round(midi);
  const idx = ((r % 12) + 12) % 12;
  const oct = Math.floor(r / 12) - 1;
  return NOTE_NAMES[idx] + oct;
}

// ---- Highlights ----
export interface Highlights {
  bestLine: SegmentScore | null;
  worstLine: SegmentScore | null;
  longestStreakSec: number;
}

const lineAvg = (s: SegmentScore) => (s.pitch_score + s.stability_score + s.timing_score) / 3;

export function getHighlights(segments: SegmentScore[], cents: CentsPoint[]): Highlights {
  let bestLine: SegmentScore | null = null;
  let worstLine: SegmentScore | null = null;
  for (const s of segments) {
    if (!s.text || !s.text.trim()) continue;
    if (!bestLine || lineAvg(s) > lineAvg(bestLine)) bestLine = s;
    if (!worstLine || lineAvg(s) < lineAvg(worstLine)) worstLine = s;
  }

  let longest = 0;
  let streakStart = -1;
  let prevTime = -1;
  for (const p of cents) {
    const inTune = Math.abs(p.centsOff) <= 25;
    const continuous = prevTime >= 0 && p.time - prevTime <= 0.5;
    if (inTune && continuous && streakStart >= 0) {
      longest = Math.max(longest, p.time - streakStart);
    } else if (inTune) {
      streakStart = p.time;
    } else {
      streakStart = -1;
    }
    prevTime = p.time;
  }
  return { bestLine, worstLine, longestStreakSec: longest };
}

// ---- Pitch tendency ----
export interface PitchTendency {
  meanCents: number;
  direction: "sharp" | "flat" | "on";
  pctSharp: number;
  pctFlat: number;
  pctOn: number;
  samples: number;
}

export function getPitchTendency(cents: CentsPoint[]): PitchTendency | null {
  const vals = cents
    .map((c) => c.centsOff)
    .filter((c) => Number.isFinite(c) && Math.abs(c) <= 200);
  if (vals.length < 5) return null;
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const sharp = vals.filter((v) => v > 15).length;
  const flat = vals.filter((v) => v < -15).length;
  const on = vals.length - sharp - flat;
  const direction = mean > 8 ? "sharp" : mean < -8 ? "flat" : "on";
  return {
    meanCents: Math.round(mean),
    direction,
    pctSharp: Math.round((sharp / vals.length) * 100),
    pctFlat: Math.round((flat / vals.length) * 100),
    pctOn: Math.round((on / vals.length) * 100),
    samples: vals.length,
  };
}

// ---- Range coverage ----
export interface RangeCoverage {
  songLow: number;
  songHigh: number;
  songLowNote: string;
  songHighNote: string;
  userLow: number;
  userHigh: number;
  userLowNote: string;
  userHighNote: string;
}

export function getRangeCoverage(targetNotes: NoteEvent[], cents: CentsPoint[]): RangeCoverage | null {
  const songMidis = targetNotes
    .map((n) => noteToMidi(n.note))
    .filter((m): m is number => m !== null);
  if (songMidis.length === 0) return null;
  let songLow = songMidis[0];
  let songHigh = songMidis[0];
  for (const m of songMidis) {
    if (m < songLow) songLow = m;
    if (m > songHigh) songHigh = m;
  }

  const userMidis = cents
    .map((c) => noteToMidi(c.note))
    .filter((m): m is number => m !== null)
    .sort((a, b) => a - b);

  let userLow = songLow;
  let userHigh = songHigh;
  if (userMidis.length > 0) {
    // percentile trim to ignore octave-error outliers
    userLow = userMidis[Math.floor(userMidis.length * 0.02)];
    userHigh = userMidis[Math.min(userMidis.length - 1, Math.floor(userMidis.length * 0.98))];
  }

  return {
    songLow,
    songHigh,
    songLowNote: midiToNote(songLow),
    songHighNote: midiToNote(songHigh),
    userLow,
    userHigh,
    userLowNote: midiToNote(userLow),
    userHighNote: midiToNote(userHigh),
  };
}

// ---- Progress vs previous take ----
export interface ProgressDelta {
  overall: number;
  pitch: number;
  timing: number;
  prevOverall: number;
}

export function getProgressDelta(
  allTakes: TakeData[],
  currentTakeId: number | undefined,
  current: { overall_score: number; pitch_score: number; timing_score: number },
): ProgressDelta | null {
  if (!allTakes || allTakes.length === 0) return null;
  // list endpoint returns DESC by created_at (newest first)
  let prev: TakeData | null = null;
  if (currentTakeId != null) {
    const idx = allTakes.findIndex((t) => t.id === currentTakeId);
    if (idx >= 0 && idx + 1 < allTakes.length) prev = allTakes[idx + 1];
    else if (idx < 0) prev = allTakes[0];
  } else if (allTakes.length >= 1) {
    prev = allTakes[0];
  }
  if (!prev) return null;
  return {
    overall: Math.round(current.overall_score - prev.overall_score),
    pitch: Math.round(current.pitch_score - prev.pitch_score),
    timing: Math.round(current.timing_score - prev.timing_score),
    prevOverall: Math.round(prev.overall_score),
  };
}
