import { useId } from "react";

/**
 * Album-cover fallback: a stylized vinyl record on a dark, sky-tinted tile.
 * Shown anywhere a Spotify cover is missing (rate-limited, not found, or not
 * yet resolved) so the UI never falls back to a bare letter or ♫ glyph.
 *
 * Sizing/rounding come from the parent via `className` (e.g. "w-16 h-16
 * rounded-lg"); the component fills that box and clips itself to it.
 * To use a raster image instead, drop it in /public and swap the <svg> for
 * an <img src="/vinyl.png" className="w-[82%] h-[82%]" />.
 */
export default function Vinyl({ className = "" }: { className?: string }) {
  const id = useId();
  // Groove rings from the label out to the rim.
  const grooves = [18, 21, 24, 27, 30, 33, 36, 39, 42, 45, 47];
  return (
    <div
      aria-hidden
      className={`flex items-center justify-center overflow-hidden ${className}`}
      style={{ background: "radial-gradient(circle at 32% 26%, rgba(56,189,248,0.16), #07070c 72%)" }}
    >
      <svg viewBox="0 0 100 100" className="w-[82%] h-[82%] drop-shadow-[0_4px_14px_rgba(0,0,0,0.55)]">
        <defs>
          <radialGradient id={`${id}-disc`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#1b1b24" />
            <stop offset="55%" stopColor="#0c0c12" />
            <stop offset="100%" stopColor="#040406" />
          </radialGradient>
          <radialGradient id={`${id}-sheen`} cx="35%" cy="28%" r="68%">
            <stop offset="0%" stopColor="rgba(125,211,252,0.22)" />
            <stop offset="34%" stopColor="rgba(56,189,248,0.05)" />
            <stop offset="72%" stopColor="rgba(0,0,0,0)" />
          </radialGradient>
          <radialGradient id={`${id}-label`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#14233f" />
            <stop offset="100%" stopColor="#0a1120" />
          </radialGradient>
        </defs>
        {/* disc */}
        <circle cx="50" cy="50" r="49" fill={`url(#${id}-disc)`} />
        {/* grooves */}
        {grooves.map((r) => (
          <circle key={r} cx="50" cy="50" r={r} fill="none" stroke="rgba(125,211,252,0.06)" strokeWidth="0.5" />
        ))}
        {/* blue sheen sweep */}
        <circle cx="50" cy="50" r="49" fill={`url(#${id}-sheen)`} />
        {/* center label */}
        <circle cx="50" cy="50" r="15.5" fill={`url(#${id}-label)`} stroke="rgba(125,211,252,0.28)" strokeWidth="0.6" />
        {/* spindle hole */}
        <circle cx="50" cy="50" r="2.1" fill="#06060a" stroke="rgba(125,211,252,0.35)" strokeWidth="0.3" />
        {/* outer rim highlight */}
        <circle cx="50" cy="50" r="49" fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="0.6" />
      </svg>
    </div>
  );
}
