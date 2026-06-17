import { useEffect, useMemo, useRef } from "react";

interface LyricSegment {
  start: number;
  end: number;
  text: string;
  words?: Array<{ start: number; end: number; text: string }>;
}

interface LyricsProps {
  segments?: LyricSegment[];
  playbackTime?: number;
  loading?: boolean;
  error?: string;
  debug?: boolean;
}

const Lyrics = ({
  segments = [],
  playbackTime = 0,
  loading = false,
  error = "",
  debug = false,
}: LyricsProps) => {
  const hasSegments = Array.isArray(segments) && segments.length > 0;
  const activeSegmentRef = useRef<HTMLDivElement | null>(null);

  const activeSegmentIndex = useMemo(() => {
    if (!hasSegments) return -1;
    for (let i = segments.length - 1; i >= 0; i--) {
      if (playbackTime >= Number(segments[i].start) && playbackTime < Number(segments[i].end)) return i;
    }
    for (let i = segments.length - 1; i >= 0; i--) {
      if (playbackTime >= Number(segments[i].start)) return i;
    }
    return -1;
  }, [hasSegments, segments, playbackTime]);

  const visibleSegments = useMemo(() => {
    if (!hasSegments || activeSegmentIndex < 0) {
      const first2 = segments.slice(0, 3);
      return first2.map((s, i) => ({ ...s, index: i, isActive: i === 0 }));
    }

    const start = activeSegmentIndex;
    const end = Math.min(segments.length, activeSegmentIndex + 2);
    const result = [];
    for (let i = start; i < end; i++) {
      result.push({ ...segments[i], index: i, isActive: i === activeSegmentIndex });
    }
    return result;
  }, [hasSegments, segments, activeSegmentIndex]);

  useEffect(() => {
    activeSegmentRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [activeSegmentIndex]);

  if (loading) return <p className="text-sm text-white/70">Loading lyrics...</p>;
  if (error) return <p className="rounded-xl border border-red-400/40 bg-red-500/10 p-3 text-sm text-red-200">{error}</p>;
  if (!hasSegments) return <p className="text-sm text-white/70">No synced lyrics found for this track. Try searching for a different song.</p>;

  return (
    <div className="flex flex-col justify-center text-gray-200 space-y-2">
      {debug && (
        <div className="text-[10px] font-mono text-sky-400/60 text-center">
          t={playbackTime.toFixed(2)} seg={activeSegmentIndex}
        </div>
      )}
      {visibleSegments.map((seg) => (
        <div
          key={`${seg.start}-${seg.end}-${seg.index}`}
          ref={seg.isActive ? activeSegmentRef : null}
          className={`rounded-lg px-3 py-2 transition-all duration-300 ${
            seg.isActive
              ? "bg-sky-500/20 text-white border border-sky-400/30"
              : "bg-white/[0.02] text-white/30 border border-transparent"
          }`}
        >
          {seg.isActive && seg.words && seg.words.length > 0 ? (
            <p className="leading-7">
              {seg.words.map((w, wi) => {
                const isWordActive = playbackTime >= w.start && playbackTime < w.end;
                return (
                  <span
                    key={wi}
                    className={isWordActive ? "text-white font-bold" : "text-white/70"}
                  >
                    {w.text}{debug ? <sup className="text-[9px] text-sky-400/50">{w.start.toFixed(1)}</sup> : ""}{" "}
                  </span>
                );
              })}
            </p>
          ) : (
            <p className="whitespace-pre-line leading-7">{seg.text}</p>
          )}
          {debug && (
            <div className="text-[9px] font-mono text-white/20 mt-1">
              [{seg.start.toFixed(2)} - {seg.end.toFixed(2)}]
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

export default Lyrics;