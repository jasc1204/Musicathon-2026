import { memo, useId, useMemo } from "react";
import type { NoteEvent } from "../utils/music";

export interface CentsPoint {
  time: number;
  centsOff: number;
  note: string;
  targetNote: string;
}

export interface LaneMarker {
  time: number;
  type: "pitch" | "stability" | "breath" | "timing";
}

interface Props {
  startTime: number;
  endTime: number;
  centsHistory: CentsPoint[];
  targetNotes: NoteEvent[];
  variant?: "line" | "timeline";
  playheadTime?: number | null;
  markers?: LaneMarker[];
  onScrub?: (time: number) => void;
}

const W = 1000;
const CENTS_RANGE = 100;
const GAP = 0.4;

const colorForCents = (c: number): string => {
  const a = Math.abs(c);
  if (a <= 25) return "#34d399";
  if (a <= 50) return "#facc15";
  return "#f87171";
};

const markerColor = (t: string): string =>
  t === "pitch" ? "#f87171" : t === "stability" ? "#fb923c" : t === "breath" ? "#7dd3fc" : "#facc15";

const PitchReplayLane = memo(({
  startTime,
  endTime,
  centsHistory,
  targetNotes,
  variant = "line",
  playheadTime = null,
  markers = [],
  onScrub,
}: Props) => {
  const clipId = useId();
  const H = variant === "timeline" ? 120 : 46;
  const pad = variant === "timeline" ? 14 : 6;
  const span = Math.max(0.25, endTime - startTime);
  const timeToX = (t: number) => ((t - startTime) / span) * W;
  const centsToY = (c: number) => {
    const cl = Math.max(-CENTS_RANGE, Math.min(CENTS_RANGE, c));
    return H / 2 - (cl / CENTS_RANGE) * (H / 2 - pad);
  };

  const { points, segments, targetBars } = useMemo(() => {
    let pts = centsHistory.filter((p) => p.time >= startTime - 0.1 && p.time <= endTime + 0.1);
    // downsample timeline for perf
    if (variant === "timeline" && pts.length > 600) {
      const stride = Math.ceil(pts.length / 600);
      pts = pts.filter((_, i) => i % stride === 0);
    }
    const segs: Array<{ x1: number; y1: number; x2: number; y2: number; color: string }> = [];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      if (b.time - a.time > GAP) continue; // break across silence
      segs.push({
        x1: timeToX(a.time),
        y1: centsToY(a.centsOff),
        x2: timeToX(b.time),
        y2: centsToY(b.centsOff),
        color: colorForCents(b.centsOff),
      });
    }
    const targets = targetNotes.filter((n) => n.end > startTime && n.start < endTime);
    return { points: pts, segments: segs, targetBars: targets };
  }, [centsHistory, targetNotes, startTime, endTime, variant]);

  const revealing = playheadTime != null;
  const playX = revealing ? timeToX(playheadTime as number) : 0;

  const playCents = useMemo(() => {
    if (!revealing || points.length === 0) return null;
    const t = playheadTime as number;
    if (t <= points[0].time) return points[0].centsOff;
    if (t >= points[points.length - 1].time) return points[points.length - 1].centsOff;
    for (let i = 1; i < points.length; i++) {
      if (points[i].time >= t) {
        const a = points[i - 1];
        const b = points[i];
        if (b.time - a.time > GAP) return null; // in a silence gap
        const r = (t - a.time) / (b.time - a.time);
        return a.centsOff + (b.centsOff - a.centsOff) * r;
      }
    }
    return null;
  }, [revealing, playheadTime, points]);

  const Segments = ({ opacity }: { opacity: number }) => (
    <g opacity={opacity}>
      {segments.map((s, i) => (
        <line
          key={i}
          x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2}
          stroke={s.color}
          strokeWidth={variant === "timeline" ? 2 : 2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </g>
  );

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className={`w-full block ${onScrub ? "cursor-pointer" : ""}`}
      style={{ height: variant === "timeline" ? 120 : 46 }}
      preserveAspectRatio="none"
      onClick={onScrub ? (e) => {
        const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
        const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        onScrub(startTime + frac * span);
      } : undefined}
    >
      <defs>
        <clipPath id={clipId}>
          <rect x={0} y={0} width={Math.max(0, playX)} height={H} />
        </clipPath>
      </defs>

      {/* good zone band */}
      <rect x={0} y={centsToY(25)} width={W} height={centsToY(-25) - centsToY(25)} fill="rgba(52,211,153,0.06)" />
      {/* center (on-pitch) line */}
      <line x1={0} y1={centsToY(0)} x2={W} y2={centsToY(0)} stroke="rgba(255,255,255,0.14)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      {variant === "timeline" && (
        <>
          <line x1={0} y1={centsToY(50)} x2={W} y2={centsToY(50)} stroke="rgba(250,204,21,0.1)" strokeWidth={1} strokeDasharray="3 5" vectorEffect="non-scaling-stroke" />
          <line x1={0} y1={centsToY(-50)} x2={W} y2={centsToY(-50)} stroke="rgba(250,204,21,0.1)" strokeWidth={1} strokeDasharray="3 5" vectorEffect="non-scaling-stroke" />
        </>
      )}

      {/* target note ghost bars */}
      {targetBars.map((n, i) => (
        <rect
          key={`t-${i}`}
          x={timeToX(Math.max(n.start, startTime))}
          y={centsToY(0) - (variant === "timeline" ? 2 : 1.5)}
          width={Math.max(1, timeToX(Math.min(n.end, endTime)) - timeToX(Math.max(n.start, startTime)))}
          height={variant === "timeline" ? 4 : 3}
          fill="rgba(125,211,252,0.22)"
        />
      ))}

      {/* trace — dim base, bright revealed copy clipped to playhead */}
      {revealing ? (
        <>
          <Segments opacity={0.28} />
          <g clipPath={`url(#${clipId})`}>
            <Segments opacity={1} />
          </g>
        </>
      ) : (
        <Segments opacity={1} />
      )}

      {/* markers (timeline) */}
      {markers.map((m, i) => {
        const x = timeToX(m.time);
        if (x < 0 || x > W) return null;
        return (
          <line
            key={`m-${i}`}
            x1={x} y1={2} x2={x} y2={H * 0.2}
            stroke={markerColor(m.type)} strokeWidth={2} strokeLinecap="round" vectorEffect="non-scaling-stroke"
          />
        );
      })}

      {/* playhead */}
      {revealing && (
        <>
          <line x1={playX} y1={0} x2={playX} y2={H} stroke="rgba(255,255,255,0.55)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          {playCents != null && (
            <>
              <line
                x1={playX} y1={centsToY(playCents) - 1.5} x2={playX} y2={centsToY(playCents) + 1.5}
                stroke={colorForCents(playCents)} strokeWidth={16} strokeLinecap="round" vectorEffect="non-scaling-stroke" opacity={0.25}
              />
              <line
                x1={playX} y1={centsToY(playCents) - 1.5} x2={playX} y2={centsToY(playCents) + 1.5}
                stroke={colorForCents(playCents)} strokeWidth={9} strokeLinecap="round" vectorEffect="non-scaling-stroke"
              />
            </>
          )}
        </>
      )}
    </svg>
  );
});

export default PitchReplayLane;
