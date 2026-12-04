import { getAuthSession, mediaUrl } from "@/shared/api";
import { getSupabaseClient } from "@/shared/supabase/client";
import { activeCloudSync } from "./cloudSync";
import { localMusic } from "@/shared/api/localMusic";
import { getZonedDateKey } from "@/shared/utils/timezone";

export type StatsWindow = "day" | "week" | "month" | "year" | "all";

export type EventRow = {
  event_id: string;
  track_id: string;
  track_snapshot: Record<string, unknown>;
  context: { type?: unknown; id?: unknown } | null;
  played_duration_ms: number;
  listened_at: string;
};

export type RankedItem = {
  id: string;
  name: string;
  plays: number;
  minutes: number;
  /** Cover artwork when the play event carried a track snapshot. */
  coverUrl?: string;
  /** Secondary label, usually the artist or album. */
  subtitle?: string;
};

export type MusicStats = {
  minutes: number;
  plays: number;
  topTracks: RankedItem[];
  topArtists: RankedItem[];
  topAlbums: RankedItem[];
  topGenres: RankedItem[];
  topPlaylists: RankedItem[];
  byDay: Record<string, number>;
  uniqueTracks: number;
  uniqueArtists: number;
  uniqueAlbums: number;
  firstListenAt: string | null;
  lastListenAt: string | null;
};

type SummarizeOptions = {
  /** Groups day buckets in this timezone. Defaults to UTC (ISO dates). */
  timeZone?: string;
};

function since(window: StatsWindow): string | null {
  if (window === "all") return null;
  const date = new Date();
  if (window === "day") date.setDate(date.getDate() - 1);
  if (window === "week") date.setDate(date.getDate() - 7);
  if (window === "month") date.setMonth(date.getMonth() - 1);
  if (window === "year") date.setFullYear(date.getFullYear() - 1);
  return date.toISOString();
}

function add(
  map: Map<string, RankedItem>,
  id: string,
  name: string,
  ms: number,
  extra?: { coverUrl?: string; subtitle?: string },
) {
  const current = map.get(id) ?? { id, name, plays: 0, minutes: 0 };
  current.plays += 1;
  current.minutes += ms / 60000;
  if (!current.coverUrl && extra?.coverUrl) current.coverUrl = extra.coverUrl;
  if (!current.subtitle && extra?.subtitle) current.subtitle = extra.subtitle;
  map.set(id, current);
}

function readCoverUrl(track: Record<string, unknown>): string | undefined {
  if (typeof track.coverUrl === "string" && track.coverUrl) return track.coverUrl;
  const cover = track.cover;
  if (cover && typeof cover === "object") {
    const url = (cover as Record<string, unknown>).url;
    if (typeof url === "string" && url) return mediaUrl(url);
  }
  return undefined;
}

function readArtists(track: Record<string, unknown>): Array<{ id: string; name: string }> {
  const candidates = Array.isArray(track.artistList)
    ? track.artistList
    : Array.isArray(track.artists)
      ? track.artists
      : typeof track.artists === "string"
        ? track.artists.split(",").map((name) => ({ name: name.trim() }))
        : [];
  const result: Array<{ id: string; name: string }> = [];
  for (const artist of candidates) {
    if (!artist) continue;
    if (typeof artist === "string") {
      if (artist.trim()) result.push({ id: artist.trim(), name: artist.trim() });
      continue;
    }
    if (typeof artist !== "object") continue;
    const value = artist as Record<string, unknown>;
    const name = typeof value.name === "string" ? value.name : "";
    if (!name) continue;
    result.push({
      id: typeof value.id === "string" && value.id ? value.id : name,
      name,
    });
  }
  return result;
}

export function summarizeEvents(
  events: EventRow[],
  options: SummarizeOptions = {},
): MusicStats {
  const dedup = new Set<string>();
  const tracks = new Map<string, RankedItem>();
  const artists = new Map<string, RankedItem>();
  const albums = new Map<string, RankedItem>();
  const genres = new Map<string, RankedItem>();
  const playlists = new Map<string, RankedItem>();
  const uniqueTracks = new Set<string>();
  const uniqueArtists = new Set<string>();
  const uniqueAlbums = new Set<string>();
  const byDay: Record<string, number> = {};
  let minutes = 0;
  let firstListenAt: string | null = null;
  let lastListenAt: string | null = null;

  for (const event of events) {
    if (dedup.has(event.event_id)) continue;
    dedup.add(event.event_id);
    const ms = Math.max(0, Math.min(86400000, event.played_duration_ms || 0));
    minutes += ms / 60000;
    const dayKey = options.timeZone
      ? getZonedDateKey(event.listened_at, options.timeZone)
      : event.listened_at.slice(0, 10);
    byDay[dayKey] = (byDay[dayKey] ?? 0) + ms / 60000;
    if (!firstListenAt || event.listened_at < firstListenAt) firstListenAt = event.listened_at;
    if (!lastListenAt || event.listened_at > lastListenAt) lastListenAt = event.listened_at;

    const track = event.track_snapshot;
    const title = String(track.title || event.track_id);
    const coverUrl = readCoverUrl(track);
    const trackArtists = readArtists(track);
    const artistLabel = trackArtists.map((artist) => artist.name).join(", ");
    add(tracks, event.track_id, title, ms, { coverUrl, subtitle: artistLabel });
    uniqueTracks.add(event.track_id);

    for (const artist of trackArtists) {
      add(artists, artist.id, artist.name, ms, { coverUrl });
      uniqueArtists.add(artist.id);
    }

    let albumLabel: string | undefined;
    const albumValue = track.album;
    if (typeof albumValue === "string" && albumValue.trim()) {
      const albumTitle = albumValue.trim();
      albumLabel = albumTitle;
      add(albums, albumTitle, albumTitle, ms, {
        coverUrl,
        subtitle: artistLabel || undefined,
      });
      uniqueAlbums.add(albumTitle);
    } else if (albumValue && typeof albumValue === "object") {
      const album = albumValue as Record<string, unknown>;
      if (typeof album.title === "string") {
        const albumId = String(album.id || album.title);
        albumLabel = album.title;
        add(albums, albumId, album.title, ms, {
          coverUrl,
          subtitle: artistLabel || undefined,
        });
        uniqueAlbums.add(albumId);
      }
    } else if (
      typeof track.albumTitle === "string" &&
      track.albumTitle.trim()
    ) {
      const albumTitle = track.albumTitle.trim();
      albumLabel = albumTitle;
      add(albums, albumTitle, albumTitle, ms, {
        coverUrl,
        subtitle: artistLabel || undefined,
      });
      uniqueAlbums.add(albumTitle);
    }

    const genreList = Array.isArray(track.genres)
      ? track.genres
      : typeof track.genre === "string"
        ? [track.genre]
        : [];
    for (const genre of genreList) {
      if (typeof genre === "string" && genre.trim()) {
        add(genres, genre.toLowerCase(), genre, ms, { subtitle: albumLabel });
      }
    }

    if (event.context?.type === "playlist" && typeof event.context.id === "string") {
      add(playlists, event.context.id, event.context.id, ms);
    }
  }

  const rank = (map: Map<string, RankedItem>, limit = 20) =>
    [...map.values()]
      .sort((a, b) => b.minutes - a.minutes || b.plays - a.plays)
      .slice(0, limit);

  return {
    minutes,
    plays: dedup.size,
    // The recap offers a "top songs" playlist, so keep enough tracks for 50.
    topTracks: rank(tracks, 50),
    topArtists: rank(artists),
    topAlbums: rank(albums),
    topGenres: rank(genres),
    topPlaylists: rank(playlists),
    byDay,
    uniqueTracks: uniqueTracks.size,
    uniqueArtists: uniqueArtists.size,
    uniqueAlbums: uniqueAlbums.size,
    firstListenAt,
    lastListenAt,
  };
}

async function collectEvents(
  sinceIso: string | null,
  untilIso: string | null,
): Promise<EventRow[]> {
  const userId = getAuthSession()?.user?.id;
  const events: EventRow[] = [];
  // Guests (and the development guest identity) still have local history even
  // when no Supabase session exists, so cloud reads are simply skipped.
  if (userId && navigator.onLine) {
    try {
      for (let offset = 0; ; offset += 300) {
        let query = getSupabaseClient()
          .from("wavo_play_events")
          .select("event_id,track_id,track_snapshot,context,played_duration_ms,listened_at")
          .eq("user_id", userId)
          .order("listened_at", { ascending: false })
          .range(offset, offset + 299);
        if (sinceIso) query = query.gte("listened_at", sinceIso);
        if (untilIso) query = query.lt("listened_at", untilIso);
        const { data, error } = await query;
        if (error) throw error;
        events.push(...((data ?? []) as EventRow[]));
        if ((data ?? []).length < 300) break;
      }
    } catch {
      // Cloud history can be unavailable (migration not applied yet, RLS,
      // transient network failure). Local history below still produces a
      // usable recap instead of failing the whole experience.
    }
  }
  // Include unsynced plays; event IDs deduplicate them against the cloud rows.
  for (let cursor: string | undefined = undefined; ; ) {
    const page = localMusic.getHistory(cursor, 100);
    for (const item of page.items) {
      if (sinceIso && item.listenedAt < sinceIso) continue;
      if (untilIso && item.listenedAt >= untilIso) continue;
      events.push({
        event_id: item.id,
        track_id: item.track.id,
        track_snapshot: item.track as unknown as Record<string, unknown>,
        context: item.context ?? null,
        played_duration_ms: item.playedDurationMs,
        listened_at: item.listenedAt,
      });
    }
    if (!page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return events;
}

export async function loadMusicStats(window: StatsWindow): Promise<MusicStats> {
  const events = await collectEvents(since(window), null);
  return summarizeEvents(events);
}

/** Loads plays in a half-open [startIso, endIso) range. */
export async function loadMusicStatsBetween(
  startIso: string,
  endIso: string,
  options: SummarizeOptions = {},
): Promise<MusicStats> {
  const events = await collectEvents(startIso, endIso);
  return summarizeEvents(events, options);
}

export async function eraseListeningHistory(): Promise<void> {
  const userId = getAuthSession()?.user?.id;
  if (!userId) throw new Error("Sign in required.");
  if (activeCloudSync?.userId === userId) activeCloudSync.dropHistory();
  else {
    localStorage.setItem(`wavo_history_clear_${userId}`, new Date().toISOString());
    localStorage.removeItem(`wavo_local_history_${userId}`);
    window.dispatchEvent(new Event("library:changed"));
  }
}
