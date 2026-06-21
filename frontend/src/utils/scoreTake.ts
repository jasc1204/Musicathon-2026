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

// Dense per-frame pitch samples — the same data the replay lane draws. Pitch and
// stability are scored from these (not from the collapsed note records) so the
// number matches what the singer sees, and so every voiced moment is weighted by
// the time it actually lasted rather than counting each held note once.
interface CentsSample {
  time: number;
  centsOff: number;
  note: string;
  targetNote: string;
}

// Largest gap between consecutive samples still treated as one continuous phrase.
const SAMPLE_GAP = 0.4;

function getActiveSegments(segments: LyricSegment[], pitchRecords: PitchRecord[]): LyricSegment[] {
  if (segments.length === 0) return [];
  if (pitchRecords.length === 0) return [];
  const firstTime = pitchRecords[0].start;
  const lastTime = pitchRecords[pitchRecords.length - 1].end;
  return segments.filter(s => s.end > firstTime && s.start < lastTime);
}

// Records that OVERLAP the line, not just those that start inside it — a note
// sustained across the line boundary still belongs to both lines it touches.
function getSegmentRecords(seg: LyricSegment, pitchRecords: PitchRecord[]): PitchRecord[] {
  return pitchRecords.filter(r => r.end > seg.start - 0.1 && r.start < seg.end + 0.1);
}

function getSegmentSamples(seg: LyricSegment, samples: CentsSample[]): CentsSample[] {
  return samples.filter(p => p.time >= seg.start - 0.1 && p.time <= seg.end + 0.1);
}

function getSegmentTargetNotes(seg: LyricSegment, targetNotes: NoteEvent[]): NoteEvent[] {
  return targetNotes.filter(n => n.end > seg.start - 0.1 && n.start < seg.end + 0.1);
}

function calcPitchScore(samples: CentsSample[]): number {
  const cents = samples.filter(p => p.note && Number.isFinite(p.centsOff)).map(p => Math.abs(p.centsOff));
  if (cents.length === 0) return 0;
  const avg = cents.reduce((a, b) => a + b, 0) / cents.length;
  return Math.max(0, Math.min(100, Math.round(100 - avg * 1.2)));
}

// Steadiness = how little the pitch wobbles WITHIN each sustained note. Measured
// over runs of consecutive same-note samples (broken across silence), weighted by
// run length so a long held note counts more than a passing one.
function calcStabilityScore(samples: CentsSample[]): number {
  if (samples.length < 2) return 0;
  let totalVar = 0;
  let totalWeight = 0;
  let groupNote = samples[0].note;
  let groupVals: number[] = [samples[0].centsOff];
  let prevTime = samples[0].time;

  const flush = () => {
    if (groupVals.length >= 2) {
      const mean = groupVals.reduce((a, b) => a + b, 0) / groupVals.length;
      const variance = groupVals.reduce((s, c) => s + (c - mean) ** 2, 0) / groupVals.length;
      totalVar += variance * groupVals.length;
      totalWeight += groupVals.length;
    }
  };

  for (let i = 1; i < samples.length; i++) {
    const p = samples[i];
    if (p.note === groupNote && p.time - prevTime <= SAMPLE_GAP) {
      groupVals.push(p.centsOff);
    } else {
      flush();
      groupNote = p.note;
      groupVals = [p.centsOff];
    }
    prevTime = p.time;
  }
  flush();

  if (totalWeight === 0) return 50;
  const avgVar = totalVar / totalWeight;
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
        const seg = segments.find(s => currentDriftStart >= s.start - 0.5 && currentDriftStart <= s.end + 0.5);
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
    const seg = segments.find(s => currentDriftStart >= s.start - 0.5 && currentDriftStart <= s.end + 0.5);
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
  centsHistory: CentsSample[],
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

  const pitch_score = calcPitchScore(centsHistory);
  const stability_score = calcStabilityScore(centsHistory);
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
    const segSamples = getSegmentSamples(seg, centsHistory);
    const segTargets = getSegmentTargetNotes(seg, targetNotes);

    // A line with effectively no detected audio — the singer skipped it or ran
    // out of breath. Flag it plainly instead of reporting 0% pitch / "unsteady",
    // which reads as if they sang it badly rather than not at all. Judge this on
    // the dense voiced samples (overlapping the line in time), so a note held
    // across the line boundary still counts as having sung it.
    const sungDuration = segRecords.reduce((sum, r) => sum + Math.max(0, r.end - r.start), 0);
    if (segSamples.length === 0 || sungDuration < 0.25) {
      return {
        text: seg.text,
        start: seg.start,
        end: seg.end,
        pitch_score: 0,
        stability_score: 0,
        timing_score: 0,
        problem_spots: [{
          time: (seg.start + seg.end) / 2,
          type: "breath",
          segment_text: seg.text,
          detail: "No audio detected — possibly out of breath",
        }],
      };
    }

    const segPitch = calcPitchScore(segSamples);
    const segStability = calcStabilityScore(segSamples);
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

  // The line breakdown + timeline render the GLOBAL problem_spots list (mapped
  // to lines by time), so the per-line "no audio" flag above won't show on its
  // own — surface those lines in the global list too.
  const silentSpots: ProblemSpot[] = segment_scores
    .filter(s => s.problem_spots.length === 1 && s.problem_spots[0].detail.startsWith("No audio detected"))
    .map(s => s.problem_spots[0]);

  const problem_spots = [
    ...findProblemSpots(pitchRecords, targetNotes, activeSegments),
    ...silentSpots,
  ].sort((a, b) => a.time - b.time);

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