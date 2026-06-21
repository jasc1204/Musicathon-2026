import { useMemo, useRef, useEffect, memo } from "react";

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
  const prevIndexRef = useRef(0);

  const activeSegmentIndex = useMemo(() => {
    if (!hasSegments) return 0;
    for (let i = segments.length - 1; i >= 0; i--) {
      if (playbackTime >= Number(segments[i].start) && playbackTime < Number(segments[i].end)) return i;
    }
    for (let i = segments.length - 1; i >= 0; i--) {
      if (playbackTime >= Number(segments[i].start)) return i;
    }
    return 0;
  }, [hasSegments, segments, playbackTime]);

  const jumpDistance = Math.abs(activeSegmentIndex - prevIndexRef.current);
  useEffect(() => { prevIndexRef.current = activeSegmentIndex; }, [activeSegmentIndex]);
  const shouldAnimate = jumpDistance <= 2;

  if (loading) return <p className="text-sm text-white/70 px-4 py-3">Loading lyrics...</p>;
  if (error) return <p className="rounded-xl border border-red-400/40 bg-red-500/10 p-3 text-sm text-red-200 mx-4 my-2">{error}</p>;
  if (!hasSegments) return <p className="text-sm text-white/70 px-4 py-3">No synced lyrics found for this track.</p>;

  return (
    <div className="overflow-hidden">
      {debug && (
        <div className="text-[10px] font-mono text-sky-400/60 px-4 pb-1">
          t={playbackTime.toFixed(2)} seg={activeSegmentIndex}
        </div>
      )}
      <div
        className="flex"
        style={{
          transform: `translateX(-${activeSegmentIndex * 50}%)`,
          transition: shouldAnimate ? "transform 700ms cubic-bezier(0.22, 1, 0.36, 1)" : "none",
        }}
      >
        {segments.map((seg, i) => {
          const isActive = i === activeSegmentIndex;
          const isNext = i === activeSegmentIndex + 1;
          return (
            <div
              key={`${seg.start}-${seg.end}-${i}`}
              className="w-1/2 flex-shrink-0 px-3 py-2 flex items-center"
            >
              <div className={`relative rounded-xl pl-5 pr-4 py-3 w-full transition-all duration-300 ${
                isActive
                  ? "bg-gradient-to-r from-sky-500/[0.12] via-sky-500/[0.04] to-transparent ring-1 ring-sky-400/15"
                  : isNext
                  ? "bg-white/[0.015]"
                  : ""
              }`}>
                {isActive && (
                  <span className="absolute left-0 top-2.5 bottom-2.5 w-1 rounded-full bg-gradient-to-b from-cyan-300 to-sky-500 shadow-[0_0_10px_rgba(56,189,248,0.6)]" />
                )}
                {isActive && seg.words && seg.words.length > 0 ? (
                  <p className="leading-8 text-[22px] font-semibold">
                    {seg.words.map((w, wi) => {
                      const isWordActive = playbackTime >= w.start && playbackTime < w.end;
                      const isSung = playbackTime >= w.end;
                      return (
                        <span
                          key={wi}
                          className={`transition-colors duration-150 ${
                            isWordActive ? "text-white" : isSung ? "text-sky-200/75" : "text-white/40"
                          }`}
                          style={isWordActive ? { textShadow: "0 0 16px rgba(125,211,252,0.55)" } : undefined}
                        >
                          {w.text}{debug ? <sup className="text-[9px] text-sky-400/50">{w.start.toFixed(1)}</sup> : ""}{" "}
                        </span>
                      );
                    })}
                  </p>
                ) : (
                  <p className={`whitespace-pre-line leading-8 ${isActive ? "text-[22px] text-white font-semibold" : isNext ? "text-lg text-white/35" : "text-white/12"}`}>
                    {seg.text}
                  </p>
                )}
                {debug && (
                  <div className="text-[9px] font-mono text-white/20 mt-1">
                    [{seg.start.toFixed(2)} - {seg.end.toFixed(2)}]
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// Memoized: pitch updates (detectedNote/centsOff) re-render the parent ~60×/s
// but never touch lyrics. Shallow prop compare skips those frames — segments is
// a stable ref, so Lyrics only re-renders when playbackTime actually advances.
export default memo(Lyrics);
