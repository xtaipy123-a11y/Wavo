import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatNumber,
  formatRecapMetric,
  recapShareCaption,
} from "./shareCard";
import type { RecapSnapshot } from "./recapData";
import { loadRecapCardPrefs, saveRecapCardPrefs } from "./recapCardPrefs";

function createStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, value),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("formatRecapMetric", () => {
  it("keeps minutes whole", () => {
    expect(formatRecapMetric(80_000, "minutes", "en")).toBe("80,000");
  });

  it("converts minutes into hours", () => {
    expect(formatRecapMetric(80_000, "hours", "en")).toBe("1,333");
  });

  it("converts minutes into days and weeks", () => {
    expect(formatRecapMetric(80_000, "days", "en")).toBe("55.6");
    expect(formatRecapMetric(80_000, "weeks", "en")).toBe("7.9");
  });

  it("uses locale number formatting", () => {
    expect(formatRecapMetric(80_000, "minutes", "de")).toBe("80.000");
    expect(formatNumber(1_234.6, "de")).toBe("1.235");
  });

  it("keeps one decimal for small non-minute values", () => {
    expect(formatRecapMetric(90, "hours", "en")).toBe("1.5");
  });
});

describe("recapShareCaption", () => {
  const snapshot = {
    shareCard: {
      headline: "My Wavo Recap 2026",
      caption: "stored caption",
    },
  } as unknown as RecapSnapshot;

  it("uses the stored caption when none is passed", () => {
    expect(recapShareCaption(snapshot)).toBe(
      "My Wavo Recap 2026\nstored caption\n#WavoRecap",
    );
  });

  it("uses a freshly generated caption when passed", () => {
    expect(recapShareCaption(snapshot, "2,000 hours of music")).toBe(
      "My Wavo Recap 2026\n2,000 hours of music\n#WavoRecap",
    );
  });
});

describe("recap card preferences", () => {
  it("falls back to defaults when storage is empty", () => {
    vi.stubGlobal("localStorage", createStorage());
    expect(loadRecapCardPrefs()).toEqual({ design: "aurora", unit: "minutes" });
  });

  it("round-trips persisted design and unit", () => {
    const storage = createStorage();
    vi.stubGlobal("localStorage", storage);
    saveRecapCardPrefs({ design: "pulse", unit: "weeks" });
    expect(loadRecapCardPrefs()).toEqual({ design: "pulse", unit: "weeks" });
  });

  it("ignores invalid persisted values", () => {
    const storage = createStorage();
    storage.setItem(
      "wavo_recap_card_prefs_v1",
      JSON.stringify({ design: "nope", unit: "months" }),
    );
    vi.stubGlobal("localStorage", storage);
    expect(loadRecapCardPrefs()).toEqual({ design: "aurora", unit: "minutes" });
  });
});
