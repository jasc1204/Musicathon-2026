import { centsDescriptor, type LyricSegment, type NoteEvent } from "./music";

export interface ProblemSpot {
  time: number;
  type: "pitch" | "timing" | "breath" | "stability";
  segment_text: string;
  detail: string;
}

export interface SegmentScore {
  text: string;
  start: number;
  end: number;
  pitch_score: number;
  stability_score: number;
  timing_score: number;
  problem_spots: ProblemSpot[];
}

export interface TakeScore {
  pitch_score: number;
  stability_score: number;
  timing_score: number;
  vibrato_pct: number;
  breath_gaps: number;
  overall_score: number;
  problem_spots: ProblemSpot[];
  segment_scores: SegmentScore[];
}

interface PitchRecord {
  note: string;
  start: number;
  end: number;
  cents_off: number;
  vibrato: boolean;
}

function getActiveSegments(segments: LyricSegment[], pitchRecords: PitchRecord[]): LyricSegment[] {
  if (segments.length === 0) return [];
  if (pitchRecords.length === 0) return [];
  const firstTime = pitchRecords[0].start;
  const lastTime = pitchRecords[pitchRecords.length - 1].end;
  return segments.filter(s => s.end > firstTime && s.start < lastTime);
}

function getSegmentRecords(seg: LyricSegment, pitchRecords: PitchRecord[]): PitchRecord[] {
  return pitchRecords.filter(r => r.start >= seg.start - 0.1 && r.start <= seg.end + 0.1);
}

function getSegmentTargetNotes(seg: LyricSegment, targetNotes: NoteEvent[]): NoteEvent[] {
  return targetNotes.filter(n => n.end > seg.start - 0.1 && n.start < seg.end + 0.1);
}

function calcPitchScore(records: PitchRecord[]): number {
  if (records.length === 0) return 0;
  const cents = records.filter(r => r.note && Number.isFinite(r.cents_off)).map(r => Math.abs(r.cents_off));
  if (cents.length === 0) return 0;
  const avg = cents.reduce((a, b) => a + b, 0) / cents.length;
  return Math.max(0, Math.min(100, Math.round(100 - avg * 1.2)));
}

function calcStabilityScore(records: PitchRecord[]): number {
  if (records.length < 2) return 0;
  const segments: PitchRecord[][] = [];
  let current: PitchRecord[] = [records[0]];
  for (let i = 1; i < records.length; i++) {
    if (records[i].note === current[current.length - 1].note) {
      current.push(records[i]);
    } else {
      segments.push(current);
      current = [records[i]];
    }
  }
  segments.push(current);

  let totalVar = 0;
  let varCount = 0;
  for (const seg of segments) {
    if (seg.length < 2) continue;
    const cents = seg.map(r => r.cents_off);
    const mean = cents.reduce((a, b) => a + b, 0) / cents.length;
    const variance = cents.reduce((sum, c) => sum + (c - mean) ** 2, 0) / cents.length;
    totalVar += variance;
    varCount++;
  }
  if (varCount === 0) return 50;
  const avgVar = totalVar / varCount;
  return Math.max(0, Math.min(100, Math.round(100 - Math.sqrt(avgVar) * 2)));
}

function calcTimingScore(pitchRecords: PitchRecord[], targetNotes: NoteEvent[]): number {
  if (targetNotes.length === 0 || pitchRecords.length === 0) return 50;
  let covered = 0;
  const threshold = 0.15;
  for (const tn of targetNotes) {
    const sungDuring = pitchRecords.some(pr => pr.start >= tn.start - threshold && pr.start <= tn.end + threshold);
    if (sungDuring) covered++;
  }
  return Math.round((covered / targetNotes.length) * 100);
}

function findProblemSpots(
  pitchRecords: PitchRecord[],
  targetNotes: NoteEvent[],
  segments: LyricSegment[],
): ProblemSpot[] {
  const spots: ProblemSpot[] = [];
  const badPitchThreshold = 50;
  const moderatePitchThreshold = 25;
  const recentBadPitch: { time: number; text: string; cents: number }[] = [];

  for (const pr of pitchRecords) {
    if (Math.abs(pr.cents_off) > badPitchThreshold && pr.note) {
      const seg = segments.find(s => pr.start >= s.start - 0.5 && pr.start <= s.end + 0.5);
      recentBadPitch.push({ time: pr.start, text: seg ? seg.text : "", cents: pr.cents_off });
    }
  }

  if (recentBadPitch.length > 0) {
    const groups: Array<{ startTime: number; endTime: number; text: string; count: number; centsVals: number[] }> = [];
    let groupStart = recentBadPitch[0];
    let groupEnd = recentBadPitch[0];
    let groupCount = 1;
    let groupCents = [recentBadPitch[0].cents];

    for (let i = 1; i < recentBadPitch.length; i++) {
      if (recentBadPitch[i].time - groupEnd.time < 2) {
        groupEnd = recentBadPitch[i];
        groupCount++;
        groupCents.push(recentBadPitch[i].cents);
      } else {
        groups.push({
          startTime: groupStart.time,
          endTime: groupEnd.time,
          text: groupStart.text,
          count: groupCount,
          centsVals: groupCents,
        });
        groupStart = recentBadPitch[i];
        groupEnd = recentBadPitch[i];
        groupCount = 1;
        groupCents = [recentBadPitch[i].cents];
      }
    }
    groups.push({
      startTime: groupStart.time,
      endTime: groupEnd.time,
      text: groupStart.text,
      count: groupCount,
      centsVals: groupCents,
    });

    for (const g of groups) {
      const avgCents = g.centsVals.reduce((a, b) => a + b, 0) / g.centsVals.length;
      const target = targetNotes.find(n => n.start <= g.startTime + 0.3 && n.end >= g.startTime - 0.3);
      const dur = Math.round(g.endTime - g.startTime);
      const targetLabel = target ? ` on ${target.note}` : "";
      const descriptor = centsDescriptor(avgCents);
      const cap = descriptor.charAt(0).toUpperCase() + descriptor.slice(1);
      spots.push({
        time: g.startTime,
        type: "pitch",
        segment_text: g.text,
        detail: `${cap}${targetLabel} for ~${dur}s (${Math.abs(Math.round(avgCents))}¢)`,
      });
    }
  }

  let moderateDriftSections = 0;
  let currentDriftStart = -1;
  let currentDriftEnd = -1;
  for (const pr of pitchRecords) {
    if (Math.abs(pr.cents_off) > moderatePitchThreshold && Math.abs(pr.cents_off) <= badPitchThreshold) {
      if (currentDriftStart < 0) currentDriftStart = pr.start;
      currentDriftEnd = pr.start;
    } else {
      if (currentDriftStart >= 0 && currentDriftEnd - currentDriftStart > 1.5) {
        const seg = segments.find(s => currentDriftStart >= s.start - 0.5);
        spots.push({
          time: currentDriftStart,
          type: "stability",
          segment_text: seg ? seg.text : "",
          detail: `Slightly off-pitch for ~${Math.round(currentDriftEnd - currentDriftStart)}s`,
        });
        moderateDriftSections++;
      }
      currentDriftStart = -1;
      currentDriftEnd = -1;
    }
  }
  if (currentDriftStart >= 0 && currentDriftEnd - currentDriftStart > 1.5) {
    const seg = segments.find(s => currentDriftStart >= s.start - 0.5);
    spots.push({
      time: currentDriftStart,
      type: "stability",
      segment_text: seg ? seg.text : "",
      detail: `Slightly off-pitch for ~${Math.round(currentDriftEnd - currentDriftStart)}s`,
    });
  }

  let breathGaps = 0;
  for (let i = 1; i < pitchRecords.length; i++) {
    const gap = pitchRecords[i].start - pitchRecords[i - 1].end;
    if (gap > 1.5) {
      const seg = segments.find(s => pitchRecords[i].start >= s.start - 0.5 && pitchRecords[i].start <= s.end + 0.5);
      if (seg) {
        spots.push({
          time: pitchRecords[i - 1].end,
          type: "breath",
          segment_text: seg.text,
          detail: `Long pause (~${gap.toFixed(1)}s) between phrases`,
        });
        breathGaps++;
      }
    }
  }

  return spots;
}

export function scoreTake(
  pitchRecords: PitchRecord[],
  targetNotes: NoteEvent[],
  lyricSegments: LyricSegment[],
  _duration: number,
): TakeScore {
  if (pitchRecords.length === 0) {
    return {
      pitch_score: 0,
      stability_score: 0,
      timing_score: 0,
      vibrato_pct: 0,
      breath_gaps: 0,
      overall_score: 0,
      problem_spots: [],
      segment_scores: [],
    };
  }

  const pitch_score = calcPitchScore(pitchRecords);
  const stability_score = calcStabilityScore(pitchRecords);
  const timing_score = calcTimingScore(pitchRecords, targetNotes);
  const totalDur = pitchRecords.reduce((sum, r) => sum + Math.max(0, r.end - r.start), 0);
  const vibratoDur = pitchRecords.filter(r => r.vibrato).reduce((sum, r) => sum + Math.max(0, r.end - r.start), 0);
  const vibrato_pct = totalDur > 0 ? Math.round((vibratoDur / totalDur) * 100) : 0;
  let breathGaps = 0;
  for (let i = 1; i < pitchRecords.length; i++) {
    if (pitchRecords[i].start - pitchRecords[i - 1].end > 1.5) breathGaps++;
  }

  const overall_score = Math.max(0, Math.min(100, Math.round(
    pitch_score * 0.4 + timing_score * 0.25 + stability_score * 0.2 + (100 - breathGaps * 5) * 0.15
  )));

  const activeSegments = getActiveSegments(lyricSegments, pitchRecords);
  const segment_scores: SegmentScore[] = activeSegments.map(seg => {
    const segRecords = getSegmentRecords(seg, pitchRecords);
    const segTargets = getSegmentTargetNotes(seg, targetNotes);
    const segPitch = calcPitchScore(segRecords);
    const segStability = calcStabilityScore(segRecords);
    const segTiming = calcTimingScore(segRecords, segTargets);
    const segSpots: ProblemSpot[] = [];

    if (segPitch < 60) {
      segSpots.push({
        time: seg.start,
        type: "pitch",
        segment_text: seg.text,
        detail: `Pitch accuracy was ${segPitch}%`,
      });
    }
    if (segStability < 50) {
      segSpots.push({
        time: seg.start,
        type: "stability",
        segment_text: seg.text,
        detail: "Unsteady pitch in this line",
      });
    }
    if (segTiming < 50) {
      segSpots.push({
        time: seg.start,
        type: "timing",
        segment_text: seg.text,
        detail: "Timing was off in this section",
      });
    }

    return {
      text: seg.text,
      start: seg.start,
      end: seg.end,
      pitch_score: segPitch,
      stability_score: segStability,
      timing_score: segTiming,
      problem_spots: segSpots,
    };
  });

  const problem_spots = findProblemSpots(pitchRecords, targetNotes, activeSegments);

  return {
    pitch_score,
    stability_score,
    timing_score,
    vibrato_pct,
    breath_gaps: breathGaps,
    overall_score,
    problem_spots,
    segment_scores,
  };
}