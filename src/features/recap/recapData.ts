import { getAuthSession } from "@/shared/api";
import { loadMusicStatsBetween, type MusicStats, type RankedItem } from "@/features/cloud/musicStats";
import { getSupabaseClient } from "@/shared/supabase/client";
import {
  getZonedDateKey,
  resolveTimeZone,
  startOfZonedDay,
} from "@/shared/utils/timezone";
import { DEFAULT_RECAP_ACCENTS } from "./season";
import { buildRecapShareCard } from "./shareCard";

export type RecapRankedItem = RankedItem;

export type RecapPersonality = {
  id: string;
  title: string;
  description: string;
  traits: string[];
};

export type RecapStats = {
  year: number;
  minutes: number;
  plays: number;
  uniqueTracks: number;
  uniqueArtists: number;
  uniqueAlbums: number;
  topTracks: RecapRankedItem[];
  topArtists: RecapRankedItem[];
  topAlbums: RecapRankedItem[];
  topGenres: RecapRankedItem[];
  topPlaylists: RecapRankedItem[];
  byMonth: number[];
  byDay: Record<string, number>;
  firstListenAt: string | null;
  lastListenAt: string | null;
  topArtistShare: number;
  topTrackShare: number;
};

export type RecapShareCard = {
  id: string;
  palette: [string, string, string];
  headline: string;
  caption: string;
  generatedAt: string;
};

export type RecapSnapshot = {
  version: 1;
  year: number;
  userId: string;
  generatedAt: string;
  timeZone: string;
  stats: RecapStats;
  personality: RecapPersonality;
  shareCard: RecapShareCard;
  artworkUrls: string[];
};

export type RecapProgress = {
  year: number;
  chapter: number;
  completed: boolean;
  lastViewedAt: string;
  replayCount: number;
};

export type RecapPalette = {
  from: string;
  via: string;
  to: string;
};

const ARCHIVE_PREFIX = "wavo_recap_archive_v1_";
const PROGRESS_PREFIX = "wavo_recap_progress_v1_";
const ARCHIVE_EVENT = "wavo:recap-archive-changed";
const CLOUD_CACHE_TTL_MS = 60_000;

type CloudRow = {
  year: number;
  snapshot: RecapSnapshot;
  generated_at?: string;
};

let cloudCache: {
  userId: string;
  snapshots: RecapSnapshot[];
  loadedAt: number;
} | null = null;

function ownerId(): string {
  return getAuthSession()?.user?.id ?? "guest";
}

function archiveKey(): string {
  return `${ARCHIVE_PREFIX}${ownerId()}`;
}

function progressKey(): string {
  return `${PROGRESS_PREFIX}${ownerId()}`;
}

function isSnapshot(value: unknown): value is RecapSnapshot {
  if (!value || typeof value !== "object") return false;
  const snapshot = value as Partial<RecapSnapshot>;
  return (
    snapshot.version === 1 &&
    typeof snapshot.year === "number" &&
    Boolean(snapshot.stats) &&
    Boolean(snapshot.personality) &&
    Boolean(snapshot.shareCard)
  );
}

function readArchive(): Record<string, RecapSnapshot> {
  if (typeof localStorage === "undefined") return {};
  try {
    const value = JSON.parse(localStorage.getItem(archiveKey()) || "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const result: Record<string, RecapSnapshot> = {};
    for (const [year, snapshot] of Object.entries(value)) {
      if (isSnapshot(snapshot)) result[year] = snapshot;
    }
    return result;
  } catch {
    return {};
  }
}

function writeArchive(archive: Record<string, RecapSnapshot>): void {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(archiveKey(), JSON.stringify(archive));
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(ARCHIVE_EVENT));
  }
}

export function getLocalRecapSnapshot(year: number): RecapSnapshot | null {
  return readArchive()[String(year)] ?? null;
}

export function listLocalRecapSnapshots(includeEmpty = false): RecapSnapshot[] {
  return Object.values(readArchive())
    .filter((snapshot) => includeEmpty || snapshot.stats.plays > 0)
    .sort((a, b) => b.year - a.year);
}

export function subscribeRecapArchive(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(ARCHIVE_EVENT, listener);
  return () => window.removeEventListener(ARCHIVE_EVENT, listener);
}

function mergeSnapshots(
  local: RecapSnapshot[],
  cloud: RecapSnapshot[],
): RecapSnapshot[] {
  const merged = new Map<number, RecapSnapshot>();
  for (const snapshot of local) merged.set(snapshot.year, snapshot);
  for (const snapshot of cloud) {
    const existing = merged.get(snapshot.year);
    if (
      !existing ||
      new Date(snapshot.generatedAt).getTime() >
        new Date(existing.generatedAt).getTime()
    ) {
      merged.set(snapshot.year, snapshot);
    }
  }
  return [...merged.values()].sort((a, b) => b.year - a.year);
}

async function fetchCloudSnapshots(force = false): Promise<RecapSnapshot[]> {
  const user = getAuthSession()?.user;
  if (!user?.id) return [];
  if (typeof navigator !== "undefined" && navigator.onLine === false) return [];
  if (
    !force &&
    cloudCache &&
    cloudCache.userId === user.id &&
    Date.now() - cloudCache.loadedAt < CLOUD_CACHE_TTL_MS
  ) {
    return cloudCache.snapshots;
  }
  try {
    const { data, error } = await getSupabaseClient()
      .from("wavo_recap_snapshots")
      .select("year,snapshot,generated_at")
      .eq("user_id", user.id)
      .order("year", { ascending: false });
    if (error) throw error;
    const snapshots = ((data ?? []) as CloudRow[])
      .map((row) => row.snapshot)
      .filter(isSnapshot);
    cloudCache = { userId: user.id, snapshots, loadedAt: Date.now() };
    return snapshots;
  } catch {
    return [];
  }
}

async function saveCloudSnapshot(snapshot: RecapSnapshot): Promise<void> {
  const user = getAuthSession()?.user;
  if (!user?.id) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  try {
    const { error } = await getSupabaseClient()
      .from("wavo_recap_snapshots")
      .upsert(
        {
          user_id: user.id,
          year: snapshot.year,
          snapshot,
          generated_at: snapshot.generatedAt,
        },
        { onConflict: "user_id,year" },
      );
    if (!error) {
      cloudCache = null;
    }
  } catch {
    /* Snapshots remain available locally when the table is unavailable. */
  }
}

export function saveRecapSnapshot(snapshot: RecapSnapshot): void {
  const archive = readArchive();
  archive[String(snapshot.year)] = snapshot;
  writeArchive(archive);
  void saveCloudSnapshot(snapshot);
}

export async function loadRecapSnapshot(year: number): Promise<RecapSnapshot | null> {
  const local = getLocalRecapSnapshot(year);
  if (local) return local;
  const cloud = await fetchCloudSnapshots();
  const found = cloud.find((snapshot) => snapshot.year === year) ?? null;
  if (found) {
    const archive = readArchive();
    archive[String(year)] = found;
    writeArchive(archive);
  }
  return found;
}

export async function listRecapSnapshots(
  options: { includeEmpty?: boolean } = {},
): Promise<RecapSnapshot[]> {
  const local = listLocalRecapSnapshots(options.includeEmpty);
  const cloud = await fetchCloudSnapshots();
  const merged = mergeSnapshots(local, cloud);
  return options.includeEmpty
    ? merged
    : merged.filter((snapshot) => snapshot.stats.plays > 0);
}

function emptyMonths(): number[] {
  return Array.from({ length: 12 }, () => 0);
}

function monthsFromDays(byDay: Record<string, number>): number[] {
  const months = emptyMonths();
  for (const [day, minutes] of Object.entries(byDay)) {
    const month = Number(day.slice(5, 7));
    if (month >= 1 && month <= 12) months[month - 1] += minutes;
  }
  return months;
}

function toRecapStats(year: number, music: MusicStats): RecapStats {
  const topArtistShare =
    music.topArtists[0] && music.minutes > 0
      ? (music.topArtists[0].minutes / music.minutes) * 100
      : 0;
  const topTrackShare =
    music.topTracks[0] && music.plays > 0
      ? music.topTracks[0].plays / music.plays
      : 0;
  return {
    year,
    minutes: Math.round(music.minutes * 10) / 10,
    plays: music.plays,
    uniqueTracks: music.uniqueTracks,
    uniqueArtists: music.uniqueArtists,
    uniqueAlbums: music.uniqueAlbums,
    topTracks: music.topTracks.slice(0, 50),
    topArtists: music.topArtists.slice(0, 10),
    topAlbums: music.topAlbums.slice(0, 10),
    topGenres: music.topGenres.slice(0, 10),
    topPlaylists: music.topPlaylists.slice(0, 10),
    byMonth: monthsFromDays(music.byDay),
    byDay: music.byDay,
    firstListenAt: music.firstListenAt,
    lastListenAt: music.lastListenAt,
    topArtistShare,
    topTrackShare,
  };
}

function personalityText(
  stats: RecapStats,
  id: string,
  title: string,
  description: string,
): RecapPersonality {
  const traits: string[] = [];
  if (stats.topGenres[0]) traits.push(stats.topGenres[0].name);
  if (stats.topArtists[0]) traits.push(stats.topArtists[0].name);
  if (stats.uniqueArtists > 0) {
    traits.push(`${stats.uniqueArtists} artists`);
  }
  return { id, title, description, traits };
}

export function deriveRecapPersonality(stats: RecapStats): RecapPersonality {
  const topArtist = stats.topArtists[0]?.name;
  const topTrack = stats.topTracks[0]?.name;
  const topGenre = stats.topGenres[0]?.name;
  const genreShare =
    stats.topGenres[0] && stats.minutes > 0
      ? stats.topGenres[0].minutes / stats.minutes
      : 0;

  if (stats.plays === 0) {
    return personalityText(
      stats,
      "newcomer",
      "The Opening Act",
      "Your recap is just getting started. Keep listening and next year's story will be even bigger.",
    );
  }

  if (stats.topArtistShare >= 25 && topArtist) {
    return personalityText(
      stats,
      "superfan",
      "The Superfan",
      `${topArtist} owned your year. Nearly one in every four minutes you listened belonged to them.`,
    );
  }

  if (stats.uniqueArtists >= 40 && stats.uniqueArtists / Math.max(1, stats.plays) >= 0.5) {
    return personalityText(
      stats,
      "explorer",
      "The Explorer",
      `You wandered through ${stats.uniqueArtists} different artists. No single sound could hold you for long.`,
    );
  }

  if (stats.topTrackShare >= 0.2 && topTrack) {
    return personalityText(
      stats,
      "devoted",
      "The Devoted Listener",
      `When "${topTrack}" found you, you kept coming back. Some songs are meant to be lived in.`,
    );
  }

  if (stats.minutes >= 10_000) {
    return personalityText(
      stats,
      "marathon",
      "The Marathon Listener",
      `You spent ${Math.round(stats.minutes).toLocaleString()} minutes with your headphones on. That is a serious year of music.`,
    );
  }

  if (genreShare >= 0.4 && topGenre) {
    return personalityText(
      stats,
      "genre-obsessed",
      "The Genre Devotee",
      `${topGenre} was your home base this year, but every great listener knows when to wander.`,
    );
  }

  return personalityText(
    stats,
    "eclectic",
    "The Eclectic Ear",
    "Your taste refuses to sit still. From quiet discoveries to full-volume favourites, you followed every sound.",
  );
}

export type GenerateRecapOptions = {
  timeZone?: string;
  palette?: RecapPalette;
  persist?: boolean;
};

export async function generateRecapSnapshot(
  year: number,
  options: GenerateRecapOptions = {},
): Promise<RecapSnapshot> {
  const timeZone = resolveTimeZone(options.timeZone);
  const start = startOfZonedDay(year, 1, 1, timeZone);
  const end = startOfZonedDay(year + 1, 1, 1, timeZone);
  const music = await loadMusicStatsBetween(start.toISOString(), end.toISOString(), {
    timeZone,
  });
  const stats = toRecapStats(year, music);
  const personality = deriveRecapPersonality(stats);
  const palette = options.palette ?? DEFAULT_RECAP_ACCENTS;
  const shareCard = buildRecapShareCard(stats, personality, palette);
  const artworkUrls = Array.from(
    new Set(
      [...stats.topTracks, ...stats.topAlbums]
        .map((item) => item.coverUrl)
        .filter((url): url is string => Boolean(url)),
    ),
  ).slice(0, 8);

  const snapshot: RecapSnapshot = {
    version: 1,
    year,
    userId: ownerId(),
    generatedAt: new Date().toISOString(),
    timeZone,
    stats,
    personality,
    shareCard,
    artworkUrls,
  };
  if (options.persist !== false) saveRecapSnapshot(snapshot);
  return snapshot;
}

export type LoadRecapMode = "live" | "archive";

export async function loadRecapForYear(
  year: number,
  mode: LoadRecapMode,
  options: { timeZone?: string; palette?: RecapPalette } = {},
): Promise<RecapSnapshot | null> {
  const stored = await loadRecapSnapshot(year);
  if (mode === "archive") {
    // Archived recaps are immutable snapshots. Never rebuild them from the
    // current history: it may have been trimmed, edited or erased since.
    return stored;
  }

  // While the season is active, refresh the snapshot at most once per local
  // day so December listening is reflected. An empty snapshot is always
  // rebuilt: a new listener should not be stuck with a blank recap until
  // tomorrow just because the first snapshot was generated before they played.
  if (stored && stored.stats.plays > 0) {
    const timeZone = resolveTimeZone(options.timeZone ?? stored.timeZone);
    const today = getZonedDateKey(new Date(), timeZone);
    const generatedDay = getZonedDateKey(stored.generatedAt, timeZone);
    if (today === generatedDay) return stored;
  }
  return generateRecapSnapshot(year, { ...options, persist: true });
}

export function getRecapProgress(year: number): RecapProgress {
  const empty: RecapProgress = {
    year,
    chapter: 0,
    completed: false,
    lastViewedAt: "",
    replayCount: 0,
  };
  if (typeof localStorage === "undefined") return empty;
  try {
    const value = JSON.parse(localStorage.getItem(progressKey()) || "{}");
    const entry = value?.[String(year)];
    if (!entry || typeof entry !== "object") return empty;
    return {
      year,
      chapter:
        Number.isInteger(entry.chapter) && entry.chapter >= 0
          ? entry.chapter
          : 0,
      completed: Boolean(entry.completed),
      lastViewedAt:
        typeof entry.lastViewedAt === "string" ? entry.lastViewedAt : "",
      replayCount:
        Number.isInteger(entry.replayCount) && entry.replayCount >= 0
          ? entry.replayCount
          : 0,
    };
  } catch {
    return empty;
  }
}

export function saveRecapProgress(
  year: number,
  patch: Partial<Omit<RecapProgress, "year">>,
): RecapProgress {
  const current = getRecapProgress(year);
  const next: RecapProgress = {
    ...current,
    ...patch,
    year,
    lastViewedAt: new Date().toISOString(),
  };
  if (typeof localStorage !== "undefined") {
    let all: Record<string, RecapProgress> = {};
    try {
      const value = JSON.parse(localStorage.getItem(progressKey()) || "{}");
      if (value && typeof value === "object" && !Array.isArray(value)) {
        all = value as Record<string, RecapProgress>;
      }
    } catch {
      all = {};
    }
    all[String(year)] = next;
    localStorage.setItem(progressKey(), JSON.stringify(all));
  }
  return next;
}

export function markRecapCompleted(year: number, chapter: number): void {
  saveRecapProgress(year, { chapter, completed: true });
}

export function resetRecapProgress(year: number): void {
  saveRecapProgress(year, { chapter: 0, completed: false });
}
