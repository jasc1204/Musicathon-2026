import { useEffect, useState } from "react";
import {
  getSavedMicId,
  getSavedSpeakerId,
  setSavedMicId,
  setSavedSpeakerId,
  speakerSelectionSupported,
} from "../utils/audioDevices";

// Enumerates audio input/output devices and manages the persisted selection.
// Pass `active` so devices (and the mic-permission prompt) only load when the
// picker is actually visible.
export default function useAudioDevices(active: boolean) {
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [speakers, setSpeakers] = useState<MediaDeviceInfo[]>([]);
  const [mic, setMicState] = useState(getSavedMicId());
  const [speaker, setSpeakerState] = useState(getSavedSpeakerId());
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    if (!active || !navigator.mediaDevices?.enumerateDevices) return;
    let cancelled = false;

    const load = async () => {
      let devices = await navigator.mediaDevices.enumerateDevices();
      // Labels stay hidden until mic permission is granted at least once.
      const needsPerm = devices.some((d) => (d.kind === "audioinput" || d.kind === "audiooutput") && !d.label);
      if (needsPerm) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          stream.getTracks().forEach((t) => t.stop());
          devices = await navigator.mediaDevices.enumerateDevices();
        } catch {
          if (!cancelled) setDenied(true);
        }
      }
      if (cancelled) return;
      setMics(devices.filter((d) => d.kind === "audioinput"));
      setSpeakers(devices.filter((d) => d.kind === "audiooutput"));
    };

    setMicState(getSavedMicId());
    setSpeakerState(getSavedSpeakerId());
    setDenied(false);
    load();
    return () => { cancelled = true; };
  }, [active]);

  const setMic = (id: string) => { setMicState(id); setSavedMicId(id); };
  const setSpeaker = (id: string) => { setSpeakerState(id); setSavedSpeakerId(id); };

  return { mics, speakers, mic, speaker, setMic, setSpeaker, denied, spkSupported: speakerSelectionSupported() };
}
