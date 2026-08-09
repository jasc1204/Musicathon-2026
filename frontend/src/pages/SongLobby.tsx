import { type ChangeEvent, useState, useEffect } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import Navbar from "../components/Navbar";
import { getSong, type SavedSong } from "../services/api";
import useSpotifyCover from "../hooks/useSpotifyCover";
import Vinyl from "../components/Vinyl";

interface LocationState {
  trackName?: string;
  artistName?: string;
  albumName?: string;
  albumCover?: string;
  hasSubtitles?: boolean;
  hasRichsync?: boolean;
  savedSong?: SavedSong;
}

const SongLobby = () => {
  const { trackId } = useParams<{ trackId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state as LocationState) || {};

  // Recover the saved song on refresh / shared deep-link, when there's no
  // navigation state to read — so a library song doesn't degrade to the
  // "Unknown Song / upload an MP3" prompt for something we already have.
  const [savedSong, setSavedSong] = useState<SavedSong | undefined>(state.savedSong);
  useEffect(() => {
    const id = Number(trackId);
    if (!Number.isFinite(id) || id <= 0 || savedSong) return;
    let cancelled = false;
    getSong(id)
      .then((s) => { if (!cancelled && s) setSavedSong(s); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [trackId, savedSong]);

  const trackName = savedSong?.track_name || state.trackName || "Unknown Song";
  const artistName = savedSong?.artist_name || state.artistName || "Unknown Artist";
  const albumCover = useSpotifyCover(savedSong?.album_cover || state.albumCover, trackName, artistName);

  // If the song was already processed before, its audio lives in the library
  // and we can jump straight into singing. Otherwise we need an MP3 first.
  const hasAudio = !!(savedSong?.audio_url || savedSong?.lead_vocals_url);

  const goSing = (extra: Record<string, unknown> = {}) =>
    navigate(`/sing/${trackId}`, { state: { ...state, savedSong, ...extra } });

  const handleFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    goSing({ uploadFile: file });
  };

  return (
    <div className="bg-[#0a0a0f] w-full min-h-screen text-white relative overflow-hidden">
      {/* ambient glow */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[60vh]" style={{ background: "radial-gradient(50% 60% at 50% 0%, rgba(56,189,248,0.1), transparent 70%)" }} />

      <div className="relative z-10">
        <Navbar />
      </div>

      <main className="relative z-10 max-w-xl mx-auto px-8 py-16 flex flex-col items-center text-center">
        {/* Song card */}
        {albumCover ? (
          <img src={albumCover} alt="" className="w-32 h-32 rounded-2xl object-cover border border-white/10 shadow-2xl shadow-black/50 mb-6" />
        ) : (
          <Vinyl className="w-32 h-32 rounded-2xl border border-white/10 shadow-2xl shadow-black/50 mb-6" />
        )}

        <h1 className="text-3xl font-extrabold tracking-tight mb-1.5">{trackName}</h1>
        <p className="text-sm text-white/45">{artistName}</p>

        <div className="flex items-center gap-2 mt-4">
          {savedSong?.has_richsync ? (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-300 border border-sky-500/20">Word Synced</span>
          ) : savedSong?.has_subtitles ? (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300 border border-cyan-500/20">Line Synced</span>
          ) : null}
          {savedSong?.stem_source === "studio" ? (
            <span
              className="text-[10px] px-2 py-0.5 rounded-full bg-sky-400/10 text-sky-200 border border-sky-400/20"
              title={savedSong.stem_note || "Real pre-separated stem files ship with this song."}
            >
              Studio Stems
            </span>
          ) : savedSong ? (
            <span
              className="text-[10px] px-2 py-0.5 rounded-full bg-white/[0.05] text-white/45 border border-white/10"
              title="No stem files for this song — your browser can cancel the centre channel instead."
            >
              Centre Removal
            </span>
          ) : null}
        </div>

        {/* Licence + credit. CC BY *requires* the attribution to be shown, so
            this panel is a condition of using the song, not decoration. */}
        {savedSong?.license?.name && (
          <div className="mt-5 w-full rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3 text-left">
            <p className="text-[9px] uppercase tracking-[0.2em] text-white/25 font-bold mb-1">Licence</p>
            <p className="text-[11px] text-white/50 leading-relaxed">
              {savedSong.license.attribution || savedSong.license.name}
            </p>
            {savedSong.license.changes && (
              <p className="text-[10px] text-white/30 leading-relaxed mt-1.5">
                Changes made: {savedSong.license.changes}
              </p>
            )}
          </div>
        )}

        {/* Upload / Start — the lobby's one job */}
        <div className="w-full mt-12">
          {hasAudio ? (
            <button
              onClick={() => goSing()}
              className="group w-full py-5 rounded-2xl text-lg font-bold bg-sky-500/10 border border-sky-500/25 text-sky-100 hover:bg-sky-500/20 hover:border-sky-400/40 transition-all duration-200 hover:scale-[1.01] active:scale-[0.99] flex items-center justify-center gap-2.5"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" className="text-sky-300">
                <path d="M8 5v14l11-7z" />
              </svg>
              Start Singing
            </button>
          ) : (
            <label className="group block w-full cursor-pointer">
              <input type="file" accept="audio/*" onChange={handleFile} className="hidden" />
              <div className="flex flex-col items-center justify-center gap-3 py-12 px-6 rounded-2xl border-2 border-dashed border-sky-400/25 bg-sky-500/[0.04] hover:bg-sky-500/[0.08] hover:border-sky-400/45 transition-all duration-200">
                <div className="w-14 h-14 rounded-2xl bg-sky-500/15 flex items-center justify-center group-hover:scale-105 transition-transform" style={{ boxShadow: "0 0 24px rgba(56,189,248,0.18)" }}>
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-sky-300">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" />
                  </svg>
                </div>
                <p className="text-base font-bold text-sky-100">Upload MP3 to start</p>
                <p className="text-xs text-white/35 max-w-xs">We'll isolate your voice and sync the lyrics, then drop you straight into the song.</p>
              </div>
            </label>
          )}
        </div>

        <p className="text-[11px] text-white/20 mt-5">Use the official release so the synced lyrics line up correctly.</p>
      </main>
    </div>
  );
};

export default SongLobby;
