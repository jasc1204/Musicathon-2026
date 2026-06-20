// Persisted mic / speaker choices, shared between the settings modal and the
// places that actually use them (mic capture + song playback).
const MIC_KEY = "musicathon.micId";
const SPK_KEY = "musicathon.speakerId";

export const getSavedMicId = (): string => localStorage.getItem(MIC_KEY) || "";
export const getSavedSpeakerId = (): string => localStorage.getItem(SPK_KEY) || "";
export const setSavedMicId = (id: string) => localStorage.setItem(MIC_KEY, id);
export const setSavedSpeakerId = (id: string) => localStorage.setItem(SPK_KEY, id);

// Speaker selection relies on HTMLMediaElement.setSinkId (Chromium only).
export const speakerSelectionSupported = (): boolean =>
  typeof (HTMLMediaElement.prototype as unknown as { setSinkId?: unknown }).setSinkId === "function";

// Apply the saved output device to an <audio>/<video> element, if supported.
export const applySpeaker = (el: HTMLMediaElement | null) => {
  const id = getSavedSpeakerId();
  if (!el || !id) return;
  const sink = el as HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> };
  if (typeof sink.setSinkId === "function") {
    sink.setSinkId(id).catch(() => {});
  }
};
