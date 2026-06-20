import { useNavigate } from "react-router-dom";
import ProfileBar from "../components/ProfileBar";

const Menu = () => {
  const navigate = useNavigate();

  const steps = [
    { num: "1", label: "Search", color: "#7dd3fc", desc: "Find any song — Musixmatch gives you synced lyrics and track info instantly." },
    { num: "2", label: "Sing", color: "#38bdf8", desc: "Your mic picks up every note in real time. Pitch, timing, vibrato — all tracked live." },
    { num: "3", label: "Analyze", color: "#0ea5e9", desc: "LALAL.AI isolates your voice from the mix. Get scored on pitch accuracy, stability, and rhythm." },
    { num: "4", label: "Improve", color: "#2563eb", desc: "See your grade, problem spots, and line-by-line breakdown. Re-sing and beat your score." },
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
      </div>

      {/* Minimal top bar — just the profile; brand + nav live in the menu bar below */}
      <div className="relative z-20 flex items-center justify-end px-8 py-3">
        <ProfileBar />
      </div>

      <div className="relative z-10 max-w-5xl mx-auto px-8 pt-10 pb-20">
        {/* osu!-style central menu bar — vertically centered focal point */}
        <div className="flex flex-col items-center justify-center min-h-[calc(100vh-7rem)] mb-24">
          <div className="relative flex items-center justify-center w-full max-w-5xl">
            {/* left segment — My Songs (frosted blue-white panel) */}
            <button
              onClick={() => navigate("/my-songs")}
              className="menu-lift group relative flex-1 h-44 overflow-hidden rounded-l-[2.25rem] border-2 border-white/25 border-r-0 cursor-pointer [transform:skewX(-9deg)] origin-bottom-right"
              style={{
                background: "linear-gradient(135deg, rgba(255,255,255,0.07), rgba(186,222,255,0.2))",
                boxShadow: "0 16px 50px -14px rgba(180,210,255,0.3), inset 0 1px 0 0 rgba(255,255,255,0.35), inset 0 0 36px rgba(255,255,255,0.06)",
              }}
            >
              <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-transparent via-white/70 to-transparent" />
              <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300" style={{ background: "radial-gradient(ellipse at 75% 10%, rgba(255,255,255,0.28), transparent 60%)" }} />
              <div className="relative z-10 h-full flex items-center justify-center pr-36 pl-8 [transform:skewX(9deg)]">
                <h3 className="text-[30px] font-black text-white tracking-tight leading-none drop-shadow-[0_1px_8px_rgba(180,210,255,0.4)]">My Songs</h3>
              </div>
            </button>

            {/* center brand badge — pops out like the osu! logo */}
            <button
              onClick={() => navigate("/menu")}
              className="group relative z-20 -mx-24 shrink-0 self-center flex h-72 w-72 items-center justify-center rounded-full transition-[transform,filter] duration-300 hover:scale-[1.12] hover:brightness-110 cursor-pointer"
              style={{
                background: "linear-gradient(90deg, #7dd3fc, #38bdf8 50%, #2563eb)",
                boxShadow: "0 0 0 9px rgba(8,9,14,0.9), 0 0 90px rgba(56,189,248,0.55), 0 0 150px rgba(37,99,235,0.4), inset 0 2px 16px rgba(255,255,255,0.3)",
              }}
            >
              {/* radiating light spikes — two layers pulsing out of phase */}
              <div
                className="menu-spikes absolute -inset-20 rounded-full pointer-events-none"
                style={{
                  background: "repeating-conic-gradient(from 0deg, transparent 0deg 4.2deg, rgba(255,255,255,0.65) 4.2deg 5deg)",
                  WebkitMaskImage: "radial-gradient(circle closest-side, transparent 62%, #000 70%, #000 84%, transparent 100%)",
                  maskImage: "radial-gradient(circle closest-side, transparent 62%, #000 70%, #000 84%, transparent 100%)",
                }}
              />
              <div
                className="menu-spikes-alt absolute -inset-20 rounded-full pointer-events-none"
                style={{
                  background: "repeating-conic-gradient(from 3deg, transparent 0deg 6.3deg, rgba(125,211,252,0.5) 6.3deg 7.5deg)",
                  WebkitMaskImage: "radial-gradient(circle closest-side, transparent 64%, #000 73%, transparent 100%)",
                  maskImage: "radial-gradient(circle closest-side, transparent 64%, #000 73%, transparent 100%)",
                }}
              />
              {/* glossy highlight + inner ring */}
              <div className="absolute inset-0 rounded-full" style={{ background: "radial-gradient(circle at 32% 22%, rgba(255,255,255,0.45), transparent 48%)" }} />
              <div className="absolute inset-4 rounded-full border border-white/20" />
              <span className="relative text-[36px] font-black tracking-tight text-white leading-none drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]">Musicathon</span>
            </button>

            {/* right segment — Search (primary); skew mirrored so it tucks under the logo */}
            <button
              onClick={() => navigate("/search")}
              className="menu-lift group relative flex-1 h-44 overflow-hidden rounded-r-[2.25rem] border-2 border-sky-400/40 border-l-0 cursor-pointer [transform:skewX(9deg)] origin-bottom-left"
              style={{
                background: "linear-gradient(225deg, rgba(56,189,248,0.1), rgba(37,99,235,0.3))",
                boxShadow: "0 16px 50px -14px rgba(56,189,248,0.5), inset 0 1px 0 0 rgba(125,211,252,0.45), inset 0 0 36px rgba(56,189,248,0.12)",
              }}
            >
              <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-transparent via-sky-300/80 to-transparent" />
              <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300" style={{ background: "radial-gradient(ellipse at 25% 10%, rgba(56,189,248,0.4), transparent 60%)" }} />
              <div className="relative z-10 h-full flex items-center justify-center pl-36 pr-8 [transform:skewX(-9deg)]">
                <h3 className="text-[30px] font-black text-white tracking-tight leading-none drop-shadow-[0_1px_8px_rgba(56,189,248,0.5)]">Search Songs</h3>
              </div>
            </button>
          </div>

          <p className="text-white/40 text-[15px] max-w-md text-center leading-relaxed mt-14">
            Sing along with synced lyrics, get scored line by line, and actually hear where you shine — and where you drift.
          </p>
        </div>

        {/* How it works */}
        <div className="mb-4">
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
                  {step.desc}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="mt-24 pt-10 flex flex-col items-center gap-5">
          <span className="text-[9px] font-bold uppercase tracking-[0.4em] text-white/25">Powered by</span>

          {/* glossy partner bar — clean text, no colored chips */}
          <div
            className="relative flex items-center rounded-full px-7 py-3 border border-white/[0.08] backdrop-blur-xl"
            style={{
              background: "linear-gradient(180deg, rgba(255,255,255,0.06), rgba(255,255,255,0.015))",
              boxShadow: "0 8px 40px -8px rgba(0,0,0,0.6), inset 0 1px 0 0 rgba(255,255,255,0.08)",
            }}
          >
            {/* top sheen */}
            <div className="absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-white/30 to-transparent rounded-full" />

            <span className="text-[12px] font-bold tracking-wide text-white/60 hover:text-white/90 transition-colors cursor-default">Musixmatch</span>
            <span className="mx-4 h-3.5 w-px bg-white/15" />
            <span className="text-[12px] font-bold tracking-wide text-white/60 hover:text-white/90 transition-colors cursor-default">LALAL.AI</span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Menu;