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
        s.currentPitchRecord.end = now;
        s.currentPitchRecord.cents_off = data.centsOff;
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
      }
    } else {
      if (s.currentPitchRecord) {
        s.pitchHistory.push(s.currentPitchRecord);
        s.currentPitchRecord = null;
      }
    }
  }, []);

  const finalize = useCallback((): PitchRecord[] => {
    const s = stateRef.current;
    if (s.currentPitchRecord) {
      s.pitchHistory.push(s.currentPitchRecord);
      s.currentPitchRecord = null;
    }
    return s.pitchHistory;
  }, []);

  const getCentsHistory = useCallback((): PitchHistoryPoint[] => stateRef.current.centsHistory, []);

  const calculatePitchScore = useCallback((targetNotes: NoteEvent[]): number => {
    const s = stateRef.current;
    if (s.pitchHistory.length === 0) return 0;
    let totalCents = 0;
    let matched = 0;

    for (const record of s.pitchHistory) {
      const target = targetNotes.find(
        (n) => record.start >= n.start && record.end <= n.end
      );
      if (target) {
        totalCents += Math.abs(record.cents_off);
        matched++;
      }
    }

    if (matched === 0) return 0;
    const avgCents = totalCents / matched;
    return Math.max(0, Math.min(100, 100 - avgCents));
  }, []);

  const reset = useCallback(() => {
    const s = stateRef.current;
    s.pitchHistory.length = 0;
    s.centsHistory.length = 0;
    s.currentPitchRecord = null;
  }, []);

  return { recordPitch, finalize, getCentsHistory, calculatePitchScore, reset };
};

export default usePitchAnalysis;
export type { PitchData, PitchRecord, PitchHistoryPoint };
