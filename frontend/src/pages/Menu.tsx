import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import ProfileBar from "../components/ProfileBar";
import SettingsModal from "../components/SettingsModal";

// Circular waveform around the badge: bars radiate outward from this radius,
// and the whole ring spins (see .menu-ring-spin) so the wave pattern orbits.
const RING_BARS = 60;
const RING_RADIUS = 148;
const RING_MIN_PX = 9;
const RING_MAX_PX = 22;
// Length-pulse phase spread = 2 wavelengths × the 1.8s pulse (see index.css),
// so the travelling length-change wraps the ring seamlessly.
const RING_PULSE_SPAN = 3.6;
// Fixed wave silhouette = sum of a few harmonics so it reads as a musical
// waveform, not uniform teeth. Integer frequencies keep it seamless where the
// ring closes, so there's no visible joint as it rotates.
const RING_HEIGHTS = Array.from({ length: RING_BARS }, (_, i) => {
  const t = (i / RING_BARS) * Math.PI * 2;
  const v =
    Math.sin(t * 3) * 0.5 + Math.sin(t * 5 + 1.3) * 0.3 + Math.sin(t * 8 + 2.1) * 0.2;
  return 0.5 + 0.5 * v;
});

// Renders a step description with its sponsor's name in the sponsor's brand colour.
const renderDesc = (desc: string, sponsor?: { name: string; color: string }) => {
  if (!sponsor) return desc;
  const [before, ...rest] = desc.split(sponsor.name);
  if (rest.length === 0) return desc;
  return (
    <>
      {before}
      <span className="font-semibold" style={{ color: sponsor.color }}>{sponsor.name}</span>
      {rest.join(sponsor.name)}
    </>
  );
};

// Fixed scatter of twinkling "motes" inside each side panel (the sparkles in the
// reference capsule). Positions/sizes/timings are baked so they read as organic.
const MOTES = [
  { x: "16%", y: "32%", s: 3, d: "0s", dur: "3.2s" },
  { x: "29%", y: "66%", s: 2, d: "0.7s", dur: "2.6s" },
  { x: "43%", y: "24%", s: 2.5, d: "1.4s", dur: "3.6s" },
  { x: "57%", y: "70%", s: 3, d: "0.4s", dur: "2.9s" },
  { x: "70%", y: "36%", s: 2, d: "1.1s", dur: "3.3s" },
  { x: "82%", y: "60%", s: 2.5, d: "0.2s", dur: "2.7s" },
  { x: "11%", y: "56%", s: 2, d: "1.9s", dur: "3.0s" },
];

// Glassy "alive" atmosphere for a panel: a slow light sheen + twinkling motes,
// tinted to the panel's own colour. Sits behind the label (which is z-10).
const PanelAtmosphere = ({ mote }: { mote: string }) => (
  <>
    {MOTES.map((m, i) => (
      <span
        key={i}
        className="mote pointer-events-none"
        style={{
          left: m.x,
          top: m.y,
          width: m.s,
          height: m.s,
          background: mote,
          boxShadow: `0 0 6px ${mote}`,
          animationDelay: m.d,
          animationDuration: m.dur,
        }}
      />
    ))}
  </>
);

const Menu = () => {
  const navigate = useNavigate();
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Which side panel is hovered → lights up that half of the screen.
  const [hoveredSide, setHoveredSide] = useState<"left" | "right" | null>(null);
  // Brief burst on logo click → flashes both half-screen glows and pops both panels.
  const [flash, setFlash] = useState(false);
  const [grown, setGrown] = useState(false);
  const flashTimer = useRef<number | null>(null);
  const growTimer = useRef<number | null>(null);
  const howItWorksRef = useRef<HTMLDivElement>(null);

  // Clicking the logo flashes both half-screen glows and grows both side panels,
  // each settling back on its own timer.
  const fireCharge = () => {
    setFlash(true);
    setGrown(true);
    if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlash(false), 850);
    if (growTimer.current !== null) window.clearTimeout(growTimer.current);
    growTimer.current = window.setTimeout(() => setGrown(false), 420);
  };

  const steps: { num: string; label: string; color: string; desc: string; sponsor?: { name: string; color: string } }[] = [
    { num: "1", label: "Search", color: "#7dd3fc", desc: "Browse Encore's own library — every song comes with its audio, artwork and timed lyrics." },
    { num: "2", label: "Sing", color: "#38bdf8", desc: "Your mic picks up every note in real time — pitch and timing tracked live as you sing." },
    { num: "3", label: "Analyze", color: "#0ea5e9", desc: "Sing against the full mix, or drop the vocals out: songs with real stems play them, and anything else has its centre channel cancelled right here in your browser." },
    { num: "4", label: "Improve", color: "#4b7bf5", desc: "See your grade, problem spots, and a line-by-line breakdown, with coaching notes your browser can read aloud. Re-sing and improve!" },
  ];

  return (
    <div className="relative bg-[#06070c] w-full min-h-screen text-white overflow-hidden">
      {/* Background — ambient light cast by the menu bar & circle, anchored
          to the first screen where they sit. No random glows. */}
      <div className="absolute top-0 left-0 right-0 h-screen overflow-hidden pointer-events-none">
        {/* wide soft wash from the bar */}
        <div className="absolute inset-0" style={{ background: "radial-gradient(42% 30% at 50% 48%, rgba(37,99,235,0.12), transparent 72%)" }} />
        {/* brighter core glow from the circle */}
        <div className="absolute inset-0" style={{ background: "radial-gradient(20rem 20rem at 50% 48%, rgba(56,189,248,0.2), rgba(56,189,248,0.06) 45%, transparent 70%)" }} />
        {/* settle the edges back into black */}
        <div className="absolute inset-0" style={{ background: "radial-gradient(75% 75% at 50% 48%, transparent 55%, #06070c 100%)" }} />
        {/* hover glow — each side panel lights up its half of the screen in its
            own accent (My Songs → white, Search → blue) */}
        <div
          className="absolute inset-0 transition-opacity duration-500 ease-out"
          style={{
            opacity: hoveredSide === "left" || flash ? 1 : 0,
            background: "radial-gradient(62% 50% at 0% 50%, rgba(255,255,255,0.15) 0%, rgba(255,255,255,0.05) 34%, rgba(255,255,255,0) 82%)",
            filter: "blur(36px)",
          }}
        />
        <div
          className="absolute inset-0 transition-opacity duration-500 ease-out"
          style={{
            opacity: hoveredSide === "right" || flash ? 1 : 0,
            background: "radial-gradient(62% 50% at 100% 50%, rgba(56,189,248,0.2) 0%, rgba(56,189,248,0.07) 34%, rgba(56,189,248,0) 82%)",
            filter: "blur(36px)",
          }}
        />
      </div>

      {/* Minimal top bar — settings + profile; brand + nav live in the bar below */}
      <div className="absolute top-0 right-0 z-30 flex items-center justify-end gap-1 px-8 py-3">
        <button
          onClick={() => setSettingsOpen(true)}
          className="flex h-11 w-11 items-center justify-center rounded-lg text-white/40 hover:text-white/80 hover:bg-white/5 transition-colors"
          aria-label="Settings"
          title="Settings"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
        </button>
        <ProfileBar />
      </div>

      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />

      <main className="relative z-10 max-w-5xl mx-auto px-8 pb-20">
        {/* Central menu bar — vertically centered focal point */}
        <div className="relative flex flex-col items-center justify-center min-h-screen mb-24">
          <div className="relative flex flex-col sm:flex-row items-center justify-center w-full max-w-5xl">
            {/* left segment — My Songs (frosted blue-white panel) */}
            <button
              onClick={() => navigate("/my-songs")}
              onMouseEnter={() => setHoveredSide("left")}
              onMouseLeave={() => setHoveredSide(null)}
              className={`menu-lift group relative w-full sm:flex-1 h-44 overflow-hidden rounded-[2.25rem] sm:rounded-l-[2.25rem] sm:rounded-r-none border-2 border-white/25 sm:border-r-0 cursor-pointer sm:[transform:skewX(-9deg)] origin-bottom-right${grown ? " menu-grown" : ""}`}
              style={{
                background: "linear-gradient(135deg, rgba(255,255,255,0.07), rgba(186,222,255,0.2))",
                boxShadow: "0 16px 50px -14px rgba(180,210,255,0.3), inset 0 1px 0 0 rgba(255,255,255,0.35), inset 0 0 36px rgba(255,255,255,0.06)",
              }}
            >
              <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-transparent via-white/70 to-transparent" />
              <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300" style={{ background: "radial-gradient(ellipse at 75% 10%, rgba(255,255,255,0.28), transparent 60%)" }} />
              <PanelAtmosphere mote="rgba(255,255,255,0.9)" />
              <div className="relative z-10 h-full flex items-center justify-center px-8 sm:pr-36 sm:pl-8 sm:[transform:skewX(9deg)]">
                <h2 className="text-[30px] font-black text-white tracking-tight leading-none drop-shadow-[0_1px_8px_rgba(180,210,255,0.4)]">My Library</h2>
              </div>
            </button>

            {/* center brand badge — the focal logo that pops out */}
            <button
              onClick={fireCharge}
              className="menu-badge group relative z-20 mx-0 -my-6 sm:my-0 sm:-mx-24 shrink-0 self-center flex h-44 w-44 sm:h-72 sm:w-72 items-center justify-center rounded-full hover:brightness-110 cursor-pointer"
              style={{
                background: "linear-gradient(90deg, #7dd3fc, #38bdf8 50%, #2563eb)",
                boxShadow: "0 0 0 9px rgba(8,9,14,0.9), 0 0 90px rgba(56,189,248,0.55), 0 0 150px rgba(37,99,235,0.4), inset 0 2px 16px rgba(255,255,255,0.3)",
              }}
            >
              {/* circular audio waveform — bars radiate out and a wave travels
                  around the ring; swells + brightens on hover (.menu-ring) */}
              <div className="menu-ring absolute inset-0 pointer-events-none scale-[0.611] sm:scale-100" aria-hidden="true">
                <div className="menu-ring-spin">
                  {RING_HEIGHTS.map((h, i) => (
                    <div
                      key={i}
                      className="ring-bar-wrap"
                      style={{ transform: `rotate(${(i * 360) / RING_BARS}deg) translateY(-${RING_RADIUS}px)` }}
                    >
                      <div
                        className="ring-bar"
                        style={{
                          height: Math.round(RING_MIN_PX + h * (RING_MAX_PX - RING_MIN_PX)),
                          animationDelay: `${(-(i / RING_BARS) * RING_PULSE_SPAN).toFixed(3)}s`,
                        }}
                      />
                    </div>
                  ))}
                </div>
              </div>
              {/* glossy highlight + inner ring */}
              <div className="absolute inset-0 rounded-full" style={{ background: "radial-gradient(circle at 32% 22%, rgba(255,255,255,0.45), transparent 48%)" }} />
              <div className="absolute inset-4 rounded-full border border-white/20" />
              <h1 className="relative z-10 text-[36px] font-black tracking-tight text-white leading-none drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]">Encore</h1>
            </button>

            {/* right segment — Search (primary); skew mirrored so it tucks under the logo */}
            <button
              onClick={() => navigate("/search")}
              onMouseEnter={() => setHoveredSide("right")}
              onMouseLeave={() => setHoveredSide(null)}
              className={`menu-lift group relative w-full sm:flex-1 h-44 overflow-hidden rounded-[2.25rem] sm:rounded-r-[2.25rem] sm:rounded-l-none border-2 border-sky-400/40 sm:border-l-0 cursor-pointer sm:[transform:skewX(9deg)] origin-bottom-left${grown ? " menu-grown" : ""}`}
              style={{
                background: "linear-gradient(225deg, rgba(56,189,248,0.1), rgba(37,99,235,0.3))",
                boxShadow: "0 16px 50px -14px rgba(56,189,248,0.5), inset 0 1px 0 0 rgba(125,211,252,0.45), inset 0 0 36px rgba(56,189,248,0.12)",
              }}
            >
              <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-transparent via-sky-300/80 to-transparent" />
              <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300" style={{ background: "radial-gradient(ellipse at 25% 10%, rgba(56,189,248,0.4), transparent 60%)" }} />
              <PanelAtmosphere mote="rgba(186,230,253,0.92)" />
              <div className="relative z-10 h-full flex items-center justify-center px-8 sm:pl-36 sm:pr-8 sm:[transform:skewX(-9deg)]">
                <h2 className="text-[30px] font-black text-white tracking-tight leading-none drop-shadow-[0_1px_8px_rgba(56,189,248,0.5)]">Search Songs</h2>
              </div>
            </button>
          </div>

          {/* Scroll hint — nudges down to the "How it works" walkthrough */}
          <button
            onClick={() => howItWorksRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
            className="absolute bottom-6 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 text-white/35 hover:text-white/70 transition-colors"
            aria-label="See how it works"
          >
            <span className="text-[10px] uppercase tracking-[0.3em] font-bold">See more</span>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="animate-bounce">
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>

        </div>

        {/* How it works */}
        <div ref={howItWorksRef} className="mb-4 scroll-mt-10">
          <div className="flex items-center gap-4 mb-10">
            <div className="h-px flex-1 bg-gradient-to-r from-transparent via-white/[0.06] to-transparent" />
            <h2 className="text-[10px] uppercase tracking-[0.35em] text-white/30 font-bold">How it works</h2>
            <div className="h-px flex-1 bg-gradient-to-r from-transparent via-white/[0.06] to-transparent" />
          </div>
          <div className="flex flex-col md:flex-row items-start">
            {steps.map((step, i) => (
              <div key={i} className="group relative flex-1 flex flex-col items-center text-center px-4 pb-2">
                {/* running connector line behind the node */}
                {i < steps.length - 1 && (
                  <div className="hidden md:block absolute top-8 left-1/2 w-full h-px" style={{ background: `linear-gradient(to right, ${step.color}55, ${steps[i + 1].color}55)` }} />
                )}
                {/* node */}
                <div
                  className="relative z-10 w-16 h-16 rounded-full flex items-center justify-center text-xl font-black transition-all duration-300 group-hover:scale-110 bg-[#0a0a0f]"
                  style={{
                    color: step.color,
                    boxShadow: `0 0 0 1.5px ${step.color}, 0 0 24px ${step.color}50, inset 0 0 18px ${step.color}22`,
                  }}
                >
                  {step.num}
                </div>
                <span className="text-[15px] font-black mt-5 tracking-tight" style={{ color: step.color }}>
                  {step.label}
                </span>
                <p className="text-[12px] text-white/40 leading-relaxed mt-2 max-w-[16rem] group-hover:text-white/55 transition-colors">
                  {renderDesc(step.desc, step.sponsor)}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="mt-24 pt-10 flex flex-col items-center gap-5">
          <span className="text-[9px] font-bold uppercase tracking-[0.4em] text-white/25">Powered by</span>

          {/* glossy partner bar — each partner in its own brand colour */}
          <div
            className="relative flex items-center rounded-full px-7 py-3 border border-white/[0.08] backdrop-blur-xl"
            style={{
              background: "linear-gradient(180deg, rgba(255,255,255,0.06), rgba(255,255,255,0.015))",
              boxShadow: "0 8px 40px -8px rgba(0,0,0,0.6), inset 0 1px 0 0 rgba(255,255,255,0.08)",
            }}
          >
            {/* top sheen */}
            <div className="absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-white/30 to-transparent rounded-full" />

            {/* What actually powers the app now — no third-party services are
                involved, so nothing here credits one. */}
            <span className="text-[12px] font-bold tracking-wide cursor-default transition hover:brightness-110" style={{ color: "#7dd3fc" }}>Own catalog</span>
            <span className="mx-4 h-3.5 w-px bg-white/15" />
            <span className="text-[12px] font-bold tracking-wide cursor-default transition hover:brightness-110" style={{ color: "#38bdf8" }}>In-browser DSP</span>
            <span className="mx-4 h-3.5 w-px bg-white/15" />
            <span className="text-[12px] font-bold tracking-wide cursor-default transition hover:brightness-110" style={{ color: "#ffffff" }}>No API keys</span>
          </div>
        </div>
      </main>
    </div>
  );
};

export default Menu;