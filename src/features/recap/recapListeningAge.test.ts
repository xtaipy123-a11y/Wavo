import { describe, expect, it } from "vitest";
import type { RecapRankedItem } from "./recapData";
import {
  computeListeningAge,
  parseReleaseYear,
} from "./recapListeningAge";

function track(id: string, minutes: number): RecapRankedItem {
  return { id, name: id, plays: 1, minutes };
}

function years(entries: Array<[string, number]>): Map<string, number> {
  return new Map(entries);
}

describe("parseReleaseYear", () => {
  it("reads years from dates, strings and numbers", () => {
    expect(parseReleaseYear("2020")).toBe(2020);
    expect(parseReleaseYear("2020-05-01")).toBe(2020);
    expect(parseReleaseYear("Released in 1999")).toBe(1999);
    expect(parseReleaseYear(2015)).toBe(2015);
  });

  it("rejects missing or implausible values", () => {
    expect(parseReleaseYear(undefined)).toBeNull();
    expect(parseReleaseYear(null)).toBeNull();
    expect(parseReleaseYear("not a year")).toBeNull();
    expect(parseReleaseYear(1800)).toBeNull();
    expect(parseReleaseYear("1799")).toBeNull();
  });
});

describe("computeListeningAge", () => {
  it("returns null without listening time", () => {
    expect(computeListeningAge([], new Map(), 2026)).toBeNull();
  });

  it("needs at least three dated tracks", () => {
    const tracks = [track("a", 100), track("b", 100), track("c", 100)];
    expect(
      computeListeningAge(tracks, years([["a", 2015], ["b", 2017]]), 2026),
    ).toBeNull();
  });

  it("needs enough coverage of the top listening time", () => {
    const tracks = [
      track("a", 100),
      track("b", 100),
      track("c", 100),
      track("d", 2000),
    ];
    expect(
      computeListeningAge(
        tracks,
        years([["a", 2015], ["b", 2017], ["c", 2019]]),
        2026,
      ),
    ).toBeNull();
  });

  it("maps the dominant five-year era to a musical age", () => {
    const tracks = [track("a", 100), track("b", 100), track("c", 100)];
    const result = computeListeningAge(
      tracks,
      years([["a", 2015], ["b", 2017], ["c", 2019]]),
      2026,
    );

    expect(result).toMatchObject({
      age: 27,
      eraStart: 2015,
      eraEnd: 2019,
      averageYear: 2017,
      trackCount: 3,
      coverage: 1,
    });
    expect(result?.decades).toEqual([
      { decade: 2010, minutes: 300, share: 1 },
    ]);
  });

  it("centres a single-year library on that year", () => {
    const tracks = [track("a", 100), track("b", 100), track("c", 100)];
    const result = computeListeningAge(
      tracks,
      years([["a", 2020], ["b", 2020], ["c", 2020]]),
      2026,
    );

    expect(result).toMatchObject({
      age: 24,
      eraStart: 2018,
      eraEnd: 2022,
    });
  });

  it("weights the era by listening time", () => {
    const tracks = [
      track("a", 300),
      track("b", 100),
      track("c", 100),
      track("d", 100),
    ];
    const result = computeListeningAge(
      tracks,
      years([
        ["a", 2016],
        ["b", 1996],
        ["c", 2006],
        ["d", 2026],
      ]),
      2026,
    );

    // The heavy 2016 track should pull the era and the age with it.
    expect(result?.eraStart).toBe(2012);
    expect(result?.eraEnd).toBe(2016);
    expect(result?.age).toBe(30);
  });

  it("computes decade shares and ignores undated tracks", () => {
    const tracks = [
      track("a", 100),
      track("b", 100),
      track("c", 100),
      track("d", 100),
    ];
    const result = computeListeningAge(
      tracks,
      years([["a", 1995], ["b", 2005], ["c", 2015]]),
      2026,
    );

    expect(result?.trackCount).toBe(3);
    expect(result?.coverage).toBeCloseTo(0.75);
    expect(result?.decades.map((entry) => entry.decade)).toEqual([
      1990, 2000, 2010,
    ]);
    const totalShare = result?.decades.reduce(
      (sum, entry) => sum + entry.share,
      0,
    );
    expect(totalShare).toBeCloseTo(1);
  });

  it("clamps implausible ages into a human range", () => {
    const tracks = [track("a", 100), track("b", 100), track("c", 100)];
    const result = computeListeningAge(
      tracks,
      years([["a", 2020], ["b", 2020], ["c", 2020]]),
      2000,
    );
    expect(result?.age).toBe(13);
  });
});
