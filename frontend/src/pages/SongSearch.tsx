import Navbar from "../components/Navbar";
import { useState, useEffect, useMemo } from "react";
import {
  searchSongs,
  getChartTracks,
  getGenres,
  type MxmTrack,
  type SearchSongsParams,
} from "../services/api";
import useSpotifyCover from "../hooks/useSpotifyCover";
import Vinyl from "../components/Vinyl";
import { useNavigate } from "react-router-dom";

// Blue / cyan / teal / amber album accents — never purple (project palette).
const ALBUM_COLORS: [string, string][] = [
  ["#38bdf8", "#0ea5e9"],
  ["#22d3ee", "#06b6d4"],
  ["#34d399", "#10b981"],
  ["#2dd4bf", "#14b8a6"],
  ["#60a5fa", "#3b82f6"],
  ["#facc15", "#eab308"],
  ["#4ade80", "#22c55e"],
  ["#7dd3fc", "#38bdf8"],
];

type SyncFilter = "all" | "word" | "line";
type TrendFilter = "top" | "hot" | "mxmweekly" | "mxmweekly_new";
type SortKey = "relevance" | "rating" | "title" | "artist";
type ViewMode = "grid" | "list";

const SYNC_OPTIONS: { key: SyncFilter; label: string }[] = [
  { key: "all", label: "Any" },
  { key: "word", label: "Word Sync" },
  { key: "line", label: "Line Sync" },
];

const TREND_OPTIONS: { key: TrendFilter; label: string }[] = [
  { key: "top", label: "Top" },
  { key: "hot", label: "Hot" },
  { key: "mxmweekly", label: "Weekly" },
  { key: "mxmweekly_new", label: "New" },
];

const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: "relevance", label: "Relevance" },
  { key: "rating", label: "Rating" },
  { key: "title", label: "Title" },
  { key: "artist", label: "Artist" },
];

// Musixmatch / iTunes genre ids — used directly if the genres endpoint
// is unavailable on the API plan, and as the curated subset to display.
const FALLBACK_GENRES: { id: number; name: string }[] = [
  { id: 14, name: "Pop" },
  { id: 18, name: "Hip-Hop/Rap" },
  { id: 21, name: "Rock" },
  { id: 17, name: "Dance" },
  { id: 7, name: "Electronic" },
  { id: 15, name: "R&B/Soul" },
  { id: 20, name: "Alternative" },
  { id: 6, name: "Country" },
  { id: 11, name: "Jazz" },
  { id: 5, name: "Classical" },
  { id: 24, name: "Reggae" },
  { id: 12, name: "Latino" },
  { id: 16, name: "Soundtrack" },
];


const formatLength = (sec?: number): string => {
  if (!sec || sec <= 0) return "";
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
};

const SongSearch = () => {
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [results, setResults] = useState<MxmTrack[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [syncFilter, setSyncFilter] = useState<SyncFilter>("all");
  const [genre, setGenre] = useState<{ id: number; name: string } | null>(null);
  const [trendFilter, setTrendFilter] = useState<TrendFilter>("top");
  const [explicitHide, setExplicitHide] = useState(true);
  const [sortBy, setSortBy] = useState<SortKey>("relevance");
  const [view, setView] = useState<ViewMode>("grid");

  const [genres, setGenres] = useState<{ id: number; name: string }[]>(FALLBACK_GENRES);

  const navigate = useNavigate();

  // Curate the live Musixmatch genre catalogue down to the popular ones.
  useEffect(() => {
    getGenres()
      .then((data) => {
        const list = (data.music_genre_list || []).map((g) => g.music_genre);
        const wanted = FALLBACK_GENRES.map((g) => g.name);
        const curated = wanted
          .map((name) => list.find((g) => g.music_genre_name === name))
          .filter(Boolean)
          .map((g) => ({ id: g!.music_genre_id, name: g!.music_genre_name }));
        if (curated.length) setGenres(curated);
      })
      .catch(() => {});
  }, []);

  // Debounce the keyword box for search-as-you-type.
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 350);
    return () => clearTimeout(t);
  }, [query]);

  // Browse the charts whenever there's no keyword. Genre is fine here — it's
  // applied as a client-side filter on the chart below — but a genre-only
  // track.search with an empty query returns nothing, so genre browsing never
  // routes through search.
  const browsing = !debounced.trim();

  // Single source of truth: chart when idle-browsing, track.search otherwise.
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      setLoading(true);
      setError("");
      try {
        let tracks: MxmTrack[];
        if (browsing) {
          const data = await getChartTracks({ chart_name: trendFilter, page_size: 48 });
          tracks = (data.track_list || []).map((t) => t.track);
          // Genre has no chart endpoint, so refine the chart client-side by the
          // genre tag each track already carries (same tag shown on the card).
          if (genre) {
            tracks = tracks.filter((t) =>
              t.primary_genres?.music_genre_list?.some(
                (g) => g.music_genre?.music_genre_id === genre.id
              )
            );
          }
        } else {
          const params: SearchSongsParams = { q: debounced.trim(), page_size: 48 };
          if (syncFilter === "line") params.f_has_subtitle = "1";
          if (genre) params.f_music_genre_id = String(genre.id);
          if (sortBy === "rating") params.s_track_rating = "desc";
          const data = await searchSongs(params);
          tracks = (data.track_list || []).map((t) => t.track);
        }
        if (!cancelled) setResults(tracks);
      } catch (err) {
        if (!cancelled) {
          setError((err as Error).message);
          setResults([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    run();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced, genre, syncFilter, trendFilter, sortBy]);

  // Client-side refinement + sorting on top of whatever the API returned.
  const displayed = useMemo(() => {
    let t = [...results];
    if (syncFilter === "word") t = t.filter((x) => x.has_richsync === 1);
    else if (syncFilter === "line") t = t.filter((x) => x.has_subtitles === 1);
    if (explicitHide) t = t.filter((x) => x.explicit !== 1);

    if (sortBy === "rating")
      t.sort((a, b) => (b.track_rating ?? 0) - (a.track_rating ?? 0));
    else if (sortBy === "title")
      t.sort((a, b) => a.track_name.localeCompare(b.track_name));
    else if (sortBy === "artist")
      t.sort((a, b) => a.artist_name.localeCompare(b.artist_name));
    return t;
  }, [results, syncFilter, explicitHide, sortBy]);

  const handleSelectTrack = (track: MxmTrack) => {
    navigate(`/lobby/${track.track_id}`, {
      state: {
        trackName: track.track_name,
        artistName: track.artist_name,
        albumName: track.album_name,
        albumCover: "",
        hasSubtitles: track.has_subtitles === 1,
        hasRichsync: track.has_richsync === 1,
      },
    });
  };

  const colorForTrack = (id: number) => ALBUM_COLORS[id % ALBUM_COLORS.length];

  const WORD_BADGE = { label: "WORD SYNC", cls: "bg-emerald-500/20 border-emerald-400/30 text-emerald-200" };
  const LINE_BADGE = { label: "LINE SYNC", cls: "bg-sky-500/20 border-sky-400/30 text-sky-200" };
  const LYRICS_BADGE = { label: "LYRICS", cls: "bg-white/10 border-white/15 text-white/60" };

  const syncBadge = (track: MxmTrack) => {
    // When a specific sync filter is active, the badge reflects what was filtered
    // (a word-synced track also has line sync, so it'd otherwise show WORD SYNC
    // under a LINE SYNC filter and contradict the user's selection).
    if (syncFilter === "word" && track.has_richsync === 1) return WORD_BADGE;
    if (syncFilter === "line" && track.has_subtitles === 1) return LINE_BADGE;
    // "Any": advertise the highest sync tier the track supports.
    if (track.has_richsync === 1) return WORD_BADGE;
    if (track.has_subtitles === 1) return LINE_BADGE;
    if (track.has_lyrics === 1) return LYRICS_BADGE;
    return null;
  };

  // ---- Cards ----------------------------------------------------------------

  const GridCard = ({ track }: { track: MxmTrack }) => {
    const [c1] = colorForTrack(track.track_id);
    const cover = useSpotifyCover(undefined, track.track_name, track.artist_name);
    const [broken, setBroken] = useState(false);
    const badge = syncBadge(track);
    const genreName = track.primary_genres?.music_genre_list?.[0]?.music_genre?.music_genre_name;
    const len = formatLength(track.track_length);

    return (
      <button
        onClick={() => handleSelectTrack(track)}
        className="group relative h-40 rounded-xl overflow-hidden border border-white/10 text-left transition-transform duration-200 hover:-translate-y-1 hover:border-white/20"
      >
        {cover && !broken ? (
          <img
            src={cover}
            alt=""
            onError={() => setBroken(true)}
            className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-110"
          />
        ) : (
          <Vinyl className="absolute inset-0" />
        )}

        {/* darkening gradient for legible text */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-black/10" />
        <div
          className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500"
          style={{ background: `linear-gradient(135deg, ${c1}22, transparent 60%)` }}
        />

        {/* top-left status badge */}
        {badge && (
          <span
            className={`absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md border text-[9px] font-bold tracking-wide ${badge.cls}`}
          >
            {badge.label}
          </span>
        )}

        {/* play affordance */}
        <span className="absolute top-2.5 right-2.5 w-7 h-7 rounded-full bg-black/40 border border-white/15 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" className="text-white translate-x-[1px]">
            <path d="M8 5v14l11-7z" />
          </svg>
        </span>

        <div className="absolute bottom-0 left-0 right-0 p-3">
          <h3 className="text-[15px] font-extrabold text-white leading-tight truncate drop-shadow">
            {track.track_name}
          </h3>
          <p className="text-xs text-white/70 truncate">{track.artist_name}</p>
          <div className="mt-1.5 flex items-center gap-2 text-[10px] text-white/45">
            {genreName && (
              <span className="px-1.5 py-0.5 rounded bg-white/10 text-white/55">{genreName}</span>
            )}
            {len && (
              <span className="tabular-nums flex items-center gap-1">
                <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 7v5l3 2" />
                </svg>
                {len}
              </span>
            )}
            {track.track_rating != null && track.track_rating > 0 && (
              <span className="tabular-nums flex items-center gap-1 ml-auto text-amber-300/70">
                <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 2l2.9 6.3 6.8.7-5.1 4.6 1.4 6.7L12 17.8 6 20.6l1.4-6.7-5.1-4.6 6.8-.7z" />
                </svg>
                {track.track_rating}
              </span>
            )}
          </div>
        </div>
      </button>
    );
  };

  const ListCard = ({ track }: { track: MxmTrack }) => {
    const cover = useSpotifyCover(undefined, track.track_name, track.artist_name);
    const [broken, setBroken] = useState(false);
    const badge = syncBadge(track);
    const genreName = track.primary_genres?.music_genre_list?.[0]?.music_genre?.music_genre_name;
    const len = formatLength(track.track_length);

    return (
      <button
        onClick={() => handleSelectTrack(track)}
        className="group w-full flex items-center gap-4 rounded-xl border border-white/10 bg-white/[0.015] hover:bg-white/[0.04] hover:border-white/20 p-2.5 pr-4 text-left transition-all duration-200"
      >
        <div className="w-14 h-14 rounded-lg overflow-hidden shrink-0 relative">
          {cover && !broken ? (
            <img
              src={cover}
              alt=""
              onError={() => setBroken(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <Vinyl className="w-full h-full" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-bold text-white truncate">{track.track_name}</h3>
          <p className="text-sm text-white/45 truncate">{track.artist_name}</p>
          {track.album_name && (
            <p className="text-[10px] text-white/25 truncate">{track.album_name}</p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {genreName && (
            <span className="hidden sm:inline px-2 py-0.5 rounded-full bg-white/[0.04] border border-white/[0.06] text-[9px] text-white/35">
              {genreName}
            </span>
          )}
          {len && <span className="text-[11px] tabular-nums text-white/35">{len}</span>}
          {badge && (
            <span className={`px-2 py-0.5 rounded-full border text-[9px] font-bold tracking-wide ${badge.cls}`}>
              {badge.label}
            </span>
          )}
        </div>
      </button>
    );
  };

  const skeletons = Array.from({ length: view === "grid" ? 9 : 6 }, (_, i) =>
    view === "grid" ? (
      <div key={i} className="h-40 rounded-xl bg-white/[0.025] animate-pulse" />
    ) : (
      <div key={i} className="h-[74px] rounded-xl bg-white/[0.02] animate-pulse" />
    )
  );

  // ---- Reusable filter row -------------------------------------------------

  const FilterRow = ({ label, children }: { label: string; children: React.ReactNode }) => (
    <div className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3 py-1.5">
      <div className="w-24 shrink-0 text-[11px] uppercase tracking-wider text-white/30 pt-0.5">
        {label}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">{children}</div>
    </div>
  );

  const Opt = ({
    active,
    onClick,
    children,
  }: {
    active: boolean;
    onClick: () => void;
    children: React.ReactNode;
  }) => (
    <button
      onClick={onClick}
      className={`text-[13px] transition-colors ${
        active
          ? "font-bold text-sky-300"
          : "font-medium text-white/45 hover:text-white/80"
      }`}
    >
      {children}
    </button>
  );

  // Everything currently narrowing the results — so the user can always see (and
  // clear) what's applied, including filters that live in collapsed rows.
  const activeChips: { key: string; label: string; clear: () => void }[] = [];
  if (syncFilter !== "all")
    activeChips.push({
      key: "sync",
      label: SYNC_OPTIONS.find((s) => s.key === syncFilter)!.label,
      clear: () => setSyncFilter("all"),
    });
  if (genre)
    activeChips.push({ key: "genre", label: genre.name, clear: () => setGenre(null) });
  if (!explicitHide)
    activeChips.push({ key: "explicit", label: "Explicit shown", clear: () => setExplicitHide(true) });

  const clearAll = () => {
    setSyncFilter("all");
    setGenre(null);
    setExplicitHide(true);
  };

  return (
    <div className="relative bg-[#06080e] w-full min-h-screen text-white overflow-hidden">
      {/* Calm, elegant dark-blue wash — a quiet gradient instead of drifting glow
          orbs, with just a whisper of sky at the very top. Matches the library page. */}
      <div className="pointer-events-none absolute inset-0 z-0">
        <div className="absolute inset-0 bg-gradient-to-b from-[#0c1626] via-[#080d18] to-[#06080e]" />
        <div className="absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(80%_100%_at_50%_0%,rgba(56,189,248,0.06),transparent_70%)]" />
      </div>

      <div className="relative z-10">
        <Navbar />

        {/* ---- Hero / search panel ---- */}
        <div className="relative border-b border-white/[0.04]">
          <div className="relative max-w-6xl mx-auto px-8 pt-8 pb-6">
          <div className="mb-5">
            <p className="text-[10px] tracking-wide text-white/30 mb-2">Powered by <span className="font-semibold" style={{ color: "#ff6050" }}>Musixmatch</span></p>
            <h1 className="text-3xl font-black tracking-tight leading-[1.2] pb-1 text-white drop-shadow-[0_2px_14px_rgba(125,211,252,0.15)]">Search</h1>
          </div>

          {/* big keyword box */}
          <div className="relative mb-5">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="type in keywords..."
              className="w-full bg-black/30 border-b-2 border-white/10 focus:border-sky-400/60 rounded-t-lg px-4 py-4 pr-12 text-lg text-white placeholder:text-white/20 focus:outline-none focus:bg-black/40 transition-all"
            />
            <svg
              width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
              className="absolute right-4 top-1/2 -translate-y-1/2 text-white/30"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="M21 21l-4.35-4.35" />
            </svg>
          </div>

          {/* filter rows */}
          <div className="panel-inset rounded-xl bg-black/25 border border-white/[0.05] px-5 py-3 divide-y divide-white/[0.04]">
            <FilterRow label="Sync">
              {SYNC_OPTIONS.map((s) => (
                <Opt key={s.key} active={syncFilter === s.key} onClick={() => setSyncFilter(s.key)}>
                  {s.label}
                </Opt>
              ))}
            </FilterRow>

            <FilterRow label="Genre">
              <Opt active={!genre} onClick={() => setGenre(null)}>
                Any
              </Opt>
              {genres.map((g) => (
                <Opt
                  key={g.id}
                  active={genre?.id === g.id}
                  onClick={() => setGenre(genre?.id === g.id ? null : g)}
                >
                  {g.name}
                </Opt>
              ))}
            </FilterRow>

            <FilterRow label="Trending">
              {TREND_OPTIONS.map((t) => (
                <Opt
                  key={t.key}
                  active={trendFilter === t.key}
                  onClick={() => setTrendFilter(t.key)}
                >
                  {t.label}
                </Opt>
              ))}
              {!browsing && (
                <span className="text-[10px] text-white/20">(charts pause while searching — clear the keyword)</span>
              )}
            </FilterRow>

            <FilterRow label="Explicit">
              <Opt active={explicitHide} onClick={() => setExplicitHide(true)}>
                Hide
              </Opt>
              <Opt active={!explicitHide} onClick={() => setExplicitHide(false)}>
                Show
              </Opt>
            </FilterRow>
          </div>
        </div>
      </div>

      {/* ---- Sort bar ---- */}
      <div className="max-w-6xl mx-auto px-8 pt-5">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-4">
            <span className="text-[11px] uppercase tracking-wider text-white/30">Sort by</span>
            {SORT_OPTIONS.map((s) => (
              <button
                key={s.key}
                onClick={() => setSortBy(s.key)}
                className={`flex items-center gap-1 text-[13px] transition-colors ${
                  sortBy === s.key ? "font-bold text-sky-300" : "font-medium text-white/45 hover:text-white/80"
                }`}
              >
                {s.label}
                {sortBy === s.key && (
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                    <path d="M6 9l6 6 6-6" />
                  </svg>
                )}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <span className="text-[11px] tabular-nums text-white/25">
              {loading ? "loading…" : `${displayed.length} song${displayed.length === 1 ? "" : "s"}`}
            </span>
            <div className="flex rounded-lg overflow-hidden border border-white/[0.08]">
              {(["grid", "list"] as ViewMode[]).map((v) => (
                <button
                  key={v}
                  onClick={() => setView(v)}
                  className={`px-2.5 py-1.5 transition-colors ${
                    view === v ? "bg-white/10 text-sky-300" : "text-white/30 hover:text-white/60"
                  }`}
                  aria-label={`${v} view`}
                >
                  {v === "grid" ? (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                      <rect x="3" y="3" width="7" height="7" rx="1.5" />
                      <rect x="14" y="3" width="7" height="7" rx="1.5" />
                      <rect x="3" y="14" width="7" height="7" rx="1.5" />
                      <rect x="14" y="14" width="7" height="7" rx="1.5" />
                    </svg>
                  ) : (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                      <rect x="3" y="4" width="18" height="4" rx="1.5" />
                      <rect x="3" y="10" width="18" height="4" rx="1.5" />
                      <rect x="3" y="16" width="18" height="4" rx="1.5" />
                    </svg>
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ---- Results ---- */}
      <div className="max-w-6xl mx-auto px-8 pt-4 pb-24">
        {/* Active filters — always-visible summary of what's narrowing the list */}
        {activeChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 mb-5">
            <span className="text-[11px] uppercase tracking-wider text-white/30 mr-1">Filters</span>
            {activeChips.map((chip) => (
              <button
                key={chip.key}
                onClick={chip.clear}
                className="group flex items-center gap-1.5 rounded-full border border-sky-400/30 bg-sky-500/15 pl-2.5 pr-2 py-1 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25 transition-colors"
              >
                {chip.label}
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="text-sky-300/70 group-hover:text-sky-100">
                  <path d="M18 6L6 18M6 6l12 12" />
                </svg>
              </button>
            ))}
            {activeChips.length > 1 && (
              <button onClick={clearAll} className="text-[11px] font-medium text-white/40 hover:text-white/80 transition-colors ml-1">
                Clear all
              </button>
            )}
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-200 mb-6">
            {error}
          </div>
        )}

        {loading && (
          <div className={view === "grid" ? "grid sm:grid-cols-2 xl:grid-cols-3 gap-3" : "space-y-2"}>
            {skeletons}
          </div>
        )}

        {!loading && displayed.length > 0 && (
          <div className={view === "grid" ? "grid sm:grid-cols-2 xl:grid-cols-3 gap-3" : "space-y-2"}>
            {displayed.map((t) =>
              view === "grid" ? (
                <GridCard key={t.track_id} track={t} />
              ) : (
                <ListCard key={t.track_id} track={t} />
              )
            )}
          </div>
        )}

        {!loading && displayed.length === 0 && !error && (
          <div className="flex flex-col items-center justify-center py-24 text-center">
            <div className="w-16 h-16 rounded-2xl bg-white/[0.03] flex items-center justify-center mb-5">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-white/20">
                <circle cx="11" cy="11" r="8" />
                <path d="M21 21l-4.35-4.35" />
              </svg>
            </div>
            <p className="text-lg font-bold text-white/50 mb-1">No songs found</p>
            <p className="text-sm text-white/25 max-w-xs">
              Try a different keyword, or loosen the genre and sync filters.
            </p>
          </div>
        )}
      </div>
      </div>
    </div>
  );
};

export default SongSearch;
