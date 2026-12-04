import { useEffect, useMemo, useState } from "react";
import type { RecapSnapshot } from "./recapData";
import {
  computeListeningAge,
  readCachedTrackYears,
  resolveTrackYears,
  type ListeningAgeResult,
} from "./recapListeningAge";

export type RecapListeningAgeState =
  | { status: "loading"; result: null }
  | { status: "ready"; result: ListeningAgeResult }
  | { status: "unavailable"; result: null };

/**
 * Resolves the listener's "musical age". Cached years are used instantly; the
 * remaining top tracks are resolved in the background so the chapter can show
 * a loading state instead of blocking the whole recap.
 */
export function useRecapListeningAge(
  snapshot: RecapSnapshot,
): RecapListeningAgeState {
  const tracks = snapshot.stats.topTracks;
  const referenceYear = snapshot.year;
  const hasPlays = snapshot.stats.plays > 0;

  const cachedResult = useMemo(
    () =>
      hasPlays
        ? computeListeningAge(
            tracks,
            readCachedTrackYears(tracks),
            referenceYear,
          )
        : null,
    [hasPlays, referenceYear, tracks],
  );

  const [state, setState] = useState<RecapListeningAgeState>(() =>
    cachedResult
      ? { status: "ready", result: cachedResult }
      : { status: hasPlays ? "loading" : "unavailable", result: null },
  );

  useEffect(() => {
    if (!hasPlays || tracks.length === 0) {
      setState({ status: "unavailable", result: null });
      return;
    }

    let alive = true;
    if (cachedResult) {
      setState({ status: "ready", result: cachedResult });
    } else {
      setState({ status: "loading", result: null });
    }

    void resolveTrackYears(tracks).then((years) => {
      if (!alive) return;
      const result = computeListeningAge(tracks, years, referenceYear);
      setState(
        result
          ? { status: "ready", result }
          : { status: "unavailable", result: null },
      );
    }).catch(() => {
      if (alive) setState({ status: "unavailable", result: null });
    });

    return () => {
      alive = false;
    };
  }, [cachedResult, hasPlays, referenceYear, tracks]);

  return state;
}
