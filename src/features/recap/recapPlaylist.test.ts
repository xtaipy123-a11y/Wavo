import { describe, expect, it } from "vitest";
import type { RecapSnapshot } from "./recapData";
import {
  buildRecapPlaylistTracks,
  createRecapTopPlaylist,
} from "./recapPlaylist";

function snapshotWithTracks(
  tracks: Array<{
    id: string;
    name: string;
    subtitle?: string;
    coverUrl?: string;
    minutes: number;
    plays: number;
  }>,
): RecapSnapshot {
  return {
    stats: { topTracks: tracks },
  } as unknown as RecapSnapshot;
}

describe("buildRecapPlaylistTracks", () => {
  it("maps recap tracks to catalog snapshots in listening-time order", () => {
    const snapshot = snapshotWithTracks([
      {
        id: "track-1",
        name: "First",
        subtitle: "Artist One, Artist Two",
        coverUrl: "https://cdn.example/cover.jpg",
        minutes: 140,
        plays: 40,
      },
      {
        id: "track-2",
        name: "Second",
        subtitle: "Artist Three",
        minutes: 75,
        plays: 20,
      },
    ]);

    expect(buildRecapPlaylistTracks(snapshot)).toEqual([
      {
        id: "track-1",
        title: "First",
        artists: [
          { id: "", name: "Artist One" },
          { id: "", name: "Artist Two" },
        ],
        durationMs: 210_000,
        cover: { url: "https://cdn.example/cover.jpg", width: 512, height: 512 },
      },
      {
        id: "track-2",
        title: "Second",
        artists: [{ id: "", name: "Artist Three" }],
        durationMs: 225_000,
      },
    ]);
  });

  it("limits the playlist and skips tracks without an id", () => {
    const snapshot = snapshotWithTracks(
      Array.from({ length: 60 }, (_, index) => ({
        id: index === 0 ? "" : `track-${index}`,
        name: `Track ${index}`,
        minutes: 100 - index,
        plays: 1,
      })),
    );

    const tracks = buildRecapPlaylistTracks(snapshot, 50);
    expect(tracks).toHaveLength(50);
    expect(tracks[0]?.id).toBe("track-1");
    expect(tracks.at(-1)?.id).toBe("track-50");
  });

  it("handles missing artist labels", () => {
    const snapshot = snapshotWithTracks([
      { id: "track-1", name: "Solo", minutes: 10, plays: 1 },
    ]);
    expect(buildRecapPlaylistTracks(snapshot)[0]?.artists).toEqual([]);
  });
});

describe("createRecapTopPlaylist", () => {
  it("rejects without creating a playlist when there are no tracks", async () => {
    const snapshot = snapshotWithTracks([]);
    await expect(
      createRecapTopPlaylist(snapshot, { title: "Recap" }),
    ).rejects.toThrow("Recap has no tracks to save.");
  });
});
