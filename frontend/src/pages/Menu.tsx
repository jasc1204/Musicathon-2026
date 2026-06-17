import { useNavigate } from "react-router-dom";
import ProfileBar from "../components/ProfileBar";

const Menu = () => {
  const navigate = useNavigate();

  return (
    <div className="bg-black w-full min-h-screen text-white">
      <div className="flex items-center justify-between px-8 py-3 border-b border-white/5">
        <span className="text-lg font-extrabold tracking-tight text-white/90">Musicathon</span>
        <ProfileBar />
      </div>

      <div
        className="relative flex items-end h-80 px-8 pb-8"
        style={{
          background: "linear-gradient(135deg, #02122b 0%, #0a1a3a 40%, #0f2847 70%, #0a1a3a 100%)",
        }}
      >
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />

        <div className="relative z-10 flex items-end gap-6">
          <div className="w-52 h-52 rounded-xl bg-gradient-to-br from-sky-500/20 to-purple-500/20 flex items-center justify-center shadow-2xl shadow-sky-500/20 ring-1 ring-white/10">
            <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-sky-300/60">
              <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
            </svg>
          </div>

          <div className="flex flex-col gap-3 pb-1">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium uppercase tracking-[0.25em] text-sky-300">
                AI Singing Coach
              </p>
              <div className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-4 py-2 text-xs text-white/40">
                <span className="h-2 w-2 rounded-full bg-sky-400 shadow-[0_0_12px_rgba(56,189,248,0.8)]" />
                Powered by Musixmatch + LALAL.AI + ElevenLabs
              </div>
            </div>

            <h1 className="text-5xl font-extrabold tracking-tight">Musicathon</h1>

            <div className="flex items-center gap-2 text-sm text-white/70">
              <span>Real-time pitch tracking</span>
              <span className="text-white/30">•</span>
              <span>Synced lyrics</span>
              <span className="text-white/30">•</span>
              <span>AI coaching</span>
              <span className="text-white/30">•</span>
              <span>Multilingual</span>
            </div>
          </div>
        </div>
      </div>

      <div className="px-8 pt-8 pb-20 space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <button
            onClick={() => navigate("/search")}
            className="group relative overflow-hidden rounded-2xl border border-white/5 bg-white/[0.025] hover:bg-white/[0.055] hover:border-white/10 p-6 text-left transition-all duration-300 cursor-pointer"
          >
            <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 bg-gradient-to-r from-sky-500/10 via-transparent to-sky-900/10" />
            <div className="relative z-10">
              <div className="w-12 h-12 rounded-xl bg-sky-500/10 flex items-center justify-center mb-4">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-sky-400">
                  <circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" />
                </svg>
              </div>
              <h3 className="text-lg font-bold text-white mb-1">Search Songs</h3>
              <p className="text-sm text-white/40">Find any song with synced lyrics from Musixmatch</p>
            </div>
          </button>

          <button
            onClick={() => navigate("/my-songs")}
            className="group relative overflow-hidden rounded-2xl border border-white/5 bg-white/[0.025] hover:bg-white/[0.055] hover:border-white/10 p-6 text-left transition-all duration-300 cursor-pointer"
          >
            <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 bg-gradient-to-r from-orange-500/10 via-transparent to-orange-900/10" />
            <div className="relative z-10">
              <div className="w-12 h-12 rounded-xl bg-orange-500/10 flex items-center justify-center mb-4">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-orange-400">
                  <path d="M4 6h16M4 10h16M4 14h10M4 18h7" />
                </svg>
              </div>
              <h3 className="text-lg font-bold text-white mb-1">My Songs</h3>
              <p className="text-sm text-white/40">Your saved songs with audio — no re-upload needed</p>
            </div>
          </button>

          <button
            onClick={() => navigate("/sing/0")}
            className="group relative overflow-hidden rounded-2xl border border-white/5 bg-white/[0.025] hover:bg-white/[0.055] hover:border-white/10 p-6 text-left transition-all duration-300 cursor-pointer"
          >
            <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 bg-gradient-to-r from-sky-500/10 via-transparent to-sky-900/10" />
            <div className="relative z-10">
              <div className="w-12 h-12 rounded-xl bg-green-500/10 flex items-center justify-center mb-4">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-green-400">
                  <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" /><path d="M19 10v2a7 7 0 0 1-14 0v-2" /><line x1="12" y1="19" x2="12" y2="23" />
                </svg>
              </div>
              <h3 className="text-lg font-bold text-white mb-1">Practice Singing</h3>
              <p className="text-sm text-white/40">Sing with real-time pitch detection and feedback</p>
            </div>
          </button>

          <button
            onClick={() => navigate("/search")}
            className="group relative overflow-hidden rounded-2xl border border-white/5 bg-white/[0.025] hover:bg-white/[0.055] hover:border-white/10 p-6 text-left transition-all duration-300 cursor-pointer"
          >
            <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 bg-gradient-to-r from-sky-500/10 via-transparent to-sky-900/10" />
            <div className="relative z-10">
              <div className="w-12 h-12 rounded-xl bg-purple-500/10 flex items-center justify-center mb-4">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-purple-400">
                  <path d="M5 8l6 6 6-6" /><path d="M3 12l9 9 9-9" />
                </svg>
              </div>
              <h3 className="text-lg font-bold text-white mb-1">Translate & Sing</h3>
              <p className="text-sm text-white/40">Sing songs in other languages with synced translations</p>
            </div>
          </button>
        </div>

        <div className="rounded-2xl border border-white/5 bg-gradient-to-br from-white/[0.045] to-white/[0.015] px-5 py-5">
          <p className="text-sm font-semibold text-white/70">
            How it works
          </p>
          <div className="mt-3 grid grid-cols-1 md:grid-cols-4 gap-4 text-xs text-white/35">
            <div>
              <p className="text-sky-300 font-semibold mb-1">1. Search</p>
              <p>Find a song using Musixmatch. Get synced lyrics and track info.</p>
            </div>
            <div>
              <p className="text-green-300 font-semibold mb-1">2. Sing</p>
              <p>Sing along with real-time pitch tracking. The mic detects your notes live.</p>
            </div>
            <div>
              <p className="text-yellow-300 font-semibold mb-1">3. Analyze</p>
              <p>LALAL.AI isolates your voice. AI scores your pitch, timing, and rhythm.</p>
            </div>
            <div>
              <p className="text-purple-300 font-semibold mb-1">4. Coach</p>
              <p>ElevenLabs gives you spoken feedback, tips, and exercises to improve.</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Menu;
