import { getAuthSession } from "@/shared/api";
import { getSupabaseClient } from "@/shared/supabase/client";
import type { RecapSeasonConfig } from "./season";

const LOCAL_CONFIG_KEY = "wavo_recap_config_v1";
const CONFIG_EVENT = "wavo:recap-config-changed";
const CLOUD_CACHE_TTL_MS = 60_000;

type CloudCache = { config: RecapSeasonConfig; loadedAt: number };
let cloudCache: CloudCache | null = null;

export function readLocalRecapConfig(): RecapSeasonConfig {
  if (typeof localStorage === "undefined") return {};
  try {
    const value = JSON.parse(localStorage.getItem(LOCAL_CONFIG_KEY) || "{}");
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as RecapSeasonConfig)
      : {};
  } catch {
    return {};
  }
}

function dispatchConfigChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(CONFIG_EVENT));
}

export function writeLocalRecapConfig(config: RecapSeasonConfig): void {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(LOCAL_CONFIG_KEY, JSON.stringify(config));
  dispatchConfigChanged();
}

export function mergeRecapConfigs(
  ...configs: Array<RecapSeasonConfig | null | undefined>
): RecapSeasonConfig {
  const result: RecapSeasonConfig = {};
  for (const config of configs) {
    if (!config || typeof config !== "object") continue;
    for (const [key, value] of Object.entries(config)) {
      if (value === undefined || value === null) continue;
      // Empty strings are intentional: they clear an override and fall back to
      // the built-in default copy or schedule.
      (result as Record<string, unknown>)[key] = value;
    }
  }
  return result;
}

/**
 * Loads administrator overrides. A Supabase row is the shared source of truth;
 * local values are used as an offline/preview fallback. Cloud values win when
 * both are present.
 */
export async function loadRecapConfig(): Promise<RecapSeasonConfig> {
  const local = readLocalRecapConfig();
  if (typeof navigator !== "undefined" && navigator.onLine === false) return local;
  if (cloudCache && Date.now() - cloudCache.loadedAt < CLOUD_CACHE_TTL_MS) {
    return mergeRecapConfigs(local, cloudCache.config);
  }
  try {
    const { data, error } = await getSupabaseClient()
      .from("wavo_recap_config")
      .select("config")
      .eq("id", "global")
      .maybeSingle();
    if (!error && data?.config && typeof data.config === "object") {
      const config = data.config as RecapSeasonConfig;
      cloudCache = { config, loadedAt: Date.now() };
      return mergeRecapConfigs(local, config);
    }
  } catch {
    /* The migration may not be applied yet; local config still works. */
  }
  return local;
}

async function canWriteCloudConfig(): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
  try {
    const { data } = await getSupabaseClient().auth.getUser();
    const metadata = (data.user?.app_metadata ?? {}) as Record<string, unknown>;
    return metadata.role === "admin" || metadata.recap_admin === true;
  } catch {
    return false;
  }
}

/**
 * Saves a config override locally and, for Supabase administrators, to the
 * shared recap configuration row. Failures never block the local preview.
 */
export async function saveRecapConfig(
  config: RecapSeasonConfig,
  options: { cloud?: boolean } = {},
): Promise<{ savedToCloud: boolean }> {
  writeLocalRecapConfig(config);
  if (options.cloud === false) return { savedToCloud: false };
  if (!(await canWriteCloudConfig())) return { savedToCloud: false };
  try {
    const session = getAuthSession();
    const { error } = await getSupabaseClient()
      .from("wavo_recap_config")
      .upsert({
        id: "global",
        config,
        updated_at: new Date().toISOString(),
        updated_by: session?.user?.id ?? null,
      });
    if (!error) cloudCache = { config, loadedAt: Date.now() };
    return { savedToCloud: !error };
  } catch {
    return { savedToCloud: false };
  }
}

export function resetRecapConfig(): void {
  if (typeof localStorage !== "undefined") {
    localStorage.removeItem(LOCAL_CONFIG_KEY);
  }
  cloudCache = null;
  dispatchConfigChanged();
}

export function subscribeRecapConfig(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(CONFIG_EVENT, listener);
  return () => window.removeEventListener(CONFIG_EVENT, listener);
}

export function getRecapAdminEmails(): string[] {
  const raw = (import.meta.env.VITE_WAVO_RECAP_ADMIN_EMAILS as string | undefined) ?? "";
  return raw
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
}

/** Synchronous check used by UI. Development builds are always allowed. */
export function isRecapAdminUser(
  user?: { email?: string | null } | null,
): boolean {
  if (import.meta.env.DEV) return true;
  const email = user?.email?.toLowerCase();
  return Boolean(email && getRecapAdminEmails().includes(email));
}

/** Async check that also honours Supabase app_metadata roles. */
export async function isRecapAdmin(): Promise<boolean> {
  if (isRecapAdminUser(getAuthSession()?.user)) return true;
  try {
    const { data } = await getSupabaseClient().auth.getUser();
    const metadata = (data.user?.app_metadata ?? {}) as Record<string, unknown>;
    return metadata.role === "admin" || metadata.recap_admin === true;
  } catch {
    return false;
  }
}
