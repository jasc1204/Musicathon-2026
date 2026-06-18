import { useNavigate } from "react-router-dom";
import Navbar from "../components/Navbar";

const Menu = () => {
  const navigate = useNavigate();

  const steps = [
    { num: "1", label: "Search", color: "#38bdf8", desc: "Find any song — Musixmatch gives you synced lyrics and track info instantly." },
    { num: "2", label: "Sing", color: "#4ade80", desc: "Your mic picks up every note in real time. Pitch, timing, vibrato — all tracked live." },
    { num: "3", label: "Analyze", color: "#facc15", desc: "LALAL.AI isolates your voice from the mix. Get scored on pitch accuracy, stability, and rhythm." },
    { num: "4", label: "Improve", color: "#c084fc", desc: "See your grade, problem spots, and line-by-line breakdown. Re-sing and beat your score." },
  ];

  return (
    <div className="relative bg-[#0a0a0f] w-full min-h-screen text-white overflow-hidden">
      {/* Video background */}
      <video
        autoPlay
        loop
        muted
        playsInline
        className="absolute inset-0 w-full h-full object-cover opacity-[0.12]"
        style={{ filter: "blur(3px)" }}
      >
        <source src="/bg-video.mp4" type="video/mp4" />
      </video>
      <div className="absolute inset-0 bg-[#0a0a0f]/50" />

      {/* Header */}
      <div className="relative z-10">
        <Navbar />
      </div>

      <div className="relative z-10 max-w-5xl mx-auto px-8 pt-14 pb-20">
        {/* Hero */}
        <div className="mb-20">
            <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-sky-400/60 mb-4">AI Singing Coach</p>
            <h1 className="text-6xl font-black tracking-tight mb-5 leading-[1.05]">
              Your voice,<br />
              <span className="bg-gradient-to-r from-sky-400 via-violet-400 to-fuchsia-400 bg-clip-text text-transparent">supercharged.</span>
            </h1>
            <p className="text-white/40 text-[15px] max-w-md leading-relaxed">
              Sing along with synced lyrics, get scored line by line, and actually hear where you shine — and where you drift.
            </p>
        </div>

        {/* Main actions */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-24">
          <button
            onClick={() => navigate("/search")}
            className="group relative overflow-hidden rounded-2xl border border-white/[0.06] bg-white/[0.02] p-8 text-left transition-all duration-300 hover:bg-white/[0.04] hover:border-sky-500/30 hover:scale-[1.02] active:scale-[0.98] cursor-pointer"
          >
            <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-700" style={{ background: "radial-gradient(ellipse at 30% 20%, rgba(56,189,248,0.08), transparent 70%)" }} />
            <div className="absolute top-0 right-0 w-32 h-32 opacity-0 group-hover:opacity-100 transition-opacity duration-700 bg-gradient-to-bl from-sky-400/10 to-transparent rounded-2xl pointer-events-none" />
            <div className="relative z-10">
              <div className="w-12 h-12 rounded-2xl bg-sky-500/10 flex items-center justify-center mb-6 group-hover:bg-sky-500/20 transition-colors duration-300" style={{ boxShadow: "0 0 20px rgba(56,189,248,0.08)" }}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-sky-400">
                  <circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" />
                </svg>
              </div>
              <h3 className="text-xl font-bold text-white mb-2">Search Songs</h3>
              <p className="text-sm text-white/40 group-hover:text-white/55 transition-colors leading-relaxed">Find any song with synced lyrics from Musixmatch</p>
            </div>
          </button>

          <button
            onClick={() => navigate("/my-songs")}
            className="group relative overflow-hidden rounded-2xl border border-white/[0.06] bg-white/[0.02] p-8 text-left transition-all duration-300 hover:bg-white/[0.04] hover:border-violet-500/30 hover:scale-[1.02] active:scale-[0.98] cursor-pointer"
          >
            <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-700" style={{ background: "radial-gradient(ellipse at 30% 20%, rgba(192,132,252,0.08), transparent 70%)" }} />
            <div className="absolute top-0 right-0 w-32 h-32 opacity-0 group-hover:opacity-100 transition-opacity duration-700 bg-gradient-to-bl from-violet-400/10 to-transparent rounded-2xl pointer-events-none" />
            <div className="relative z-10">
              <div className="w-12 h-12 rounded-2xl bg-violet-500/10 flex items-center justify-center mb-6 group-hover:bg-violet-500/20 transition-colors duration-300" style={{ boxShadow: "0 0 20px rgba(192,132,252,0.08)" }}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-violet-400">
                  <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
                </svg>
              </div>
              <h3 className="text-xl font-bold text-white mb-2">My Songs</h3>
              <p className="text-sm text-white/40 group-hover:text-white/55 transition-colors leading-relaxed">Your library with saved audio — no re-upload needed</p>
            </div>
          </button>
        </div>

        {/* How it works */}
        <div className="mb-4">
          <div className="flex items-center gap-4 mb-10">
            <div className="h-px flex-1 bg-gradient-to-r from-transparent via-white/[0.06] to-transparent" />
            <h2 className="text-[10px] uppercase tracking-[0.35em] text-white/30 font-bold">How it works</h2>
            <div className="h-px flex-1 bg-gradient-to-r from-transparent via-white/[0.06] to-transparent" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            {steps.map((step, i) => (
              <div
                key={i}
                className="group relative rounded-2xl border border-white/[0.06] bg-white/[0.02] p-6 hover:bg-white/[0.04] hover:border-white/[0.1] transition-all duration-300 overflow-hidden"
              >
                <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none" style={{ background: `radial-gradient(ellipse at 50% 0%, ${step.color}10, transparent 70%)` }} />
                <div className="relative z-10">
                  <div className="flex items-center gap-3 mb-4">
                    <div
                      className="w-9 h-9 rounded-xl flex items-center justify-center text-sm font-black transition-all duration-300 group-hover:scale-110"
                      style={{
                        backgroundColor: `${step.color}18`,
                        color: step.color,
                        boxShadow: `0 0 20px ${step.color}30, inset 0 0 0 1px ${step.color}20`,
                      }}
                    >
                      {step.num}
                    </div>
                    <span className="text-sm font-bold" style={{ color: step.color }}>
                      {step.label}
                    </span>
                  </div>
                  <p className="text-[12px] text-white/40 leading-relaxed group-hover:text-white/50 transition-colors">
                    {step.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="mt-24 pt-8 border-t border-white/[0.04]">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-6">
              {[
                { name: "Musixmatch", accent: "#38bdf8" },
                { name: "LALAL.AI", accent: "#4ade80" },
                { name: "ElevenLabs", accent: "#c084fc" },
              ].map((p) => (
                <div key={p.name} className="flex items-center gap-1.5">
                  <div className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: p.accent, boxShadow: `0 0 8px ${p.accent}80` }} />
                  <span className="text-[11px] font-medium text-white/30">{p.name}</span>
                </div>
              ))}
            </div>
            <div className="flex items-center gap-4">
              <span className="text-[10px] text-white/15 font-mono"></span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Menu;