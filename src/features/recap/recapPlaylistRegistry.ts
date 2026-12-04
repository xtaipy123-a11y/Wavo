import { DEFAULT_RECAP_ACCENTS } from "./season";

/**
 * The recap "top songs" playlist is still a normal library playlist under the
 * hood, but it deserves its own page and a distinct look. This registry keeps
 * the extra metadata (year + palette) that a playlist row cannot store.
 *
 * Entries are keyed by playlist id. Older playlists that were created before
 * this registry existed are recognised by their title as a fallback.
 */

export type RecapPlaylistPalette = [string, string, string];

export type RecapPlaylistMeta = {
  id: string;
  year: number;
  palette: RecapPlaylistPalette;
  createdAt: string;
  /** True when the entry was inferred from the playlist title. */
  inferred?: boolean;
};

export const DEFAULT_RECAP_PLAYLIST_PALETTE: RecapPlaylistPalette = [
  DEFAULT_RECAP_ACCENTS.from,
  DEFAULT_RECAP_ACCENTS.via,
  DEFAULT_RECAP_ACCENTS.to,
];

const STORAGE_KEY = "wavo_recap_playlists_v1";
const CHANGE_EVENT = "wavo:recap-playlists-changed";
const TITLE_YEAR_RE = /\brecap\b[^0-9]{0,24}(\d{4})/i;
const HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

function isPalette(value: unknown): value is RecapPlaylistPalette {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((color) => typeof color === "string" && HEX_COLOR_RE.test(color))
  );
}

function isMeta(value: unknown): value is RecapPlaylistMeta {
  if (!value || typeof value !== "object") return false;
  const meta = value as Partial<RecapPlaylistMeta>;
  return (
    typeof meta.id === "string" &&
    Number.isInteger(meta.year) &&
    typeof meta.year === "number" &&
    meta.year >= 2000 &&
    meta.year <= 2100 &&
    isPalette(meta.palette) &&
    typeof meta.createdAt === "string"
  );
}

function readAll(): Record<string, RecapPlaylistMeta> {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const result: Record<string, RecapPlaylistMeta> = {};
    for (const [id, value] of Object.entries(raw)) {
      if (isMeta(value)) result[id] = value;
    }
    return result;
  } catch {
    return {};
  }
}

function writeAll(entries: Record<string, RecapPlaylistMeta>): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Storage may be full or disabled; the playlist still works without meta.
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }
}

export function inferRecapYearFromTitle(title?: string | null): number | null {
  if (!title) return null;
  const match = title.match(TITLE_YEAR_RE);
  if (!match) return null;
  const year = Number(match[1]);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return null;
  return year;
}

export function rememberRecapPlaylist(
  playlistId: string,
  input: { year: number; palette?: RecapPlaylistPalette },
): RecapPlaylistMeta {
  const meta: RecapPlaylistMeta = {
    id: playlistId,
    year: input.year,
    palette: isPalette(input.palette)
      ? input.palette
      : DEFAULT_RECAP_PLAYLIST_PALETTE,
    createdAt: new Date().toISOString(),
  };
  const entries = readAll();
  entries[playlistId] = meta;
  writeAll(entries);
  return meta;
}

export function forgetRecapPlaylist(playlistId: string): void {
  const entries = readAll();
  if (!(playlistId in entries)) return;
  delete entries[playlistId];
  writeAll(entries);
}

export function getRecapPlaylistMeta(
  playlistId: string,
  title?: string | null,
): RecapPlaylistMeta | null {
  const stored = readAll()[playlistId];
  if (stored) return stored;

  // Fallback for playlists created before the registry existed. The title is
  // generated as "Wavo Recap 2026 · Top 50", so it carries the year.
  const year = inferRecapYearFromTitle(title);
  if (year === null) return null;
  return {
    id: playlistId,
    year,
    palette: DEFAULT_RECAP_PLAYLIST_PALETTE,
    createdAt: "",
    inferred: true,
  };
}

export function isRecapPlaylist(
  playlistId: string,
  title?: string | null,
): boolean {
  return getRecapPlaylistMeta(playlistId, title) !== null;
}

export function listRecapPlaylists(): RecapPlaylistMeta[] {
  return Object.values(readAll()).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
}

/** Most recently saved recap playlist for a reporting year, if any. */
export function findRecapPlaylistForYear(
  year: number,
): RecapPlaylistMeta | null {
  return listRecapPlaylists().find((meta) => meta.year === year) ?? null;
}

export function onRecapPlaylistsChanged(listener: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener(CHANGE_EVENT, listener);
  return () => window.removeEventListener(CHANGE_EVENT, listener);
}
