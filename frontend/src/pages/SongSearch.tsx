import ProfileBar from "../components/ProfileBar";
import { useState } from "react";
import { searchSongs } from "../services/api";
import { useNavigate } from "react-router-dom";

interface TrackResult {
  track_id: number;
  track_name: string;
  artist_name: string;
  album_name: string;
  has_lyrics: number;
  has_subtitles: number;
  has_richsync: number;
}

const SongSearch = () => {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TrackResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setLoading(true);
    setError("");
    try {
      const data = await searchSongs({ q: query.trim() });
      const tracks = (data.track_list || []).map((t: { track: TrackResult }) => t.track);
      setResults(tracks);
    } catch (err) {
      setError((err as Error).message);
      setResults([]);
    } finally {
      setLoading(false);
    }
  };

  const handleSelectTrack = (track: TrackResult & { album_cover?: string }) => {
    navigate(`/lobby/${track.track_id}`, {
      state: {
        trackName: track.track_name,
        artistName: track.artist_name,
        albumName: track.album_name,
        albumCover: track.album_cover || "",
        hasSubtitles: track.has_subtitles === 1,
        hasRichsync: track.has_richsync === 1,
      },
    });
  };

  return (
    <div className="bg-black w-full min-h-screen text-white">
      <div className="flex items-center justify-between px-8 py-3 border-b border-white/5">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate("/menu")}
            className="flex items-center gap-1.5 text-sm text-white/40 hover:text-white/80 transition-colors"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M19 12H5m7-7l-7 7 7 7" />
            </svg>
            Back
          </button>
          <span className="text-lg font-extrabold tracking-tight text-white/90">Musicathon</span>
        </div>
        <ProfileBar />
      </div>

      <div className="px-8 pt-8 pb-20 max-w-4xl mx-auto">
        <h1 className="text-3xl font-extrabold tracking-tight mb-2">Search Songs</h1>
        <p className="text-sm text-white/40 mb-6">Find any song with synced lyrics from Musixmatch</p>

        <form onSubmit={handleSearch} className="flex gap-3 mb-8">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search for a song or artist..."
            className="flex-1 px-4 py-3 rounded-xl bg-white/[0.04] border border-white/[0.08] text-white text-sm placeholder:text-white/20 focus:outline-none focus:border-sky-500/40 focus:bg-white/[0.06] transition-all duration-200"
          />
          <button
            type="submit"
            disabled={loading}
            className="px-6 py-3 rounded-xl bg-sky-900 hover:bg-sky-800 disabled:opacity-50 text-sm font-semibold transition-all duration-200"
          >
            {loading ? "Searching..." : "Search"}
          </button>
        </form>

        {error && (
          <div className="rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-200 mb-6">
            {error}
          </div>
        )}

        <div className="grid gap-3">
          {results.map((track) => (
            <div
              key={track.track_id}
              onClick={() => handleSelectTrack(track)}
              className="group relative overflow-hidden rounded-2xl border border-white/5 bg-white/[0.025] hover:bg-white/[0.055] hover:border-white/10 p-4 cursor-pointer transition-all duration-300"
            >
              <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 bg-gradient-to-r from-sky-500/10 via-transparent to-sky-900/10" />

              <div className="relative z-10 flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-sky-500/10 flex items-center justify-center shrink-0">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-sky-400">
                    <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
                  </svg>
                </div>

                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-bold text-white truncate">{track.track_name}</h3>
                  <p className="text-sm text-white/45 truncate">{track.artist_name}</p>
                  {track.album_name && (
                    <p className="text-xs text-white/25 mt-0.5">{track.album_name}</p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {track.has_richsync === 1 && (
                    <span className="px-2 py-0.5 rounded-full bg-green-500/10 border border-green-500/20 text-[10px] text-green-300">Word Synced</span>
                  )}
                  {track.has_subtitles === 1 && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-[10px] text-emerald-300">Line Synced</span>
                  )}
                  {track.has_lyrics === 1 && !track.has_richsync && !track.has_subtitles && (
                    <span className="px-2 py-0.5 rounded-full bg-sky-500/10 border border-sky-500/20 text-[10px] text-sky-300">Lyrics</span>
                  )}
                </div>
              </div>
            </div>
          ))}

          {results.length === 0 && !loading && query && (
            <p className="text-sm text-white/30 text-center py-8">No results yet. Search for a song above.</p>
          )}
        </div>
      </div>
    </div>
  );
};

export default SongSearch;
