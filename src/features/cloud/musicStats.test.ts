import { describe, expect, it } from "vitest";
import { summarizeEvents } from "./musicStats";

describe("music statistics", () => {
  it("counts a retried playback event only once", () => {
    const event = {
      event_id: "listen:1", track_id: "song-1",
      track_snapshot: { title: "Song", artists: [{ id: "artist-1", name: "Artist" }],
        album: { id: "album-1", title: "Album" }, genre: "Pop" },
      context: { type: "playlist", id: "playlist-1" },
      played_duration_ms: 60000, listened_at: "2026-10-20T10:00:00.000Z",
    };
    const result = summarizeEvents([event, event]);
    expect(result.plays).toBe(1);
    expect(result.minutes).toBe(1);
    expect(result.topTracks[0]).toMatchObject({ id: "song-1", plays: 1 });
    expect(result.topArtists[0].name).toBe("Artist");
    expect(result.topAlbums[0].name).toBe("Album");
    expect(result.topGenres[0].name).toBe("Pop");
    expect(result.topPlaylists[0].id).toBe("playlist-1");
  });

  it("understands client track snapshots with string artists and covers", () => {
    const result = summarizeEvents([
      {
        event_id: "listen:client",
        track_id: "song-2",
        track_snapshot: {
          title: "Night Drive",
          artists: "Artist One, Artist Two",
          artistList: [
            { id: "artist-1", name: "Artist One" },
            { id: "artist-2", name: "Artist Two" },
          ],
          coverUrl: "https://cdn.example/cover.jpg",
          album: { id: "album-2", title: "After Hours" },
          genre: "Synthwave",
        },
        context: null,
        played_duration_ms: 120000,
        listened_at: "2026-03-01T23:30:00.000Z",
      },
    ]);

    expect(result.plays).toBe(1);
    expect(result.minutes).toBe(2);
    expect(result.topTracks[0]).toMatchObject({
      id: "song-2",
      coverUrl: "https://cdn.example/cover.jpg",
      subtitle: "Artist One, Artist Two",
    });
    expect(result.topArtists.map((artist) => artist.name)).toEqual([
      "Artist One",
      "Artist Two",
    ]);
    expect(result.topAlbums[0].name).toBe("After Hours");
    expect(result.topGenres[0].name).toBe("Synthwave");
    expect(result.uniqueTracks).toBe(1);
    expect(result.uniqueArtists).toBe(2);
    expect(result.uniqueAlbums).toBe(1);
  });

  it("groups daily minutes in the requested timezone", () => {
    const event = {
      event_id: "listen:tz",
      track_id: "song-3",
      track_snapshot: { title: "Timezone" },
      context: null,
      played_duration_ms: 60000,
      listened_at: "2026-03-01T23:30:00.000Z",
    };
    const utc = summarizeEvents([event], { timeZone: "UTC" });
    const berlin = summarizeEvents([event], { timeZone: "Europe/Berlin" });

    expect(utc.byDay).toEqual({ "2026-03-01": 1 });
    expect(berlin.byDay).toEqual({ "2026-03-02": 1 });
  });
});
