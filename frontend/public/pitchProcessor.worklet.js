const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

const noteToMidi = (note) => {
  const m = note.match(/^([A-G]#?)(\d+)$/);
  if (!m) return 60;
  return (parseInt(m[2], 10) + 1) * 12 + NOTE_NAMES.indexOf(m[1]);
};

const midiToNote = (midi) => {
  const idx = ((midi % 12) + 12) % 12;
  const oct = Math.floor(midi / 12) - 1;
  return NOTE_NAMES[idx] + oct;
};

const midiToFreq = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

const freqToMidi = (freq) => 12 * Math.log2(freq / 440) + 69;
const freqToNote = (freq) => midiToNote(Math.round(freqToMidi(freq)));

const YIN_THRESHOLD = 0.20;
const MIN_FREQ = 80;
const MAX_FREQ = 900;
const RMS_GATE = 0.01;
const CLEAR_SILENCE_FRAMES = 18;
const CANDIDATE_FRAMES = 3;
const CANDIDATE_LARGE_FRAMES = 5;
const LARGE_INTERVAL_SEMITONES = 5;
const BUFFER_SIZE = 2048;
const HOP_FRAMES = 4;

class PitchProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._ringBuf = new Float32Array(BUFFER_SIZE * 2);
    this._ringWrite = 0;
    this._ringFill = 0;
    this._window = new Float32Array(BUFFER_SIZE);
    for (let i = 0; i < BUFFER_SIZE; i++) {
      this._window[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (BUFFER_SIZE - 1)));
    }
    this._hpX1 = 0;
    this._hpY1 = 0;
    this._lpY1 = 0;
    this.lastNote = null;
    this.lastFreq = 0;
    this.candidateNote = null;
    this.candidateCount = 0;
    this.silenceFrames = 0;
    this.freqHistory = [];
    this.hopCount = 0;

    this.port.onmessage = (e) => {
      if (e.data.type === "targetNote" && e.data.note) {
        this._targetMidi = noteToMidi(e.data.note);
      } else if (e.data.type === "targetClear") {
        this._targetMidi = null;
      }
    };
    this._targetMidi = null;
  }

  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input || input.length === 0) return true;

    for (let i = 0; i < input.length; i++) {
      this._ringBuf[this._ringWrite] = input[i];
      this._ringWrite = (this._ringWrite + 1) % this._ringBuf.length;
      this._ringFill++;
    }

    while (this._ringFill >= BUFFER_SIZE) {
      this._ringFill -= 128;
      this.hopCount++;
      if (this.hopCount % HOP_FRAMES === 0) {
        this.detectPitch();
      }
    }

    return true;
  }

  detectPitch() {
    const buf = new Float32Array(BUFFER_SIZE);
    const start = (this._ringWrite - BUFFER_SIZE + this._ringBuf.length) % this._ringBuf.length;
    for (let i = 0; i < BUFFER_SIZE; i++) {
      buf[i] = this._ringBuf[(start + i) % this._ringBuf.length] * this._window[i];
    }

    const sr = sampleRate;

    let sumSq = 0;
    for (let i = 0; i < BUFFER_SIZE; i++) sumSq += buf[i] * buf[i];
    const rms = Math.sqrt(sumSq / BUFFER_SIZE);

    if (rms < RMS_GATE) {
      this.silenceFrames++;
      if (this.silenceFrames >= CLEAR_SILENCE_FRAMES) {
        this.lastNote = null;
        this.lastFreq = 0;
        this.candidateNote = null;
        this.candidateCount = 0;
        this.freqHistory = [];
        this.port.postMessage({ type: "silence" });
      }
      return;
    }

    this.silenceFrames = 0;

    const freq = this.yin(buf, sr);
    if (freq <= 0) return;

    if (this.lastFreq > 0) {
      const ratio = freq / this.lastFreq;
      if (ratio > 2.5 || ratio < 0.35) return;
    }

    const rawNote = freqToNote(freq);
    const rawMidi = freqToMidi(freq);
    const snapped = this.snapToAnchor(rawNote, rawMidi);

    const currentDetected = this.lastNote;

    if (snapped === currentDetected) {
      this.candidateNote = null;
      this.candidateCount = 0;
      this.lastFreq = freq;
    } else if (this.candidateNote === snapped) {
      this.candidateCount++;
      const interval = currentDetected
        ? Math.abs(noteToMidi(snapped) - noteToMidi(currentDetected))
        : 0;
      const required =
        interval >= LARGE_INTERVAL_SEMITONES
          ? CANDIDATE_LARGE_FRAMES
          : CANDIDATE_FRAMES;
      if (this.candidateCount >= required) {
        this.lastNote = snapped;
        this.lastFreq = freq;
        this.candidateNote = null;
        this.candidateCount = 0;
      }
    } else {
      if (currentDetected === null) {
        this.lastNote = snapped;
        this.lastFreq = freq;
      } else {
        this.candidateNote = snapped;
        this.candidateCount = 1;
      }
    }

    this.freqHistory = [...this.freqHistory.slice(-45), freq];
    let vibrato = false;
    if (this.freqHistory.length >= 40) {
      const sorted = [...this.freqHistory].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)];
      const minF = sorted[0];
      const maxF = sorted[sorted.length - 1];
      const depth = median > 0 ? (maxF - minF) / median : 0;
      if (depth >= 0.015) {
        const centered = this.freqHistory.map((f) => f - median);
        let signChanges = 0;
        for (let j = 1; j < centered.length; j++) {
          if (
            (centered[j] > 0 && centered[j - 1] < 0) ||
            (centered[j] < 0 && centered[j - 1] > 0)
          )
            signChanges++;
        }
        vibrato = signChanges >= 4;
      }
    }

    const lastNoteMidi = this.lastNote ? noteToMidi(this.lastNote) : rawMidi;
    const octaveShift = Math.round((rawMidi - lastNoteMidi) / 12);
    const correctedFreq = freq / Math.pow(2, octaveShift);

    this.port.postMessage({
      type: "pitch",
      note: this.lastNote,
      freq,
      correctedFreq,
      rms,
      vibrato,
    });
  }

  yin(buffer, sr) {
    const candidates = [];
    const n = buffer.length;
    const halfN = Math.floor(n / 2);

    const minTau = Math.max(2, Math.floor(sr / MAX_FREQ));
    const maxTau = Math.min(halfN, Math.floor(sr / MIN_FREQ));

    const d = new Float32Array(halfN);
    for (let tau = minTau; tau < maxTau; tau++) {
      let sum = 0;
      for (let i = 0; i < halfN; i++) {
        const diff = buffer[i] - buffer[i + tau];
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

    if (this._targetMidi !== null && this._targetMidi !== undefined) {
      const targetFreq = midiToFreq(this._targetMidi);
      const targetTau = sr / targetFreq;
      for (let i = 0; i < Math.min(candidates.length, 3); i++) {
        const c = candidates[i];
        const cFreq = sr / c.tau;
        const midiDiff = Math.abs(freqToMidi(cFreq) - this._targetMidi);
        if (midiDiff <= 2) {
          return this.refineTau(dNorm, c.tau, sr, halfN);
        }
      }
    }

    const best = candidates[0];
    return this.refineTau(dNorm, best.tau, sr, halfN);
  }

  refineTau(dNorm, bestTau, sr, halfN) {
    if (bestTau <= 1 || bestTau >= halfN - 1) return sr / bestTau;
    const s0 = dNorm[bestTau - 1];
    const s1 = dNorm[bestTau];
    const s2 = dNorm[bestTau + 1];
    const denom = 2 * (s0 - 2 * s1 + s2);
    const shift = denom !== 0 ? (s0 - s2) / denom : 0;
    return sr / (bestTau + shift);
  }

  snapToAnchor(rawNote, rawMidi) {
    if (!this.lastNote) return rawNote;
    const ancMidi = noteToMidi(this.lastNote);
    const diff = rawMidi - ancMidi;
    if (Math.abs(diff) <= 2) return rawNote;
    const octaves = Math.round(diff / 12);
    const snappedMidi = rawMidi - 12 * octaves;
    if (Math.abs(snappedMidi - ancMidi) <= 2) {
      return midiToNote(snappedMidi);
    }
    return rawNote;
  }
}

registerProcessor("pitch-processor", PitchProcessor);