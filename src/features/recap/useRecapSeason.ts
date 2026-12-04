import { useEffect, useMemo, useState } from "react";
import {
  loadRecapConfig,
  readLocalRecapConfig,
  subscribeRecapConfig,
} from "./recapConfig";
import { resolveRecapSeason, type RecapSeason, type RecapSeasonConfig } from "./season";

const TICK_MS = 60_000;
const CONFIG_REFRESH_MS = 5 * 60_000;

export type UseRecapSeasonResult = {
  season: RecapSeason;
  config: RecapSeasonConfig;
  loading: boolean;
  now: Date;
  refresh: () => void;
};

/**
 * Resolves the recap season and refreshes it when the config changes, when the
 * app becomes visible again, and once per minute so the December 1 / February 1
 * transitions happen without a restart.
 */
export function useRecapSeason(): UseRecapSeasonResult {
  const [config, setConfig] = useState<RecapSeasonConfig>(() => readLocalRecapConfig());
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let alive = true;
    void loadRecapConfig()
      .then((loaded) => {
        if (alive) setConfig(loaded);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    const unsubscribe = subscribeRecapConfig(() => {
      setConfig(readLocalRecapConfig());
      void loadRecapConfig().then((loaded) => {
        if (alive) setConfig(loaded);
      });
    });
    const refreshConfig = () => {
      void loadRecapConfig().then((loaded) => {
        if (alive) setConfig(loaded);
      });
    };
    const interval = window.setInterval(() => setNow(new Date()), TICK_MS);
    const configInterval = window.setInterval(refreshConfig, CONFIG_REFRESH_MS);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        setNow(new Date());
        refreshConfig();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      alive = false;
      unsubscribe();
      window.clearInterval(interval);
      window.clearInterval(configInterval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const season = useMemo(
    () => resolveRecapSeason(now, config),
    [now, config],
  );

  return {
    season,
    config,
    loading,
    now,
    refresh: () => setNow(new Date()),
  };
}
