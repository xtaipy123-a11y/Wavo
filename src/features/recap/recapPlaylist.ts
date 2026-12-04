import { api, type ApiTrack } from "@/shared/api";
import { notifyLibraryChanged } from "@/features/library/hooks/usePlaylists";
import type { RecapSnapshot } from "./recapData";
import { rememberRecapPlaylist } from "./recapPlaylistRegistry";

export const RECAP_PLAYLIST_LIMIT = 50;

function parseArtists(label: string | undefined): ApiTrack["artists"] {
  if (!label) return [];
  return label
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean)
    .map((name) => ({ id: "", name }));
}

/**
 * Play events only store listening time, not track length. The average time per
 * play is a good estimate of the song length and keeps the saved playlist rows
 * (and its total duration) useful.
 */
function estimateDurationMs(track: { minutes: number; plays: number }): number {
  if (!Number.isFinite(track.minutes) || !Number.isFinite(track.plays)) return 0;
  if (track.minutes <= 0 || track.plays <= 0) return 0;
  const average = (track.minutes / track.plays) * 60_000;
  return Math.max(0, Math.min(60 * 60_000, Math.round(average)));
}

/**
 * Turns the recap's most-played tracks into catalog snapshots that can be
 * inserted into a user playlist. `topTracks` is already sorted by listening
 * time, so the resulting playlist keeps that order.
 */
export function buildRecapPlaylistTracks(
  snapshot: RecapSnapshot,
  limit = RECAP_PLAYLIST_LIMIT,
): ApiTrack[] {
  return snapshot.stats.topTracks
    .filter((track) => Boolean(track.id))
    .slice(0, limit)
    .map((track) => ({
      id: track.id,
      title: track.name,
      artists: parseArtists(track.subtitle),
      durationMs: estimateDurationMs(track),
      ...(track.coverUrl
        ? { cover: { url: track.coverUrl, width: 512, height: 512 } }
        : {}),
    }));
}

export type RecapPlaylistResult = {
  playlistId: string;
  added: number;
};

/**
 * Creates a library playlist from the recap's top tracks. If inserting the
 * tracks fails the freshly created playlist is removed again so the library
 * does not collect empty playlists.
 */
export async function createRecapTopPlaylist(
  snapshot: RecapSnapshot,
  options: { title: string; description?: string; limit?: number },
): Promise<RecapPlaylistResult> {
  const tracks = buildRecapPlaylistTracks(snapshot, options.limit);
  if (tracks.length === 0) {
    throw new Error("Recap has no tracks to save.");
  }

  const playlist = await api.createPlaylist({
    title: options.title,
    description: options.description,
  });

  try {
    const result = await api.addPlaylistTrackSnapshots(playlist.id, tracks);
    rememberRecapPlaylist(playlist.id, {
      year: snapshot.year,
      palette: snapshot.shareCard.palette,
    });
    notifyLibraryChanged();
    return { playlistId: playlist.id, added: result.added };
  } catch (error) {
    await api.deletePlaylist(playlist.id).catch(() => undefined);
    throw error;
  }
}
