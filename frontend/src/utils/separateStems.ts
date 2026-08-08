// Centre-channel removal, done in the listener's browser.
//
// WHAT THIS ACTUALLY IS (and what it is not)
// -----------------------------------------
// Lead vocals are almost always mixed dead centre, i.e. identical in the left
// and right channels. Subtracting the channels (L − R) therefore cancels
// everything shared between them — the vocal, and also the kick, snare and bass
// that usually sit centre too — while anything panned to one side survives. It
// is exact arithmetic, not a model: no network call, no server CPU, no guessing.
//
// It is NOT source separation. A real separator (LALAL.AI, Demucs) isolates the
// voice and leaves the rest of the mix intact and in stereo. This makes a MONO
// track with a hole where the centre was. The UI must say which one produced a
// given result, which is why `describe()` below returns plain-language wording
// rather than a marketing label.
//
// Runs entirely on the client on purpose: the droplet is 1 vCPU shared with
// another live site and must never do audio work.

export type StemMethod = "studio" | "centre-cancel";

export interface CentreCancelResult {
  /** Blob URL of the centre-removed (mono) render. */
  url: string;
  /** Fraction of the mix that was centre-panned, 0..1 — how much was removed. */
  centreRatio: number;
  /** True when the source had no usable stereo width to work with. */
  nearlyMono: boolean;
  durationSec: number;
}

/** Thrown when the source cannot be processed at all (e.g. a mono file). */
export class CentreCancelUnavailable extends Error {}

function encodeWav(samples: Float32Array, sampleRate: number): Blob {
  const bytesPerSample = 2;
  const buffer = new ArrayBuffer(44 + samples.length * bytesPerSample);
  const view = new DataView(buffer);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  const dataBytes = samples.length * bytesPerSample;
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // format = PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample, true); // byte rate
  view.setUint16(32, bytesPerSample, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, "data");
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += bytesPerSample;
  }
  return new Blob([buffer], { type: "audio/wav" });
}

/**
 * Measure how much of the mix is centre-panned, by comparing the energy of the
 * mid signal (L+R) with the side signal (L−R). Lets the UI tell the truth about
 * whether cancelling the centre will actually accomplish anything on this track.
 */
function measureCentreRatio(left: Float32Array, right: Float32Array): number {
  let midEnergy = 0;
  let sideEnergy = 0;
  // Sampling every 16th frame is plenty for a ratio and keeps a 4-minute track
  // under a few milliseconds.
  for (let i = 0; i < left.length; i += 16) {
    const mid = (left[i] + right[i]) * 0.5;
    const side = (left[i] - right[i]) * 0.5;
    midEnergy += mid * mid;
    sideEnergy += side * side;
  }
  const total = midEnergy + sideEnergy;
  return total > 0 ? midEnergy / total : 1;
}

/**
 * Render `audioUrl` with its centre channel cancelled and return a playable
 * blob URL. Rejects with CentreCancelUnavailable when the source is mono, since
 * there is then no difference signal to work with and the honest answer is "we
 * can't do this here" rather than a silent track.
 */
export async function centreCancel(audioUrl: string): Promise<CentreCancelResult> {
  const response = await fetch(audioUrl);
  if (!response.ok) throw new CentreCancelUnavailable(`Could not read the audio (${response.status}).`);
  const arrayBuffer = await response.arrayBuffer();

  const decodeCtx = new AudioContext();
  let decoded: AudioBuffer;
  try {
    decoded = await decodeCtx.decodeAudioData(arrayBuffer);
  } finally {
    await decodeCtx.close();
  }

  if (decoded.numberOfChannels < 2) {
    throw new CentreCancelUnavailable(
      "This track is mono, so there are no left/right channels to subtract."
    );
  }

  const left = decoded.getChannelData(0);
  const right = decoded.getChannelData(1);
  const centreRatio = measureCentreRatio(left, right);

  // The subtraction itself, as a Web Audio graph: split the stereo source, flip
  // the phase of the right channel, and sum both into a mono destination —
  // out = (L − R) / 2. Same maths as doing it sample-by-sample, but the browser
  // renders it natively and faster than real time.
  const offline = new OfflineAudioContext(1, decoded.length, decoded.sampleRate);
  const source = offline.createBufferSource();
  source.buffer = decoded;

  const splitter = offline.createChannelSplitter(2);
  const leftGain = offline.createGain();
  const rightGain = offline.createGain();
  leftGain.gain.value = 0.5;
  rightGain.gain.value = -0.5; // phase-inverted: this is what cancels the centre

  source.connect(splitter);
  splitter.connect(leftGain, 0);
  splitter.connect(rightGain, 1);
  leftGain.connect(offline.destination);
  rightGain.connect(offline.destination);
  source.start();

  const rendered = await offline.startRendering();
  const blob = encodeWav(rendered.getChannelData(0), rendered.sampleRate);

  return {
    url: URL.createObjectURL(blob),
    centreRatio,
    // Below ~2% side energy there is essentially nothing but the centre, so the
    // result would be close to silence — worth warning about.
    nearlyMono: centreRatio > 0.98,
    durationSec: decoded.duration,
  };
}

/** Plain-language provenance for the UI. Never claims a service ran. */
export function describeStems(method: StemMethod, note?: string): { label: string; detail: string } {
  if (method === "studio") {
    return {
      label: "Studio stems",
      detail: note || "Pre-separated vocal and instrumental files, seeded with this song.",
    };
  }
  return {
    label: "Centre-channel removal",
    detail:
      "Made in your browser by subtracting the left and right channels, which cancels centre-panned vocals. It is not studio separation — the result is mono and also thins centred drums and bass.",
  };
}
