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
const FIXED_HEIGHT = 320;
// Look-ahead must cover the full visible width to the right of the cursor
// (≈ (WIDTH - CURSOR_X) / PIXELS_PER_SECOND ≈ 6.3s) so every on-screen note
// is included in the vertical-range calc and gets its true pitch row.
const RANGE_LOOKAHEAD = 7;
const RANGE_LOOKBACK = 8;
const RANGE_LERP = 0.08;

const DEFAULT_NOTE_Y = FIXED_HEIGHT / 2;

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

  const { visibleRows, yMap } = useMemo(() => {
    const sliced = NOTE_ROWS.slice(smoothMin, smoothMax + 1);
    const height = FIXED_HEIGHT;
    const topPad = height * 0.05;
    const bottomPad = height * 0.05;
    const map = new Map<string, number>();
    sliced.forEach((note, idx) => {
      const pct = sliced.length > 1 ? (sliced.length - 1 - idx) / (sliced.length - 1) : 0.5;
      map.set(note, topPad + (1 - pct) * (height - topPad - bottomPad));
    });
    return { visibleRows: sliced, yMap: map };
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

  const gridLines = useMemo(() => {
    return visibleRows.map((note) => {
      const y = yMap.get(note);
      if (y === undefined) return null;
      const isC = note.startsWith("C") && !note.includes("#");
      const isNatural = !note.includes("#");
      return { note, y, isC, isHalfStep: note.includes("#"), isNatural };
    }).filter(Boolean) as Array<{ note: string; y: number; isC: boolean; isHalfStep: boolean; isNatural: boolean }>;
  }, [visibleRows, yMap]);

  const displayItems = useMemo(() => {
    const items: Array<{
      note: NoteEvent;
      x: number;
      width: number;
      y: number;
      isCurrent: boolean;
      isPast: boolean;
      burnTier: "hot" | "burn" | null;
    }> = [];
    const absCents = Math.abs(centsOff);
    for (const note of targetNotes) {
      const noteStart = Number(note.start);
      const noteEnd = Number(note.end);
      const x = CURSOR_X + (noteStart - playbackTime) * PIXELS_PER_SECOND;
      const width = Math.max(NOTE_MIN_WIDTH, (noteEnd - noteStart) * PIXELS_PER_SECOND);
      if (x + width < 0 || x > PITCH_TRACKER_WIDTH) continue;
      // Place the note at its pitch row. If it falls outside the current
      // vertical window, clamp it to the nearest edge so it slides in from
      // the correct direction instead of stacking up in the lane's center.
      let y = yMap.get(note.note);
      if (y === undefined) {
        const idx = NOTE_ROWS.indexOf(note.note);
        const topIdx = NOTE_ROWS.indexOf(visibleRows[0]);
        const topY = yMap.get(visibleRows[0]) ?? DEFAULT_NOTE_Y;
        const bottomY = yMap.get(visibleRows[visibleRows.length - 1]) ?? DEFAULT_NOTE_Y;
        y = idx !== -1 && idx < topIdx ? topY : bottomY;
      }
      const isCurrent = currentTargetNote !== null && currentTargetNote.start === noteStart && currentTargetNote.end === noteEnd && currentTargetNote.note === note.note;
      const isPast = playbackTime >= noteEnd;
      let burnTier: "hot" | "burn" | null = null;
      if (isCurrent && detectedNote === note.note) {
        if (absCents <= 10) burnTier = "hot";
        else if (absCents <= 25) burnTier = "burn";
      }
      items.push({ note, x, width, y, isCurrent, isPast, burnTier });
    }
    return items;
  }, [targetNotes, playbackTime, currentTargetNote, yMap, visibleRows, detectedNote, centsOff]);

  return (
    <div className="relative w-full h-full overflow-hidden rounded-2xl border border-sky-400/[0.12] panel-inset"
      style={{ background: "linear-gradient(180deg, rgba(10,22,40,0.6) 0%, rgba(2,6,12,0.82) 100%)" }}
    >
      {/* Header chip */}
      <div className="absolute top-2.5 left-3 z-10 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-500/10 border border-sky-400/20 text-[9px] font-bold uppercase tracking-[0.22em] text-sky-200/80 pointer-events-none select-none">
        <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></svg>
        Key Notes
      </div>

      {/* Live target readout */}
      {currentTargetNote && (
        <div className="absolute top-2.5 right-3 z-10 flex items-center gap-2 pointer-events-none select-none">
          <span className="text-[9px] uppercase tracking-[0.2em] text-white/30 font-semibold">Target</span>
          <span className="px-2 py-0.5 rounded-md bg-sky-400/15 border border-sky-300/30 text-sky-100 text-xs font-bold font-mono tabular-nums">{currentTargetNote.note}</span>
        </div>
      )}

      <svg
        viewBox={`0 0 ${PITCH_TRACKER_WIDTH} ${FIXED_HEIGHT}`}
        className="w-full h-full"
        style={{ display: "block" }}
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          <linearGradient id="ktLeftFade" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#05090f" stopOpacity="0.95" />
            <stop offset="1" stopColor="#05090f" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="ktRightFade" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#05090f" stopOpacity="0" />
            <stop offset="1" stopColor="#05090f" stopOpacity="0.85" />
          </linearGradient>
          <linearGradient id="ktCursor" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="rgba(125,211,252,0)" />
            <stop offset="0.5" stopColor="rgba(125,211,252,0.55)" />
            <stop offset="1" stopColor="rgba(125,211,252,0)" />
          </linearGradient>
        </defs>

        {/* "Now" cursor band — faint highlight column under the playhead */}
        <rect x={CURSOR_X - 16} y={0} width={32} height={FIXED_HEIGHT} fill="rgba(125,211,252,0.035)" />

        {/* Semitone reference lines — like a piano roll.
            C rows get a stacked glow (faint wide halo + bright core)
            and a slow breathe so they read as scale boundaries.
            Naturals faint solid, sharps dashed. */}
        {gridLines.map((g) => (
          <g key={`grid-${g.note}`}>
            {g.isC && (
              <line
                x1={0} y1={g.y} x2={PITCH_TRACKER_WIDTH} y2={g.y}
                stroke="rgba(125,211,252,0.09)"
                strokeWidth={3}
                className="scale-glow"
              />
            )}
            <line
              x1={0} y1={g.y} x2={PITCH_TRACKER_WIDTH} y2={g.y}
              stroke={g.isC ? "rgba(186,230,253,0.32)" : g.isHalfStep ? "rgba(255,255,255,0.025)" : "rgba(255,255,255,0.045)"}
              strokeWidth={g.isC ? 1.2 : 1}
              strokeDasharray={g.isHalfStep ? "2 5" : undefined}
              className={g.isC ? "scale-glow" : undefined}
            />
          </g>
        ))}

        {displayItems.map((item) => {
          const { burnTier } = item;
          const flameLayers = burnTier === "hot"
            ? [
                { inset: 9, op: 0.10, color: "rgba(252,165,80,0.9)", cls: "note-burn-hot" },
                { inset: 6, op: 0.16, color: "rgba(251,191,36,0.9)", cls: "note-burn-hot" },
                { inset: 3.5, op: 0.22, color: "rgba(125,211,252,0.95)", cls: "note-burn" },
              ]
            : burnTier === "burn"
            ? [
                { inset: 7, op: 0.09, color: "rgba(251,191,36,0.8)", cls: "note-burn" },
                { inset: 4, op: 0.16, color: "rgba(125,211,252,0.9)", cls: "note-burn" },
              ]
            : [];
          const noteFill = burnTier === "hot"
            ? "rgba(224,253,255,0.55)"
            : burnTier === "burn"
            ? "rgba(103,232,249,0.4)"
            : item.isCurrent
            ? "rgba(103,232,249,0.22)"
            : item.isPast
            ? "rgba(255,255,255,0.015)"
            : "rgba(125,211,252,0.05)";
          const noteStroke = burnTier === "hot"
            ? "rgba(224,253,255,0.9)"
            : burnTier === "burn"
            ? "rgba(186,240,250,0.75)"
            : item.isCurrent
            ? "rgba(103,232,249,0.55)"
            : item.isPast
            ? "rgba(255,255,255,0.025)"
            : "rgba(125,211,252,0.18)";
          const labelFill = burnTier
            ? "rgba(255,255,255,0.98)"
            : item.isCurrent
            ? "rgba(186,240,250,0.95)"
            : item.isPast
            ? "rgba(255,255,255,0.12)"
            : "rgba(186,240,250,0.5)";
          return (
            <g key={`${item.note.note}-${item.note.start}`}>
              {/* Flame glow layers — stacked rounded rects behind the note,
                  no blur filter, flicker via CSS. */}
              {flameLayers.map((fl, i) => (
                <rect
                  key={`flame-${i}`}
                  x={item.x - fl.inset}
                  y={item.y - noteHeight / 2 - fl.inset}
                  width={item.width + fl.inset * 2}
                  height={noteHeight + fl.inset * 2}
                  rx={4 + fl.inset}
                  ry={4 + fl.inset}
                  fill={fl.color}
                  opacity={fl.op}
                  className={fl.cls}
                />
              ))}
              <rect
                x={item.x}
                y={item.y - noteHeight / 2}
                width={item.width}
                height={noteHeight}
                rx={4}
                ry={4}
                fill={noteFill}
                stroke={noteStroke}
                strokeWidth={item.isCurrent ? 1.5 : 1}
              />
              <text
                x={item.x + item.width / 2}
                y={item.y + 3}
                textAnchor="middle"
                fill={labelFill}
                fontSize={item.isCurrent ? 11 : 9}
                fontFamily="monospace"
                fontWeight={item.isCurrent ? "bold" : "normal"}
              >
                {item.note.note}
              </text>
            </g>
          );
        })}

        {/* Edge fades — notes dissolve as they enter from the right and
            exit to the left, instead of popping at the borders. */}
        <rect x={0} y={0} width={95} height={FIXED_HEIGHT} fill="url(#ktLeftFade)" />
        <rect x={PITCH_TRACKER_WIDTH - 80} y={0} width={80} height={FIXED_HEIGHT} fill="url(#ktRightFade)" />

        {/* Left-axis note labels (naturals), drawn over the left fade */}
        {gridLines.filter((g) => g.isNatural).map((g) => (
          <text
            key={`lbl-${g.note}`}
            x={10}
            y={g.y + 3}
            fill={g.isC ? "rgba(186,230,253,0.7)" : "rgba(186,230,253,0.26)"}
            fontSize={g.isC ? 9 : 8}
            fontFamily="monospace"
            fontWeight={g.isC ? "bold" : "normal"}
          >
            {g.note}
          </text>
        ))}

        {/* Playhead cursor — soft gradient line with end caps */}
        <rect x={CURSOR_X - 1} y={0} width={2} height={FIXED_HEIGHT} fill="url(#ktCursor)" />
        <circle cx={CURSOR_X} cy={4} r={2.5} fill="rgba(125,211,252,0.55)" />
        <circle cx={CURSOR_X} cy={FIXED_HEIGHT - 4} r={2.5} fill="rgba(125,211,252,0.55)" />

        {detectedY !== null && (() => {
          const absOff = Math.abs(centsOff);
          const dotColor = absOff <= 25 ? "rgb(52,211,153)" : absOff <= 50 ? "rgb(250,204,21)" : "rgb(248,113,113)";
          const glowColor = absOff <= 25 ? "rgba(52,211,153,0.18)" : absOff <= 50 ? "rgba(250,204,21,0.18)" : "rgba(248,113,113,0.18)";
          const sign = centsOff > 0 ? "+" : "";
          return (
            <g>
              <circle cx={CURSOR_X} cy={detectedY} r={18} fill={glowColor} className="pitch-pulse" />
              <circle cx={CURSOR_X} cy={detectedY} r={10} fill={glowColor} />
              <circle cx={CURSOR_X} cy={detectedY} r={6} fill={dotColor} stroke="white" strokeOpacity={0.7} strokeWidth={2} />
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
