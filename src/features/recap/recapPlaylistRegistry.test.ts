import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_RECAP_PLAYLIST_PALETTE,
  findRecapPlaylistForYear,
  forgetRecapPlaylist,
  getRecapPlaylistMeta,
  inferRecapYearFromTitle,
  isRecapPlaylist,
  listRecapPlaylists,
  rememberRecapPlaylist,
} from "./recapPlaylistRegistry";

describe("inferRecapYearFromTitle", () => {
  it("reads the reporting year from generated recap titles", () => {
    expect(inferRecapYearFromTitle("Wavo Recap 2026 · Top 50")).toBe(2026);
    expect(inferRecapYearFromTitle("Wavo Recap 2026")).toBe(2026);
  });

  it("ignores titles without a recap year", () => {
    expect(inferRecapYearFromTitle("Wavo Recap · Top 50")).toBeNull();
    expect(inferRecapYearFromTitle("My favourite songs 2026")).toBeNull();
    expect(inferRecapYearFromTitle(undefined)).toBeNull();
  });
});

describe("recap playlist registry", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("remembers playlist metadata and finds it again", () => {
    const meta = rememberRecapPlaylist("pl-1", {
      year: 2026,
      palette: ["#111111", "#222222", "#333333"],
    });

    expect(meta.year).toBe(2026);
    expect(meta.palette).toEqual(["#111111", "#222222", "#333333"]);
    expect(getRecapPlaylistMeta("pl-1")).toMatchObject({ year: 2026 });
    expect(isRecapPlaylist("pl-1")).toBe(true);
    expect(findRecapPlaylistForYear(2026)?.id).toBe("pl-1");
  });

  it("falls back to the generated title for pre-registry playlists", () => {
    expect(getRecapPlaylistMeta("pl-old", "Wavo Recap 2025 · Top 50")).toMatchObject({
      year: 2025,
      inferred: true,
      palette: DEFAULT_RECAP_PLAYLIST_PALETTE,
    });
    expect(isRecapPlaylist("pl-old", "Wavo Recap 2025 · Top 50")).toBe(true);
  });

  it("ignores normal playlists", () => {
    expect(getRecapPlaylistMeta("pl-2", "Road trip")).toBeNull();
    expect(isRecapPlaylist("pl-2", "Road trip")).toBe(false);
  });

  it("forgets a playlist when it is deleted", () => {
    rememberRecapPlaylist("pl-3", { year: 2026 });
    expect(listRecapPlaylists()).toHaveLength(1);

    forgetRecapPlaylist("pl-3");
    expect(getRecapPlaylistMeta("pl-3")).toBeNull();
    expect(listRecapPlaylists()).toHaveLength(0);
  });

  it("falls back to the default palette for invalid colours", () => {
    const meta = rememberRecapPlaylist("pl-4", {
      year: 2026,
      palette: ["not-a-colour", "#222222", "#333333"] as unknown as [
        string,
        string,
        string,
      ],
    });
    expect(meta.palette).toEqual(DEFAULT_RECAP_PLAYLIST_PALETTE);
  });
});
