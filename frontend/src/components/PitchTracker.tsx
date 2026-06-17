import { useMemo, useRef, memo } from "react";
import { NOTE_ROWS } from "../utils/noteColors";
import { NoteEvent } from "../utils/music";

interface PitchTrackerProps {
  targetNotes: NoteEvent[];
  playbackTime: number;
  detectedNote: string | null;
  centsOff: number;
  currentTargetNote: NoteEvent | null;
}

const PITCH_TRACKER_WIDTH = 1000;
const CURSOR_X = 120;
const PIXELS_PER_SECOND = 140;
const NOTE_MIN_WIDTH = 6;
const RANGE_BUFFER = 2;
const NOTE_PX = 20;
const MIN_HEIGHT = 280;
const MAX_HEIGHT = 420;
const RANGE_LOOKAHEAD = 5;
const RANGE_LOOKBACK = 8;
const RANGE_LERP = 0.08;

const FULL_NOTE_Y_MAP = new Map<string, number>();
NOTE_ROWS.forEach((note, idx) => {
  const pct = (NOTE_ROWS.length - 1 - idx) / (NOTE_ROWS.length - 1);
  const topPad = MAX_HEIGHT * 0.05;
  const bottomPad = MAX_HEIGHT * 0.05;
  FULL_NOTE_Y_MAP.set(note, topPad + (1 - pct) * (MAX_HEIGHT - topPad - bottomPad));
});
const DEFAULT_NOTE_Y = MAX_HEIGHT / 2;

function noteToY(noteName: string, map: Map<string, number>): number {
  return map.get(noteName) ?? DEFAULT_NOTE_Y;
}

const areEqual = (prev: PitchTrackerProps, next: PitchTrackerProps): boolean =>
  prev.playbackTime === next.playbackTime &&
  prev.detectedNote === next.detectedNote &&
  prev.centsOff === next.centsOff &&
  prev.currentTargetNote?.note === next.currentTargetNote?.note &&
  prev.currentTargetNote?.start === next.currentTargetNote?.start &&
  prev.currentTargetNote?.end === next.currentTargetNote?.end &&
  prev.targetNotes === next.targetNotes;

const PitchTracker = memo(({
  targetNotes,
  playbackTime,
  detectedNote,
  centsOff,
  currentTargetNote,
}: PitchTrackerProps) => {
  const rangeRef = useRef({ min: 0, max: NOTE_ROWS.length - 1 });

  const targetRange = useMemo(() => {
    if (targetNotes.length === 0) return { min: 0, max: Math.max(0, NOTE_ROWS.length - 1) };
    const tStart = playbackTime - RANGE_LOOKBACK;
    const tEnd = playbackTime + RANGE_LOOKAHEAD;
    let minIdx = NOTE_ROWS.length - 1;
    let maxIdx = 0;
    let found = false;
    for (const n of targetNotes) {
      if (n.start >= tEnd || n.end <= tStart) continue;
      const idx = NOTE_ROWS.indexOf(n.note);
      if (idx === -1) continue;
      if (idx < minIdx) minIdx = idx;
      if (idx > maxIdx) maxIdx = idx;
      found = true;
    }
    if (!found) return { min: 0, max: Math.max(0, NOTE_ROWS.length - 1) };
    minIdx = Math.max(0, minIdx - RANGE_BUFFER);
    maxIdx = Math.min(NOTE_ROWS.length - 1, maxIdx + RANGE_BUFFER);
    return { min: minIdx, max: maxIdx };
  }, [targetNotes, playbackTime]);

  rangeRef.current = {
    min: rangeRef.current.min + (targetRange.min - rangeRef.current.min) * RANGE_LERP,
    max: rangeRef.current.max + (targetRange.max - rangeRef.current.max) * RANGE_LERP,
  };

  const smoothMin = Math.min(Math.round(rangeRef.current.min), Math.round(rangeRef.current.max));
  const smoothMax = Math.max(Math.round(rangeRef.current.min), Math.round(rangeRef.current.max));

  const { visibleRows, trackerHeight, yMap } = useMemo(() => {
    const sliced = NOTE_ROWS.slice(smoothMin, smoothMax + 1);
    const height = Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, sliced.length * NOTE_PX));
    const topPad = height * 0.05;
    const bottomPad = height * 0.05;
    const map = new Map<string, number>();
    sliced.forEach((note, idx) => {
      const pct = sliced.length > 1 ? (sliced.length - 1 - idx) / (sliced.length - 1) : 0.5;
      map.set(note, topPad + (1 - pct) * (height - topPad - bottomPad));
    });
    return { visibleRows: sliced, trackerHeight: height, yMap: map };
  }, [targetNotes, smoothMin, smoothMax]);

  const detectedY = useMemo(() => {
    if (!detectedNote) return null;
    const y = yMap.get(detectedNote);
    if (y !== undefined) return y;
    const topY = yMap.get(visibleRows[0]);
    const bottomY = yMap.get(visibleRows[visibleRows.length - 1]);
    if (topY === undefined || bottomY === undefined) return DEFAULT_NOTE_Y;
    const detIdx = NOTE_ROWS.indexOf(detectedNote);
    const topIdx = NOTE_ROWS.indexOf(visibleRows[0]);
    return detIdx < topIdx ? topY : bottomY;
  }, [detectedNote, yMap, visibleRows]);

  const noteHeight = 15;

  const displayItems = useMemo(() => {
    const items: Array<{ note: NoteEvent; x: number; width: number; y: number; isCurrent: boolean; isPast: boolean }> = [];
    for (const note of targetNotes) {
      const noteStart = Number(note.start);
      const noteEnd = Number(note.end);
      const x = CURSOR_X + (noteStart - playbackTime) * PIXELS_PER_SECOND;
      const width = Math.max(NOTE_MIN_WIDTH, (noteEnd - noteStart) * PIXELS_PER_SECOND);
      const y = noteToY(note.note, yMap);
      if (x + width < 0 || x > PITCH_TRACKER_WIDTH) continue;
      const isCurrent = currentTargetNote !== null && currentTargetNote.start === noteStart && currentTargetNote.end === noteEnd && currentTargetNote.note === note.note;
      const isPast = playbackTime >= noteEnd;
      items.push({ note, x, width, y, isCurrent, isPast });
    }
    return items;
  }, [targetNotes, playbackTime, currentTargetNote, yMap]);

  return (
    <div className="w-full overflow-hidden rounded-xl border border-white/5 bg-white/[0.02]">
      <svg
        viewBox={`0 0 ${PITCH_TRACKER_WIDTH} ${trackerHeight}`}
        className="w-full"
        style={{ display: "block" }}
        preserveAspectRatio="xMidYMid meet"
      >
        {displayItems.map((item) => (
          <g key={`${item.note.note}-${item.note.start}`}>
            <rect
              x={item.x}
              y={item.y - noteHeight / 2}
              width={item.width}
              height={noteHeight}
              rx={4}
              ry={4}
              fill={item.isCurrent ? "rgba(56,189,248,0.25)" : item.isPast ? "rgba(255,255,255,0.02)" : "rgba(255,255,255,0.06)"}
              stroke={item.isCurrent ? "rgba(56,189,248,0.4)" : item.isPast ? "rgba(255,255,255,0.03)" : "rgba(255,255,255,0.08)"}
              strokeWidth={item.isCurrent ? 1.5 : 1}
            />
            <text
              x={item.x + item.width / 2}
              y={item.y + 3}
              textAnchor="middle"
              fill={item.isCurrent ? "rgba(56,189,248,0.9)" : item.isPast ? "rgba(255,255,255,0.15)" : "rgba(255,255,255,0.45)"}
              fontSize={item.isCurrent ? 11 : 9}
              fontFamily="monospace"
              fontWeight={item.isCurrent ? "bold" : "normal"}
            >
              {item.note.note}
            </text>
          </g>
        ))}

        <line
          x1={CURSOR_X} y1={0} x2={CURSOR_X} y2={trackerHeight}
          stroke="white" strokeOpacity={0.08} strokeWidth={1.5}
          strokeDasharray="4 4"
        />

        {detectedY !== null && (() => {
          const absOff = Math.abs(centsOff);
          const dotColor = absOff <= 25 ? "rgb(52,211,153)" : absOff <= 50 ? "rgb(250,204,21)" : "rgb(248,113,113)";
          const glowColor = absOff <= 25 ? "rgba(52,211,153,0.15)" : absOff <= 50 ? "rgba(250,204,21,0.15)" : "rgba(248,113,113,0.15)";
          const sign = centsOff > 0 ? "+" : "";
          return (
            <g>
              <circle cx={CURSOR_X} cy={detectedY} r={16} fill={glowColor} />
              <circle cx={CURSOR_X} cy={detectedY} r={10} fill={glowColor} />
              <circle cx={CURSOR_X} cy={detectedY} r={6} fill={dotColor} stroke="white" strokeOpacity={0.6} strokeWidth={2} />
              <text x={CURSOR_X + 18} y={detectedY - 2} fill="white" fontSize={11} fontFamily="monospace" fontWeight="bold">
                {detectedNote}
              </text>
              <text x={CURSOR_X + 18} y={detectedY + 12} fill={dotColor} fontSize={9} fontFamily="monospace">
                {sign}{centsOff}c
              </text>
            </g>
          );
        })()}
      </svg>
    </div>
  );
}, areEqual);

export default PitchTracker;
