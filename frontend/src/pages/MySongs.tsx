import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import ProfileBar from "../components/ProfileBar";
import { listSongs, deleteSong, SavedSong } from "../services/api";

const MySongs = () => {
  const navigate = useNavigate();
  const [songs, setSongs] = useState<SavedSong[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const load = async () => {
      try {
        const data = await listSongs();
        setSongs(data);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const handleDelete = async (trackId: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm("Remove this song from your library?")) return;
    try {
      await deleteSong(trackId);
      setSongs((prev) => prev.filter((s) => s.musixmatch_track_id !== trackId));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="bg-black w-full min-h-screen text-white">
      <div className="flex items-center justify-between px-8 py-3 border-b border-white/5">
        <button onClick={() => navigate("/menu")} className="text-sky-400 hover:text-sky-300 text-sm">
          ← Back
        </button>
        <span className="text-lg font-extrabold tracking-tight text-white/90">My Songs</span>
        <ProfileBar />
      </div>

      <div className="px-8 py-6">
        {loading && <p className="text-white/50 text-center py-20">Loading your songs...</p>}
        {error && <p className="text-red-400 text-center py-4">{error}</p>}

        {!loading && songs.length === 0 && (
          <div className="text-center py-20">
            <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-white/5 flex items-center justify-center">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-white/30">
                <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
              </svg>
            </div>
            <p className="text-white/40 text-lg mb-2">No songs yet</p>
            <p className="text-white/25 text-sm mb-6">Search for a song and upload audio to add it here.</p>
            <button
              onClick={() => navigate("/search")}
              className="px-6 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-white font-semibold text-sm transition-colors"
            >
              Search Songs
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {songs.map((song) => (
            <div
              key={song.id}
              onClick={() => navigate(`/sing/${song.musixmatch_track_id}`, {
                state: {
                  trackName: song.track_name,
                  artistName: song.artist_name,
                  albumName: song.album_name,
                  albumCover: song.album_cover,
                  hasSubtitles: !!song.has_subtitles,
                  hasRichsync: !!song.has_richsync,
                  savedSong: song,
                },
              })}
              className="group relative rounded-2xl border border-white/5 bg-white/[0.025] hover:bg-white/[0.055] hover:border-white/10 p-4 cursor-pointer transition-all duration-300"
            >
              <div className="flex items-start gap-4">
                <div className="w-16 h-16 rounded-lg bg-gradient-to-br from-sky-500/20 to-purple-500/20 flex items-center justify-center shrink-0 overflow-hidden">
                  {song.album_cover ? (
                    <img src={song.album_cover} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-sky-300/60">
                      <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
                    </svg>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-white font-semibold truncate">{song.track_name}</h3>
                  <p className="text-white/50 text-sm truncate">{song.artist_name}</p>
                  <div className="flex items-center gap-2 mt-2">
                    {song.audio_url && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-green-500/10 text-green-400 border border-green-500/20">
                        Audio
                      </span>
                    )}
                    {song.lead_vocals_url && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-400 border border-purple-500/20">
                        Vocals
                      </span>
                    )}
                    {song.has_richsync ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-400 border border-sky-500/20">
                        Word Synced
                      </span>
                    ) : song.has_subtitles ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-yellow-500/10 text-yellow-400 border border-yellow-500/20">
                        Line Synced
                      </span>
                    ) : null}
                  </div>
                </div>
                <button
                  onClick={(e) => handleDelete(song.musixmatch_track_id, e)}
                  className="opacity-0 group-hover:opacity-100 text-white/30 hover:text-red-400 transition-all p-1"
                  title="Remove song"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" />
                  </svg>
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default MySongs;