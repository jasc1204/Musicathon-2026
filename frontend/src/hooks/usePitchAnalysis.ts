import { useRef, useCallback } from "react";
import { NoteEvent } from "../utils/music";

interface PitchData {
  detectedNote: string | null;
  centsOff: number;
  micVibrato: boolean;
  timestamp: number;
}

interface PitchRecord {
  note: string;
  start: number;
  end: number;
  cents_off: number;
  vibrato: boolean;
}

interface PitchHistoryPoint {
  time: number;
  centsOff: number;
  note: string;
  targetNote: string;
}

const usePitchAnalysis = () => {
  const stateRef = useRef({
    pitchHistory: [] as PitchRecord[],
    centsHistory: [] as PitchHistoryPoint[],
    currentPitchRecord: null as PitchRecord | null,
    // Sample count for the in-progress record, so its cents_off can be kept as a
    // running mean over the whole held note instead of just the last frame.
    currentCount: 0,
  });

  const recordPitch = useCallback((data: PitchData, targetNote: NoteEvent | null) => {
    const s = stateRef.current;
    const now = data.timestamp;

    if (data.detectedNote && targetNote) {
      s.centsHistory.push({
        time: now,
        centsOff: data.centsOff,
        note: data.detectedNote,
        targetNote: targetNote.note,
      });

      if (s.currentPitchRecord && s.currentPitchRecord.note === data.detectedNote) {
        // Accumulate, don't overwrite: cents_off becomes the average across every
        // frame the note was held, matching what the dense lane actually shows.
        s.currentCount++;
        s.currentPitchRecord.cents_off +=
          (data.centsOff - s.currentPitchRecord.cents_off) / s.currentCount;
        s.currentPitchRecord.end = now;
        s.currentPitchRecord.vibrato = s.currentPitchRecord.vibrato || data.micVibrato;
      } else {
        if (s.currentPitchRecord) {
          s.pitchHistory.push(s.currentPitchRecord);
        }
        s.currentPitchRecord = {
          note: data.detectedNote,
          start: now,
          end: now,
          cents_off: data.centsOff,
          vibrato: data.micVibrato,
        };
        s.currentCount = 1;
      }
    } else {
      if (s.currentPitchRecord) {
        s.pitchHistory.push(s.currentPitchRecord);
        s.currentPitchRecord = null;
        s.currentCount = 0;
      }
    }
  }, []);

  const finalize = useCallback((): PitchRecord[] => {
    const s = stateRef.current;
    if (s.currentPitchRecord) {
      s.pitchHistory.push(s.currentPitchRecord);
      s.currentPitchRecord = null;
      s.currentCount = 0;
    }
    return s.pitchHistory;
  }, []);

  const getCentsHistory = useCallback((): PitchHistoryPoint[] => stateRef.current.centsHistory, []);

  const reset = useCallback(() => {
    const s = stateRef.current;
    s.pitchHistory.length = 0;
    s.centsHistory.length = 0;
    s.currentPitchRecord = null;
    s.currentCount = 0;
  }, []);

  return { recordPitch, finalize, getCentsHistory, reset };
};

export default usePitchAnalysis;
export type { PitchData, PitchRecord, PitchHistoryPoint };
