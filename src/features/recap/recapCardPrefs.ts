import { useCallback, useState } from "react";
import {
  RECAP_CARD_DESIGNS,
  RECAP_CARD_UNITS,
  type RecapCardDesign,
  type RecapCardUnit,
} from "./shareCard";

export type RecapCardPrefs = {
  design: RecapCardDesign;
  unit: RecapCardUnit;
};

const STORAGE_KEY = "wavo_recap_card_prefs_v1";

const DEFAULT_PREFS: RecapCardPrefs = {
  design: "aurora",
  unit: "minutes",
};

function isDesign(value: unknown): value is RecapCardDesign {
  return (
    typeof value === "string" &&
    (RECAP_CARD_DESIGNS as readonly string[]).includes(value)
  );
}

function isUnit(value: unknown): value is RecapCardUnit {
  return (
    typeof value === "string" &&
    (RECAP_CARD_UNITS as readonly string[]).includes(value)
  );
}

export function loadRecapCardPrefs(): RecapCardPrefs {
  if (typeof localStorage === "undefined") return DEFAULT_PREFS;
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}") as {
      design?: unknown;
      unit?: unknown;
    };
    return {
      design: isDesign(parsed.design) ? parsed.design : DEFAULT_PREFS.design,
      unit: isUnit(parsed.unit) ? parsed.unit : DEFAULT_PREFS.unit,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveRecapCardPrefs(prefs: RecapCardPrefs): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* Storage can be unavailable in private mode. */
  }
}

export function useRecapCardPrefs(): [
  RecapCardPrefs,
  (patch: Partial<RecapCardPrefs>) => void,
] {
  const [prefs, setPrefs] = useState<RecapCardPrefs>(loadRecapCardPrefs);

  const update = useCallback((patch: Partial<RecapCardPrefs>) => {
    setPrefs((current) => {
      const next = { ...current, ...patch };
      saveRecapCardPrefs(next);
      return next;
    });
  }, []);

  return [prefs, update];
}
