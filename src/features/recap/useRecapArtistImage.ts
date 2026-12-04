import { useEffect, useState } from "react";
import { api, mediaUrl } from "@/shared/api";

const CACHE_KEY = "wavo_recap_artist_images_v1";

function readCache(): Record<string, string> {
  if (typeof localStorage === "undefined") return {};
  try {
    const parsed = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}");
    if (!parsed || typeof parsed !== "object") return {};
    const result: Record<string, string> = {};
    for (const [name, url] of Object.entries(parsed)) {
      if (typeof name === "string" && typeof url === "string" && url) {
        result[name] = url;
      }
    }
    return result;
  } catch {
    return {};
  }
}

function writeCache(cache: Record<string, string>): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    /* Storage can be unavailable in private mode. */
  }
}

/**
 * Resolves a profile picture for the recap's top artist. Search results are
 * cached per artist name so the share card can show a real avatar without
 * hitting the catalog every time the recap opens.
 */
export function useRecapArtistImage(name: string | undefined): string | undefined {
  const [imageUrl, setImageUrl] = useState<string | undefined>(() =>
    name ? readCache()[name] : undefined,
  );

  useEffect(() => {
    if (!name) {
      setImageUrl(undefined);
      return;
    }

    const cached = readCache()[name];
    if (cached) {
      setImageUrl(cached);
      return;
    }

    let alive = true;
    void api
      .search(name, "artist")
      .then((response) => {
        const artists = response.items.filter(
          (item): item is Extract<typeof item, { type: "artist" }> =>
            item.type === "artist",
        );
        if (artists.length === 0) return;
        const normalized = name.trim().toLowerCase();
        const match =
          artists.find(
            (artist) => artist.name.trim().toLowerCase() === normalized,
          ) ?? artists[0];
        const coverUrl = match?.cover?.url;
        if (!coverUrl) return;
        const resolved = mediaUrl(coverUrl);
        if (!resolved) return;
        const cache = readCache();
        cache[name] = resolved;
        writeCache(cache);
        if (alive) setImageUrl(resolved);
      })
      .catch(() => {
        /* Artist art is a nice-to-have; the card falls back to an initial. */
      });

    return () => {
      alive = false;
    };
  }, [name]);

  return imageUrl;
}
