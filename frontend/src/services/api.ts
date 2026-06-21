// In dev, VITE_API_BASE is unset → "" → relative paths hit the Vite proxy.
// In production (split deploy: static frontend + separate backend) set it to the
// backend's URL so the frontend can reach the API and the files it serves.
const API_ORIGIN = ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE ?? "").replace(/\/+$/, "");
const API_BASE = `${API_ORIGIN}/api`;

/** Prefix a backend-served path (/uploads/*, /static/*) with the API origin so
 *  it resolves to the backend, not the static-site origin. Absolute URLs and
 *  any other paths pass through unchanged. */
export const mediaUrl = (path: string | undefined): string => {
  if (!path) return "";
  if (/^https?:\/\//i.test(path)) return path;
  if (path.startsWith("/uploads") || path.startsWith("/static")) return `${API_ORIGIN}${path}`;
  return path;
};

async function fetchApi<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${endpoint}`, {
    headers: { "Content-Type": "application/json", ...options?.headers },
    ...options,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail || err.error || `API error ${res.status}`);
  }
  return res.json();
}

export interface SearchSongsParams {
  q: string;
  page?: number;
  page_size?: number;
  f_has_richsync?: string;
  f_has_subtitle?: string;
  f_has_lyrics?: string;
  s_track_rating?: string;
  f_lyrics_language?: string;
  f_music_genre_id?: string;
  q_artist?: string;
  q_lyrics?: string;
}

export interface MxmTrack {
  track_id: number;
  track_name: string;
  artist_name: string;
  album_name: string;
  album_cover?: string;
  album_coverart_100x100?: string;
  album_coverart_350x350?: string;
  album_coverart_500x500?: string;
  track_share_url?: string;
  commontrack_id: number;
  has_lyrics: number;
  has_subtitles: number;
  has_richsync: number;
  track_rating?: number;
  track_length?: number;
  explicit?: number;
  primary_genres?: {
    music_genre_list: Array<{
      music_genre: { music_genre_id: number; music_genre_name: string };
    }>;
  };
}

export const searchSongs = (params: SearchSongsParams) =>
  fetchApi<{ track_list: Array<{ track: MxmTrack }> }>(
    `/musixmatch/search?${new URLSearchParams(
      Object.fromEntries(
        Object.entries(params).filter(([, v]) => v !== undefined && v !== "")
      ) as Record<string, string>
    )}`
  );

export interface MusicGenre {
  music_genre_id: number;
  music_genre_name: string;
}

export const getGenres = () =>
  fetchApi<{ music_genre_list: Array<{ music_genre: MusicGenre }> }>(
    "/musixmatch/genres"
  );

export const getLyrics = (trackId: number) =>
  fetchApi<{
    lyrics: {
      lyrics_id: number;
      lyrics_body: string;
      language: string;
      lyrics_language?: string;
      explicit: number;
    };
  }>(`/musixmatch/lyrics?track_id=${trackId}`);

export const getSpotifyCover = (track: string, artist: string) =>
  fetchApi<{ cover: string | null; status?: "ok" | "not_found" | "error" }>(
    `/spotify/cover?track=${encodeURIComponent(track)}&artist=${encodeURIComponent(artist)}`
  );

export const getSyncedLyrics = (trackId: number) =>
  fetchApi<{
    subtitle: {
      subtitle_id: number;
      subtitle_body: string;
      language: string;
    };
  }>(`/musixmatch/subtitles?track_id=${trackId}`);

export const getTrackInfo = (trackId: number) =>
  fetchApi<{
    track: {
      track_id: number;
      track_name: string;
      artist_name: string;
      album_name: string;
      album_cover?: string;
      track_share_url: string;
      commontrack_id: number;
      has_lyrics: number;
      has_subtitles: number;
      first_release_date?: string;
      track_length?: number;
    };
  }>(`/musixmatch/track?track_id=${trackId}`);

export const getRichSync = (trackId: number) =>
  fetchApi<{
    richsync: {
      richsync_id: number;
      richsync_body: string;
      language: string;
    };
  }>(`/musixmatch/richsync?track_id=${trackId}`);

export interface ChartTrackParams {
  country?: string;
  chart_name?: "top" | "hot" | "mxmweekly" | "mxmweekly_new";
  page?: number;
  page_size?: number;
}

export const getChartTracks = (params: ChartTrackParams = {}) =>
  fetchApi<{
    track_list: Array<{
      track: {
        track_id: number;
        track_name: string;
        artist_name: string;
        album_name: string;
        track_rating: number;
        track_length: number;
        explicit: number;
        has_lyrics: number;
        has_subtitles: number;
        has_richsync: number;
        primary_genres: {
          music_genre_list: Array<{
            music_genre: {
              music_genre_id: number;
              music_genre_name: string;
            };
          }>;
        };
        track_spotify_id?: string;
        commontrack_id: number;
      };
    }>;
  }>(`/musixmatch/chart?${new URLSearchParams(params as unknown as Record<string, string>)}`);

export const uploadAudio = async (file: File) => {
  const formData = new FormData();
  formData.append("file", file);
  const res = await fetch(`${API_BASE}/upload-audio`, {
    method: "POST",
    body: formData,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail || err.error || `API error ${res.status}`);
  }
  return res.json() as Promise<{ filename: string; url: string }>;
};

export const lalalUpload = async (file: File) => {
  const arrayBuffer = await file.arrayBuffer();
  const safeName = btoa(unescape(encodeURIComponent(file.name)));
  const res = await fetch(`${API_BASE}/lalal/upload`, {
    method: "POST",
    body: arrayBuffer,
    headers: {
      "Content-Type": "application/octet-stream",
      "X-Filename": safeName,
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail || err.error || `API error ${res.status}`);
  }
  return res.json() as Promise<{ id: string; name: string; size: number; duration: number; expires: number }>;
};

export const lalalSeparate = async (sourceId: string, stem: string = "vocals", multivocal: string = "lead_back") =>
  fetchApi<{ task_id: string }>("/lalal/separate", {
    method: "POST",
    body: JSON.stringify({ source_id: sourceId, stem, multivocal }),
  });

export const lalalCheck = async (taskIds: string[]) => {
  const res = await fetch(`${API_BASE}/lalal/check`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ task_ids: taskIds }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail || err.error || `API error ${res.status}`);
  }
  return res.json() as Promise<Record<string, {
    status: string;
    progress?: number;
    result?: {
      tracks: Array<{ type: string; label: string; url: string; local_url?: string }>;
      duration: number;
    };
  }>>;
};

export interface CoachFeedbackParams {
  pitch_history: Array<{
    note: string;
    start: number;
    end: number;
    cents_off: number;
    vibrato: boolean;
  }>;
  target_notes: Array<{
    note: string;
    start: number;
    end: number;
  }>;
  song_title: string;
  artist: string;
  language?: string;
}

export const getCoachFeedback = (params: CoachFeedbackParams) =>
  fetchApi<{
    overall_score: number;
    pitch_score: number;
    timing_score: number;
    rhythm_score: number;
    pronunciation_score: number;
    emotion_score: number;
    summary: string;
    tips: string[];
    audio_feedback_url?: string;
  }>("/coach/feedback", {
    method: "POST",
    body: JSON.stringify(params),
  });

export const getCoachVoiceFeedback = (text: string, voiceId?: string) =>
  fetchApi<{ audio_url: string }>("/coach/voice", {
    method: "POST",
    body: JSON.stringify({ text, voice_id: voiceId }),
  });

export const getElevenLabsVoices = () =>
  fetchApi<Array<{ voice_id: string; name: string; labels: Record<string, string> }>>("/elevenlabs/voices");

export const generateSpeech = (text: string, voiceId: string) =>
  fetchApi<{ audio_url: string }>("/elevenlabs/speak", {
    method: "POST",
    body: JSON.stringify({ text, voice_id: voiceId }),
  });

export interface SavedSong {
  id: number;
  musixmatch_track_id: number;
  track_name: string;
  artist_name: string;
  album_name: string;
  album_cover: string;
  audio_url: string;
  lead_vocals_url: string;
  no_vocals_url: string;
  has_richsync: number;
  has_subtitles: number;
  created_at: string;
}

export const listSongs = () =>
  fetchApi<SavedSong[]>("/songs");

export interface SongStats extends SavedSong {
  take_count: number;
  best_score: number | null;
  last_take_at: string | null;
  song_low: number | null;
  song_high: number | null;
  song_low_note: string | null;
  song_high_note: string | null;
}

export interface UserRange {
  low: number;
  high: number;
  low_note: string;
  high_note: string;
}

export const getSongsStats = () =>
  fetchApi<{ songs: SongStats[]; user_range: UserRange | null }>("/songs/stats");

export const saveSong = (song: Partial<SavedSong> & { musixmatch_track_id: number }) =>
  fetchApi<{ status: string; musixmatch_track_id: number }>("/songs", {
    method: "POST",
    body: JSON.stringify(song),
  });

export const getSong = (trackId: number) =>
  fetchApi<SavedSong>(`/songs/${trackId}`);

export const deleteSong = (trackId: number) =>
  fetchApi<{ status: string }>(`/songs/${trackId}`, {
    method: "DELETE",
  });

export interface TakeData {
  id?: number;
  musixmatch_track_id: number;
  pitch_score: number;
  stability_score: number;
  timing_score: number;
  vibrato_pct: number;
  breath_gaps: number;
  overall_score: number;
  problem_spots: string;
  segment_scores: string;
  duration: number;
  mic_recording_url?: string;
  cents_history?: string;
  target_notes?: string;
  created_at?: string;
}

export const saveTake = (take: Omit<TakeData, "id" | "created_at">) =>
  fetchApi<{ status: string; id: number }>("/takes", {
    method: "POST",
    body: JSON.stringify(take),
  });

export const listTakes = (trackId: number) =>
  fetchApi<TakeData[]>(`/takes?musixmatch_track_id=${trackId}`);

export const getTake = (takeId: number) =>
  fetchApi<TakeData>(`/takes/${takeId}`);
