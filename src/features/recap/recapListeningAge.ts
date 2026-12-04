import { api } from "@/shared/api";
import type { RecapRankedItem } from "./recapData";

/**
 * "Musical age" / "Listening age" — inspired by Spotify Wrapped.
 *
 * Spotify looks at the release years of everything you streamed, finds the
 * five-year era you over-indexed on, and maps that era onto the "reminiscence
 * bump" (the music we feel most connected to between 16 and 21). The result is
 * an age that describes how old your taste sounds.
 *
 * We cannot compare a listener against everyone else locally, so we use the
 * five-year window that holds the largest share of their listening time. The
 * age is then the age that someone who was 18 during that era would have in
 * the recap year.
 */

const CACHE_KEY = "wavo_recap_track_years_v1";
const MISS = -1;
const MAX_TRACKS = 16;
const CONCURRENCY = 6;
const REQUEST_TIMEOUT_MS = 5_000;
const MIN_TRACKS = 3;
const MIN_COVERAGE = 0.2;
const ERA_SPAN = 5;
const FORMATIVE_AGE = 18;
const MIN_AGE = 13;
const MAX_AGE = 99;

export type ListeningAgeDecade = {
  decade: number;
  minutes: number;
  share: number;
};

export type ListeningAgeResult = {
  age: number;
  eraStart: number;
  eraEnd: number;
  averageYear: number;
  decades: ListeningAgeDecade[];
  trackCount: number;
  /** Share of the top-track minutes that had a usable release year. */
  coverage: number;
};

type YearCache = Record<string, number>;

function readCache(): YearCache {
  if (typeof localStorage === "undefined") return {};
  try {
    const parsed = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const result: YearCache = {};
    for (const [id, value] of Object.entries(parsed)) {
      if (typeof value === "number" && Number.isFinite(value)) {
        result[id] = value;
      }
    }
    return result;
  } catch {
    return {};
  }
}

function writeCache(cache: YearCache): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    /* Storage can be unavailable in private mode. */
  }
}

/** Reads a four-digit year from a release date, a number or a year string. */
export function parseReleaseYear(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    const year = Math.round(value);
    return year >= 1900 && year <= 2100 ? year : null;
  }
  if (typeof value !== "string") return null;
  const match = value.match(/(?:19|20|21)\d{2}/);
  if (!match) return null;
  const year = Number(match[0]);
  return year >= 1900 && year <= 2100 ? year : null;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch(() => {
        clearTimeout(timer);
        resolve(null);
      });
  });
}

/** Returns the cached release years for the given tracks, without networking. */
export function readCachedTrackYears(
  tracks: RecapRankedItem[],
): Map<string, number> {
  const cache = readCache();
  const result = new Map<string, number>();
  for (const track of tracks) {
    const year = cache[track.id];
    if (year && year > 0) result.set(track.id, year);
  }
  return result;
}

/**
 * Resolves release years for the listener's top tracks. Results (including
 * misses) are cached per track id so the recap only hits the catalog once.
 */
export async function resolveTrackYears(
  tracks: RecapRankedItem[],
  options: { limit?: number } = {},
): Promise<Map<string, number>> {
  const targets = [...tracks]
    .filter((track) => Boolean(track.id))
    .sort((a, b) => b.minutes - a.minutes)
    .slice(0, options.limit ?? MAX_TRACKS);

  const cache = readCache();
  const missing = targets.filter((track) => !(track.id in cache));

  if (missing.length > 0) {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      // Offline: return whatever is already cached.
    } else {
      let cursor = 0;
      let changed = false;
      const worker = async () => {
        while (cursor < missing.length) {
          const track = missing[cursor];
          cursor += 1;
          const details = await withTimeout(
            Promise.resolve()
              .then(() => api.getTrack(track.id))
              .catch(() => null),
            REQUEST_TIMEOUT_MS,
          );
          const year =
            parseReleaseYear(details?.releaseDate) ??
            parseReleaseYear(
              (details as unknown as { year?: unknown } | null)?.year,
            );
          cache[track.id] = year ?? MISS;
          changed = true;
        }
      };
      await Promise.all(
        Array.from(
          { length: Math.min(CONCURRENCY, missing.length) },
          () => worker(),
        ),
      );
      if (changed) writeCache(cache);
    }
  }

  const result = new Map<string, number>();
  for (const track of targets) {
    const year = cache[track.id];
    if (year && year > 0) result.set(track.id, year);
  }
  return result;
}

/**
 * Pure calculation so it can be unit-tested and reused by the share card.
 *
 * `referenceYear` is the recap year. A listener whose dominant era is
 * 2015–2019 gets the age of somebody who was 18 in 2017.
 */
export function computeListeningAge(
  tracks: RecapRankedItem[],
  years: Map<string, number>,
  referenceYear: number,
): ListeningAgeResult | null {
  const totalMinutes = tracks.reduce(
    (sum, track) => sum + Math.max(0, track.minutes),
    0,
  );
  if (totalMinutes <= 0) return null;

  const entries: Array<{ year: number; weight: number }> = [];
  for (const track of tracks) {
    const year = years.get(track.id);
    const weight = Math.max(0, track.minutes);
    if (year && year > 0 && weight > 0) entries.push({ year, weight });
  }

  const resolvedMinutes = entries.reduce((sum, entry) => sum + entry.weight, 0);
  const coverage = resolvedMinutes / totalMinutes;
  if (entries.length < MIN_TRACKS || coverage < MIN_COVERAGE) return null;

  const averageYear =
    entries.reduce((sum, entry) => sum + entry.year * entry.weight, 0) /
    resolvedMinutes;

  const minYear = Math.min(...entries.map((entry) => entry.year));
  const maxYear = Math.max(...entries.map((entry) => entry.year));
  const halfSpan = (ERA_SPAN - 1) / 2;

  let eraStart = minYear;
  let bestWeight = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  // Allow the window to extend before the earliest track so a single-year
  // library is centred on that year instead of pushing the era forward.
  for (let start = minYear - (ERA_SPAN - 1); start <= maxYear; start += 1) {
    const end = start + ERA_SPAN - 1;
    const weight = entries.reduce(
      (sum, entry) =>
        entry.year >= start && entry.year <= end ? sum + entry.weight : sum,
      0,
    );
    const distance = Math.abs(start + halfSpan - averageYear);
    if (
      weight > bestWeight + 1e-6 ||
      (Math.abs(weight - bestWeight) <= 1e-6 && distance < bestDistance)
    ) {
      bestWeight = weight;
      bestDistance = distance;
      eraStart = start;
    }
  }

  const eraEnd = eraStart + ERA_SPAN - 1;
  const eraCenter = eraStart + halfSpan;
  const age = Math.min(
    MAX_AGE,
    Math.max(MIN_AGE, Math.round(referenceYear - eraCenter + FORMATIVE_AGE)),
  );

  const decadeMinutes = new Map<number, number>();
  for (const entry of entries) {
    const decade = Math.floor(entry.year / 10) * 10;
    decadeMinutes.set(decade, (decadeMinutes.get(decade) ?? 0) + entry.weight);
  }
  const decades: ListeningAgeDecade[] = [...decadeMinutes.entries()]
    .map(([decade, minutes]) => ({
      decade,
      minutes,
      share: minutes / resolvedMinutes,
    }))
    .sort((a, b) => a.decade - b.decade);

  return {
    age,
    eraStart,
    eraEnd,
    averageYear,
    decades,
    trackCount: entries.length,
    coverage,
  };
}
