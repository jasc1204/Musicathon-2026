import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import Navbar from "../components/Navbar";
import { getSongsStats, deleteSong, type SongStats, type UserRange } from "../services/api";
import useSpotifyCover from "../hooks/useSpotifyCover";

const getScoreColor = (score: number) => {
  if (score >= 80) return "#4ade80";
  if (score >= 60) return "#facc15";
  if (score >= 40) return "#fb923c";
  return "#f87171";
};

const getGrade = (score: number) => {
  if (score >= 95) return "S";
  if (score >= 85) return "A";
  if (score >= 70) return "B";
  if (score >= 50) return "C";
  return "D";
};

// How far a song's melody sits OUTSIDE the singer's measured range, in semitones
// (miss === 0 means entirely inside). highMiss/lowMiss say which edge overshoots.
// Returns null when we don't have both ranges — song_low/high come from take data,
// so only songs sung at least once can be matched.
const RANGE_TOLERANCE = 2;
const rangeFit = (s: SongStats, ur: UserRange | null) => {
  if (ur == null || s.song_low == null || s.song_high == null) return null;
  const highMiss = Math.max(0, s.song_high - ur.high);
  const lowMiss = Math.max(0, ur.low - s.song_low);
  return { highMiss, lowMiss, miss: highMiss + lowMiss };
};
const inRange = (s: SongStats, ur: UserRange | null) => {
  const f = rangeFit(s, ur);
  return f != null && f.miss <= RANGE_TOLERANCE;
};

const msOf = (iso: string | null) =>
  iso ? new Date(iso.replace(" ", "T") + "Z").getTime() : -Infinity;

function timeAgo(iso: string | null): string | null {
  const ms = msOf(iso);
  if (!Number.isFinite(ms)) return null;
  const sec = Math.floor((Date.now() - ms) / 1000);
  if (sec < 60) return "just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}d ago`;
  const wk = Math.floor(day / 7);
  if (wk < 5) return `${wk}w ago`;
  const mo = Math.floor(day / 30);
  if (mo < 12) return `${mo}mo ago`;
  return `${Math.floor(day / 365)}y ago`;
}

type SortKey = "recent" | "played" | "best" | "takes" | "az" | "fit";
type FilterKey = "all" | "range" | "mastered" | "practice" | "new";

const BASE_SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: "recent", label: "Recently added" },
  { key: "played", label: "Recently sung" },
  { key: "best", label: "Best score" },
  { key: "takes", label: "Most practiced" },
  { key: "az", label: "A – Z" },
];

const StatChip = ({
  label,
  value,
  accent,
}: {
  label: string;
  value: React.ReactNode;
  accent?: boolean;
}) => (
  <div
    className={`rounded-xl border px-3.5 py-2 min-w-[80px] ${
      accent ? "bg-sky-500/[0.08] border-sky-400/20" : "bg-white/[0.025] border-white/[0.06]"
    }`}
  >
    <div className={`text-lg font-black tabular-nums leading-none ${accent ? "text-sky-200" : "text-white"}`}>
      {value}
    </div>
    <div className="text-[10px] uppercase tracking-wider text-white/35 mt-1">{label}</div>
  </div>
);

const SongCard = ({
  song,
  userRange,
  index,
  onOpen,
  onDelete,
}: {
  song: SongStats;
  userRange: UserRange | null;
  index: number;
  onOpen: () => void;
  onDelete: (e: React.MouseEvent) => void;
}) => {
  const cover = useSpotifyCover(song.album_cover, song.track_name, song.artist_name);
  const fit = rangeFit(song, userRange);
  const fits = fit != null && fit.miss <= RANGE_TOLERANCE;
  const ago = timeAgo(song.last_take_at);
  const best = song.best_score;

  return (
    // Wrapper owns the entrance reveal so its held transform never fights the
    // card's hover lift; cap the stagger so a big library doesn't trickle in.
    <div className="lib-card-in" style={{ animationDelay: `${Math.min(index, 12) * 45}ms` }}>
    <div
      onClick={onOpen}
      className="group relative rounded-2xl border border-white/5 bg-white/[0.025] hover:bg-white/[0.06] hover:border-sky-400/20 p-4 cursor-pointer transition-[transform,background-color,border-color,box-shadow] duration-300 hover:-translate-y-1 hover:shadow-[0_18px_44px_-20px_rgba(56,189,248,0.5)]"
    >
      <div className="flex items-start gap-4">
        <div className="w-16 h-16 rounded-lg bg-gradient-to-br from-sky-500/20 to-blue-500/20 flex items-center justify-center shrink-0 overflow-hidden">
          {cover ? (
            <img src={cover} alt="" className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110" />
          ) : (
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-sky-300/60">
              <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
            </svg>
          )}
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="text-white font-semibold truncate">{song.track_name}</h3>
          <p className="text-white/40 text-sm truncate">{song.artist_name}</p>
          <div className="flex items-center gap-1.5 mt-2 flex-wrap">
            {song.has_richsync ? (
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-300 border border-sky-500/20">Word-by-word</span>
            ) : song.has_subtitles ? (
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300 border border-cyan-500/20">Line synced</span>
            ) : (
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/[0.04] text-white/40 border border-white/10">Plain lyrics</span>
            )}
            {fit != null && (
              fits ? (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-sky-400/15 text-sky-200 border border-sky-400/30 inline-flex items-center gap-1" title={`Song range ${song.song_low_note}–${song.song_high_note} fits your ${userRange?.low_note}–${userRange?.high_note}`}>
                  <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="M20 6L9 17l-5-5" /></svg>
                  In your range
                </span>
              ) : (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/[0.04] text-white/40 border border-white/10 inline-flex items-center gap-1" title={`Song reaches ${song.song_low_note}–${song.song_high_note}; your range is ${userRange?.low_note}–${userRange?.high_note}`}>
                  {fit.highMiss >= fit.lowMiss ? (
                    <>
                      <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
                      {fit.highMiss} too high
                    </>
                  ) : (
                    <>
                      <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M12 5v14M5 12l7 7 7-7" /></svg>
                      {fit.lowMiss} too low
                    </>
                  )}
                </span>
              )
            )}
          </div>

          {/* Stat row */}
          <div className="flex items-center gap-3 mt-3 pt-3 border-t border-white/[0.05] text-[11px]">
            {song.take_count > 0 && best != null ? (
              <>
                <span className="flex items-center gap-1.5">
                  <span
                    className="w-5 h-5 rounded-md flex items-center justify-center font-extrabold"
                    style={{ color: getScoreColor(best), background: `${getScoreColor(best)}1a` }}
                  >
                    {getGrade(best)}
                  </span>
                  <span className="font-bold tabular-nums" style={{ color: getScoreColor(best) }}>{best}</span>
                </span>
                <span className="text-white/30">{song.take_count} {song.take_count === 1 ? "take" : "takes"}</span>
                {ago && <span className="text-white/25 ml-auto">{ago}</span>}
              </>
            ) : (
              <span className="text-white/25">Not sung yet</span>
            )}
          </div>
        </div>
        <button
          onClick={onDelete}
          className="opacity-0 group-hover:opacity-100 text-white/30 hover:text-red-400 transition-all p-1"
          title="Remove song"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" />
          </svg>
        </button>
      </div>
    </div>
    </div>
  );
};

const MySongs = () => {
  const navigate = useNavigate();
  const [songs, setSongs] = useState<SongStats[]>([]);
  const [userRange, setUserRange] = useState<UserRange | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("recent");
  const [filter, setFilter] = useState<FilterKey>("all");

  useEffect(() => {
    const load = async () => {
      try {
        const data = await getSongsStats();
        setSongs(data.songs);
        setUserRange(data.user_range);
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

  const counts = useMemo(
    () => ({
      all: songs.length,
      range: userRange ? songs.filter((s) => inRange(s, userRange)).length : 0,
      mastered: songs.filter((s) => s.best_score != null && s.best_score >= 85).length,
      practice: songs.filter((s) => s.best_score != null && s.best_score < 60).length,
      new: songs.filter((s) => s.take_count === 0).length,
    }),
    [songs, userRange],
  );

  // Headline stats for the hero strip — performance numbers the filter row
  // below doesn't already show (it covers the counts), so nothing repeats.
  const summary = useMemo(() => {
    const sung = songs.filter((s) => s.best_score != null);
    const totalTakes = songs.reduce((n, s) => n + s.take_count, 0);
    const avgBest = sung.length
      ? Math.round(sung.reduce((n, s) => n + (s.best_score ?? 0), 0) / sung.length)
      : null;
    const best = sung.length ? Math.max(...sung.map((s) => s.best_score ?? 0)) : null;
    return { totalTakes, avgBest, best };
  }, [songs]);

  const filters = useMemo<{ key: FilterKey; label: string; count: number }[]>(() => {
    const base: { key: FilterKey; label: string; count: number }[] = [
      { key: "all", label: "All", count: counts.all },
    ];
    if (userRange && counts.range > 0) base.push({ key: "range", label: "In my range", count: counts.range });
    base.push({ key: "mastered", label: "Mastered", count: counts.mastered });
    base.push({ key: "practice", label: "Needs work", count: counts.practice });
    base.push({ key: "new", label: "Not sung yet", count: counts.new });
    return base;
  }, [counts, userRange]);

  const visible = useMemo(() => {
    let r = songs;
    const q = query.trim().toLowerCase();
    if (q) r = r.filter((s) => s.track_name.toLowerCase().includes(q) || s.artist_name.toLowerCase().includes(q));
    if (filter === "range") r = r.filter((s) => inRange(s, userRange));
    else if (filter === "mastered") r = r.filter((s) => s.best_score != null && s.best_score >= 85);
    else if (filter === "practice") r = r.filter((s) => s.best_score != null && s.best_score < 60);
    else if (filter === "new") r = r.filter((s) => s.take_count === 0);

    const sorted = [...r];
    switch (sort) {
      case "best":
        sorted.sort((a, b) => (b.best_score ?? -1) - (a.best_score ?? -1));
        break;
      case "takes":
        sorted.sort((a, b) => b.take_count - a.take_count);
        break;
      case "played":
        sorted.sort((a, b) => msOf(b.last_take_at) - msOf(a.last_take_at));
        break;
      case "az":
        sorted.sort((a, b) => a.track_name.localeCompare(b.track_name));
        break;
      case "fit":
        // Comfiest first: fewest semitones outside your range. No range data sorts last.
        sorted.sort(
          (a, b) =>
            (rangeFit(a, userRange)?.miss ?? Infinity) -
            (rangeFit(b, userRange)?.miss ?? Infinity),
        );
        break;
      case "recent":
      default:
        break; // backend already returns created_at DESC
    }
    return sorted;
  }, [songs, query, filter, sort, userRange]);

  // "Fits my range" only makes sense once we know the singer's range.
  const sortOptions = useMemo<{ key: SortKey; label: string }[]>(() => {
    if (!userRange) return BASE_SORT_OPTIONS;
    const opts = [...BASE_SORT_OPTIONS];
    opts.splice(2, 0, { key: "fit", label: "Fits my range" });
    return opts;
  }, [userRange]);

  return (
    <div className="relative bg-[#0a0a0f] w-full min-h-screen text-white overflow-hidden">
      {/* Ambient lighting behind the WHOLE page — orbs fade by their own radial
          falloff (no clipping band), so the glow never cuts off with a hard seam.
          Matches the search page. */}
      <div className="pointer-events-none absolute inset-0 z-0">
        <div className="absolute inset-x-0 top-0 h-[680px] bg-gradient-to-b from-sky-500/[0.08] via-cyan-500/[0.02] to-transparent" />
        <div className="absolute -top-24 -right-16 w-[600px] h-[600px] rounded-full bg-sky-500/10 blur-[140px] orb-drift-a" />
        <div className="absolute top-40 -left-20 w-[480px] h-[480px] rounded-full bg-blue-600/10 blur-[150px] orb-drift-b" />
      </div>

      <div className="relative z-10">
        <Navbar />

        <div className="px-8 py-6 max-w-6xl mx-auto">
          {loading && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="rounded-2xl border border-white/5 bg-white/[0.025] p-4">
                  <div className="flex items-start gap-4">
                    <div className="w-16 h-16 rounded-lg bg-white/[0.05] animate-pulse" />
                    <div className="flex-1 space-y-2.5">
                      <div className="h-4 w-2/3 rounded bg-white/[0.06] animate-pulse" />
                      <div className="h-3 w-1/3 rounded bg-white/[0.04] animate-pulse" />
                      <div className="h-5 w-24 rounded-full bg-white/[0.04] animate-pulse" />
                      <div className="h-px w-full bg-white/[0.05]" />
                      <div className="h-3 w-1/2 rounded bg-white/[0.04] animate-pulse" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          {error && <p className="text-red-400 text-center py-4">{error}</p>}

        {!loading && songs.length === 0 && !error && (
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

        {!loading && songs.length > 0 && (
          <>
            {/* Hero */}
            <div className="mb-7">
              <div className="flex items-center gap-4">
                <div className="min-w-0">
                  <h1 className="text-3xl font-black tracking-tight leading-none bg-gradient-to-r from-white via-sky-100 to-sky-300/80 bg-clip-text text-transparent">
                    Your Library
                  </h1>
                </div>
                {userRange && (
                  <span className="ml-auto self-center text-[11px] px-2.5 py-1 rounded-full bg-white/[0.04] border border-white/[0.07] text-white/45 inline-flex items-center gap-1.5">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-sky-300/70"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" /><path d="M19 10v2a7 7 0 0 1-14 0v-2" /><line x1="12" y1="19" x2="12" y2="23" /></svg>
                    Your range <span className="text-sky-200 font-semibold">{userRange.low_note}–{userRange.high_note}</span>
                  </span>
                )}
              </div>

              {/* live stat strip */}
              <div className="flex flex-wrap items-stretch gap-2.5 mt-5">
                <StatChip label="Takes" value={summary.totalTakes} accent />
                <StatChip label="Avg score" value={summary.avgBest ?? "—"} />
                <StatChip label="Best score" value={summary.best ?? "—"} />
                {/* live equalizer so the strip reads as "alive", not static */}
                <div className="ml-auto self-center hidden sm:flex items-end gap-[3px] h-7 pr-1 opacity-60">
                  {Array.from({ length: 7 }).map((_, i) => (
                    <span key={i} className="eq-bar" />
                  ))}
                </div>
              </div>
            </div>

            {/* Toolbar: search + sort */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 mb-4">
              <div className="relative flex-1 max-w-sm">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="absolute left-3 top-1/2 -translate-y-1/2 text-white/25"><circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" /></svg>
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search your songs..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-white/[0.04] border border-white/[0.07] text-sm text-white placeholder:text-white/25 focus:outline-none focus:border-sky-400/40 transition-colors"
                />
              </div>
              <div className="flex items-center gap-2 sm:ml-auto">
                <span className="text-[11px] text-white/30">Sort</span>
                <div className="relative">
                  <select
                    value={sort}
                    onChange={(e) => setSort(e.target.value as SortKey)}
                    className="appearance-none bg-white/[0.04] border border-white/[0.08] rounded-xl pl-3 pr-8 py-2 text-sm text-white/70 cursor-pointer hover:bg-white/[0.06] focus:outline-none focus:border-sky-400/40 transition-colors [&>option]:bg-[#12121a] [&>option]:text-white"
                  >
                    {sortOptions.map((o) => (
                      <option key={o.key} value={o.key}>{o.label}</option>
                    ))}
                  </select>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="absolute right-2.5 top-1/2 -translate-y-1/2 text-white/30 pointer-events-none"><path d="M6 9l6 6 6-6" /></svg>
                </div>
              </div>
            </div>

            {/* Filter pills */}
            <div className="flex items-center gap-2 mb-6 flex-wrap">
              {filters.map((f) => {
                const active = filter === f.key;
                return (
                  <button
                    key={f.key}
                    onClick={() => setFilter(f.key)}
                    className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
                      active
                        ? "bg-sky-500/15 text-sky-200 border-sky-400/30"
                        : "bg-white/[0.03] text-white/40 border-white/[0.06] hover:bg-white/[0.06] hover:text-white/60"
                    }`}
                  >
                    {f.label}
                    <span className={`ml-1.5 tabular-nums ${active ? "text-sky-300/70" : "text-white/25"}`}>{f.count}</span>
                  </button>
                );
              })}
            </div>

            {visible.length === 0 ? (
              <p className="text-white/30 text-center py-16 text-sm">No songs match your filters.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {visible.map((song, i) => (
                  <SongCard
                    key={song.id}
                    song={song}
                    userRange={userRange}
                    index={i}
                    onOpen={() => navigate(`/song/${song.musixmatch_track_id}`, {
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
                    onDelete={(e) => handleDelete(song.musixmatch_track_id, e)}
                  />
                ))}
              </div>
            )}
          </>
        )}
        </div>
      </div>
    </div>
  );
};

export default MySongs;
