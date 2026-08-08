// The coach's speaking voice, using the browser's built-in speechSynthesis.
//
// This replaced a paid text-to-speech API. It costs nothing, needs no key, works
// offline, and starts instantly instead of waiting on a network round trip. The
// trade-off is honest: it is the operating system's voice, so it sounds less
// natural than a neural TTS service, and the available voices differ per device.

let current: SpeechSynthesisUtterance | null = null;

export const speechAvailable = (): boolean =>
  typeof window !== "undefined" && "speechSynthesis" in window;

/** Pick the most natural-sounding English voice this device offers. */
function pickVoice(): SpeechSynthesisVoice | null {
  if (!speechAvailable()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  const english = voices.filter((v) => v.lang?.toLowerCase().startsWith("en"));
  const pool = english.length ? english : voices;
  // Vendor "natural"/"neural" voices are markedly better where they exist.
  const preferred = pool.find((v) => /natural|neural|premium|enhanced/i.test(v.name));
  return preferred || pool.find((v) => v.default) || pool[0];
}

export function stopSpeaking(): void {
  if (!speechAvailable()) return;
  window.speechSynthesis.cancel();
  current = null;
}

/**
 * Speak `text`, cancelling anything already being spoken. Resolves when the
 * utterance finishes (or immediately if speech isn't available), so callers can
 * drive a "speaking…" indicator without special-casing unsupported browsers.
 */
export function speak(text: string, onStateChange?: (speaking: boolean) => void): Promise<void> {
  return new Promise((resolve) => {
    const trimmed = (text || "").trim();
    if (!speechAvailable() || !trimmed) {
      onStateChange?.(false);
      resolve();
      return;
    }

    stopSpeaking();

    const utter = new SpeechSynthesisUtterance(trimmed);
    const voice = pickVoice();
    if (voice) {
      utter.voice = voice;
      utter.lang = voice.lang;
    }
    // Slightly slower than default: coaching notes are easier to follow read calmly.
    utter.rate = 0.98;
    utter.pitch = 1.0;

    const finish = () => {
      if (current === utter) current = null;
      onStateChange?.(false);
      resolve();
    };
    utter.onend = finish;
    utter.onerror = finish;
    utter.onstart = () => onStateChange?.(true);

    current = utter;
    window.speechSynthesis.speak(utter);
  });
}

// Voices load asynchronously in some browsers; touching the list early means the
// first click already has one to choose from.
if (speechAvailable()) {
  window.speechSynthesis.getVoices();
  window.speechSynthesis.onvoiceschanged = () => window.speechSynthesis.getVoices();
}
