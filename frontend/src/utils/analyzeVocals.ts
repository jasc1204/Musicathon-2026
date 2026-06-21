import { NoteEvent } from "../utils/music";

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const YIN_THRESHOLD = 0.20;
const MIN_FREQ = 80;
const MAX_FREQ = 900;
const RMS_GATE = 0.01;
const BUFFER_SIZE = 2048;

function freqToMidi(freq: number): number {
  if (!Number.isFinite(freq) || freq <= 0) return NaN;
  return 12 * Math.log2(freq / 440) + 69;
}

function midiToNote(midi: number): string {
  if (!Number.isFinite(midi)) return "C4";
  const idx = ((Math.round(midi) % 12) + 12) % 12;
  const oct = Math.floor(midi / 12) - 1;
  const name = NOTE_NAMES[idx];
  if (!name) return "C4";
  return name + oct;
}

function noteToMidi(note: unknown): number {
  if (typeof note !== "string") return 60;
  const m = note.match(/^([A-G]#?)(\d+)$/);
  if (!m) return 60;
  return (parseInt(m[2], 10) + 1) * 12 + NOTE_NAMES.indexOf(m[1]);
}

function yin(buf: Float32Array, sr: number): number {
  const n = buf.length;
  const halfN = Math.floor(n / 2);
  const minTau = Math.max(2, Math.floor(sr / MAX_FREQ));
  const maxTau = Math.min(halfN, Math.floor(sr / MIN_FREQ));

  const d = new Float32Array(halfN);
  for (let tau = minTau; tau < maxTau; tau++) {
    let sum = 0;
    for (let i = 0; i < halfN; i++) {
      const diff = buf[i] - buf[i + tau];
      sum += diff * diff;
    }
    d[tau] = sum;
  }

  const dNorm = new Float32Array(halfN);
  dNorm[0] = 1;
  let runningSum = 0;
  for (let tau = 1; tau < maxTau; tau++) {
    runningSum += d[tau];
    dNorm[tau] = runningSum > 0 ? d[tau] / (runningSum / tau) : 999;
  }

  const candidates: Array<{ tau: number; val: number }> = [];
  for (let tau = minTau; tau < maxTau; tau++) {
    if (dNorm[tau] < YIN_THRESHOLD) {
      let end = tau;
      while (end + 1 < maxTau && dNorm[end + 1] < dNorm[end]) end++;
      candidates.push({ tau: end, val: dNorm[end] });
      tau = end;
    }
  }

  if (candidates.length === 0) {
    let minVal = Infinity;
    let minTau2 = -1;
    for (let tau = minTau; tau < maxTau; tau++) {
      if (dNorm[tau] < minVal) {
        minVal = dNorm[tau];
        minTau2 = tau;
      }
    }
    if (minVal > 0.5) return -1;
    candidates.push({ tau: minTau2, val: minVal });
  }

  candidates.sort((a, b) => a.val - b.val);
  const best = candidates[0];

  if (best.tau <= 1 || best.tau >= halfN - 1) return sr / best.tau;
  const s0 = dNorm[best.tau - 1];
  const s1 = dNorm[best.tau];
  const s2 = dNorm[best.tau + 1];
  const denom = 2 * (s0 - 2 * s1 + s2);
  const shift = denom !== 0 ? (s0 - s2) / denom : 0;
  return sr / (best.tau + shift);
}

function snapToAnchor(rawMidi: number, lastNoteMidi: number | null): string {
  const rawNote = midiToNote(Math.round(rawMidi));
  if (lastNoteMidi === null) return rawNote;
  const diff = rawMidi - lastNoteMidi;
  if (Math.abs(diff) <= 2) return rawNote;
  const octaves = Math.round(diff / 12);
  const snappedMidi = rawMidi - 12 * octaves;
  if (Math.abs(snappedMidi - lastNoteMidi) <= 2) return midiToNote(Math.round(snappedMidi));
  return rawNote;
}

export async function analyzeVocals(audioUrl: string): Promise<NoteEvent[]> {
  const response = await fetch(audioUrl);
  const arrayBuffer = await response.arrayBuffer();

  const audioCtx = new AudioContext();
  try {
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);

    const channelData = audioBuffer.getChannelData(0);
    const sr = audioBuffer.sampleRate;
    const duration = audioBuffer.duration;

    const hopSize = 128;
    const totalFrames = Math.floor(channelData.length / hopSize);
    const processEvery = 4;

    const window = new Float32Array(BUFFER_SIZE);
    for (let i = 0; i < BUFFER_SIZE; i++) {
      window[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (BUFFER_SIZE - 1)));
    }

    const sampleStride = Math.max(1, Math.floor(totalFrames / 200));
    const sampledRms: number[] = [];
    for (let s = 0; s < totalFrames; s += sampleStride) {
      const off = s * hopSize;
      if (off + BUFFER_SIZE > channelData.length) break;
      let ssq = 0;
      for (let i = 0; i < BUFFER_SIZE; i++) {
        const v = (channelData[off + i] || 0) * window[i];
        ssq += v * v;
      }
      sampledRms.push(Math.sqrt(ssq / BUFFER_SIZE));
    }
    sampledRms.sort((a, b) => a - b);
    const medianRms = sampledRms.length > 0 ? sampledRms[Math.floor(sampledRms.length / 2)] : RMS_GATE;
    const adaptiveGate = Math.max(RMS_GATE, 0.3 * medianRms);

    let lastNote: string | null = null;
    let lastFreq = 0;
    let lastNoteMidi: number | null = null;
    let silenceFrames = 0;
    let currentSegment: { note: string; start: number; end: number; freqs: number[] } | null = null;
    const segments: Array<{ note: string; start: number; end: number; freqs: number[] }> = [];

    let candidateNote: string | null = null;
    let candidateMidi: number | null = null;
    let candidateCount = 0;
    const CANDIDATE_FRAMES = 3;
    const CANDIDATE_LARGE_SEMITONES = 5;
    const CANDIDATE_LARGE_FRAMES = 5;

    const CLEAR_SILENCE = 18;

    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      if (frameIdx % processEvery !== 0) continue;

      const offset = frameIdx * hopSize;
      if (offset + BUFFER_SIZE > channelData.length) break;

      const buf = new Float32Array(BUFFER_SIZE);
      for (let i = 0; i < BUFFER_SIZE; i++) {
        buf[i] = (channelData[offset + i] || 0) * window[i];
      }

      let sumSq = 0;
      for (let i = 0; i < BUFFER_SIZE; i++) sumSq += buf[i] * buf[i];
      const rms = Math.sqrt(sumSq / BUFFER_SIZE);
      const time = offset / sr;

      if (rms < adaptiveGate) {
        silenceFrames++;
        if (silenceFrames >= CLEAR_SILENCE && currentSegment) {
          currentSegment.end = time;
          segments.push(currentSegment);
          currentSegment = null;
          lastNote = null;
          lastFreq = 0;
          lastNoteMidi = null;
          candidateNote = null;
          candidateMidi = null;
          candidateCount = 0;
        }
        continue;
      }

      silenceFrames = 0;

      const freq = yin(buf, sr);
      if (freq <= 0 || !Number.isFinite(freq)) continue;

      if (lastFreq > 0) {
        const ratio = freq / lastFreq;
        if (!Number.isFinite(ratio) || ratio > 2.5 || ratio < 0.35) continue;
      }

      const rawMidi = freqToMidi(freq);
      if (!Number.isFinite(rawMidi)) continue;
      const detectedNote = snapToAnchor(rawMidi, lastNoteMidi);
      const detectedMidi = noteToMidi(detectedNote);

      if (detectedNote === lastNote) {
        candidateNote = null;
        candidateMidi = null;
        candidateCount = 0;
        if (currentSegment) {
          currentSegment.end = time;
          currentSegment.freqs.push(freq);
        } else if (candidateNote) {
          currentSegment = { note: detectedNote, start: time, end: time, freqs: [freq] };
        }
        lastFreq = freq;
      } else {
        if (candidateNote === detectedNote) {
          candidateCount++;
        } else {
          candidateNote = detectedNote;
          candidateMidi = detectedMidi;
          candidateCount = 1;
        }
        const interval = lastNoteMidi !== null && candidateMidi !== null
          ? Math.abs(candidateMidi - lastNoteMidi) : 0;
        const required = interval >= CANDIDATE_LARGE_SEMITONES ? CANDIDATE_LARGE_FRAMES : CANDIDATE_FRAMES;
        if (candidateCount >= required) {
          if (currentSegment) {
            currentSegment.end = time;
            segments.push(currentSegment);
          }
          currentSegment = { note: detectedNote, start: time, end: time, freqs: [freq] };
          lastNote = detectedNote;
          lastNoteMidi = detectedMidi;
          lastFreq = freq;
          candidateNote = null;
          candidateMidi = null;
          candidateCount = 0;
        }
      }
    }

    if (currentSegment) {
      currentSegment.end = duration;
      segments.push(currentSegment);
    }

    const merged: Array<{ note: string; start: number; end: number; freqs: number[] }> = [];
    for (const seg of segments) {
      const prev = merged[merged.length - 1];
      if (prev && prev.note === seg.note && seg.start - prev.end < 0.4) {
        prev.end = seg.end;
        prev.freqs = prev.freqs.concat(seg.freqs);
      } else {
        merged.push({ ...seg, freqs: [...seg.freqs] });
      }
    }

    const MIN_DURATION = 0.15;
    const notes: NoteEvent[] = [];
    let lastEnd = 0;

    for (const seg of merged) {
      if (seg.end - seg.start < MIN_DURATION) continue;
      const start = Math.max(seg.start, lastEnd);
      notes.push({
        note: seg.note,
        start: Math.round(start * 100) / 100,
        end: Math.round(seg.end * 100) / 100,
      });
      lastEnd = seg.end;
    }

    return notes;
  } finally {
    await audioCtx.close();
  }
}