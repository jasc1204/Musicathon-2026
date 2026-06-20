import { useEffect, useState } from "react";
import { getSpotifyCover } from "../services/api";

// Session cache so the same track isn't looked up twice across cards/pages.
const coverCache = new Map<string, string | null>();

/**
 * Returns a usable album-cover URL. If `existing` (e.g. Musixmatch cover) is
 * present it's used as-is; otherwise we lazily fetch one from Spotify by
 * track + artist. Returns undefined while unresolved / when none is found.
 */
export default function useSpotifyCover(
  existing: string | undefined,
  track: string | undefined,
  artist: string | undefined
): string | undefined {
  const [cover, setCover] = useState<string | undefined>(existing || undefined);

  useEffect(() => {
    if (existing) { setCover(existing); return; }
    if (!track) { setCover(undefined); return; }

    const key = `${track}|||${artist ?? ""}`;
    if (coverCache.has(key)) { setCover(coverCache.get(key) || undefined); return; }

    let cancelled = false;
    getSpotifyCover(track, artist ?? "")
      .then((r) => {
        coverCache.set(key, r.cover);
        if (!cancelled) setCover(r.cover || undefined);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [existing, track, artist]);

  return cover;
}
