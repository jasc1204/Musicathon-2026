import { useNavigate } from "react-router-dom";
import ProfileBar from "../components/ProfileBar";

const Menu = () => {
  const navigate = useNavigate();

  const steps = [
    { num: "01", label: "Search", color: "#38bdf8", desc: "Find any song — Musixmatch gives you synced lyrics and track info instantly." },
    { num: "02", label: "Sing", color: "#4ade80", desc: "Your mic picks up every note in real time. Pitch, timing, vibrato — all tracked live." },
    { num: "03", label: "Analyze", color: "#facc15", desc: "LALAL.AI isolates your voice from the mix. Get scored on pitch accuracy, stability, and rhythm." },
    { num: "04", label: "Improve", color: "#c084fc", desc: "See your grade, problem spots, and line-by-line breakdown. Re-sing and beat your score." },
  ];

  return (
    <div className="bg-[#0a0a0f] w-full min-h-screen text-white">
      <div className="flex items-center justify-between px-8 py-3 border-b border-white/[0.04]">
        <span className="text-lg font-extrabold tracking-tight text-white/90">Musicathon</span>
        <ProfileBar />
      </div>

      <div className="max-w-5xl mx-auto px-8 pt-14 pb-20">
        {/* Hero */}
        <div className="mb-16">
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-sky-300 mb-3">AI Singing Coach</p>
          <h1 className="text-5xl font-black tracking-tight mb-4 leading-[1.1]">
            Sing better.<br />
            <span className="bg-gradient-to-r from-sky-400 to-violet-400 bg-clip-text text-transparent">See the proof.</span>
          </h1>
          <p className="text-white/50 text-[15px] max-w-lg leading-relaxed">
            Real-time pitch tracking. Synced lyrics. Line-by-line scoring. Know exactly where you drifted and why.
          </p>
        </div>

        {/* Main actions */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-20">
          <button
            onClick={() => navigate("/search")}
            className="group relative overflow-hidden rounded-2xl border border-white/[0.06] bg-white/[0.025] p-8 text-left transition-all duration-200 hover:bg-white/[0.05] hover:border-sky-500/20 hover:scale-[1.01] active:scale-[0.99] cursor-pointer"
          >
            <div className="absolute top-0 right-0 w-48 h-48 opacity-0 group-hover:opacity-100 transition-opacity duration-500 bg-gradient-to-bl from-sky-500/10 to-transparent rounded-2xl pointer-events-none" />
            <div className="relative z-10">
              <div className="w-10 h-10 rounded-xl bg-sky-500/10 flex items-center justify-center mb-5 group-hover:bg-sky-500/15 transition-colors duration-200">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-sky-400">
                  <circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" />
                </svg>
              </div>
              <h3 className="text-lg font-bold text-white mb-1">Search Songs</h3>
              <p className="text-sm text-white/50 group-hover:text-white/60 transition-colors">Find any song with synced lyrics from Musixmatch</p>
            </div>
          </button>

          <button
            onClick={() => navigate("/my-songs")}
            className="group relative overflow-hidden rounded-2xl border border-white/[0.06] bg-white/[0.025] p-8 text-left transition-all duration-200 hover:bg-white/[0.05] hover:border-violet-500/20 hover:scale-[1.01] active:scale-[0.99] cursor-pointer"
          >
            <div className="absolute top-0 right-0 w-48 h-48 opacity-0 group-hover:opacity-100 transition-opacity duration-500 bg-gradient-to-bl from-violet-500/10 to-transparent rounded-2xl pointer-events-none" />
            <div className="relative z-10">
              <div className="w-10 h-10 rounded-xl bg-violet-500/10 flex items-center justify-center mb-5 group-hover:bg-violet-500/15 transition-colors duration-200">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-violet-400">
                  <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
                </svg>
              </div>
              <h3 className="text-lg font-bold text-white mb-1">My Songs</h3>
              <p className="text-sm text-white/50 group-hover:text-white/60 transition-colors">Your library with saved audio — no re-upload needed</p>
            </div>
          </button>
        </div>

        {/* How it works */}
        <div className="mb-4">
          <div className="flex items-center gap-4 mb-8">
            <div className="h-px flex-1 bg-gradient-to-r from-transparent via-white/[0.06] to-transparent" />
            <h2 className="text-[11px] uppercase tracking-[0.3em] text-white/40 font-semibold">How it works</h2>
            <div className="h-px flex-1 bg-gradient-to-r from-transparent via-white/[0.06] to-transparent" />
          </div>
          <div className="">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-6 md:gap-4">
              {steps.map((step, i) => (
                <div
                  key={i}
                  className="relative rounded-xl border border-white/[0.06] bg-white/[0.025] p-5"
                >
                  <div className="flex items-center gap-3 mb-3">
                    <div
                      className="w-[26px] h-[26px] rounded-full flex items-center justify-center text-[10px] font-black"
                      style={{
                        backgroundColor: `${step.color}22`,
                        color: step.color,
                        boxShadow: `0 0 15px ${step.color}40`,
                      }}
                    >
                      {step.num}
                    </div>
                    <span
                      className="text-sm font-bold"
                      style={{ color: step.color }}
                    >
                      {step.label}
                    </span>
                  </div>
                  <p className="text-[12px] text-white/55 leading-relaxed">
                    {step.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="mt-20 pt-8 border-t border-white/[0.04]">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-6">
              {[
                { name: "Musixmatch", accent: "#38bdf8" },
                { name: "LALAL.AI", accent: "#4ade80" },
                { name: "ElevenLabs", accent: "#c084fc" },
              ].map((p) => (
                <div key={p.name} className="flex items-center gap-1.5">
                  <div className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: p.accent, boxShadow: `0 0 6px ${p.accent}60` }} />
                  <span className="text-[11px] font-medium text-white/40">{p.name}</span>
                </div>
              ))}
            </div>
            <div className="flex items-center gap-4">
              <span className="text-[10px] text-white/20 font-mono">v0.1</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Menu;