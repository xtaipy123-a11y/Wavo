import { describe, expect, it } from "vitest";
import { defaultRecapSeasonDates, resolveRecapSeason } from "./season";

const at = (iso: string) => new Date(iso);

describe("Wavo Recap season", () => {
  it("starts on December 1 at 00:00 local time", () => {
    const before = resolveRecapSeason(at("2026-11-30T23:59:59.999Z"), {
      timeZone: "UTC",
    });
    const launch = resolveRecapSeason(at("2026-12-01T00:00:00.000Z"), {
      timeZone: "UTC",
    });

    expect(before.phase).toBe("before");
    expect(before.reportingYear).toBe(2026);
    expect(launch.phase).toBe("active");
    expect(launch.reportingYear).toBe(2026);
    expect(launch.canAccess).toBe(true);
    expect(launch.start.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(launch.end.toISOString()).toBe("2027-01-31T23:59:59.999Z");
  });

  it("reports on the launch year throughout January", () => {
    const newYear = resolveRecapSeason(at("2027-01-01T00:00:00.000Z"), {
      timeZone: "UTC",
    });
    const lastDay = resolveRecapSeason(at("2027-01-31T23:59:59.999Z"), {
      timeZone: "UTC",
    });

    expect(newYear.phase).toBe("active");
    expect(newYear.reportingYear).toBe(2026);
    expect(lastDay.phase).toBe("active");
    expect(lastDay.reportingYear).toBe(2026);
  });

  it("ends on February 1 and hides access", () => {
    const ended = resolveRecapSeason(at("2027-02-01T00:00:00.000Z"), {
      timeZone: "UTC",
    });

    expect(ended.phase).toBe("ended");
    expect(ended.reportingYear).toBe(2026);
    expect(ended.canAccess).toBe(false);
  });

  it("honours the user's timezone for the launch boundary", () => {
    const before = resolveRecapSeason(at("2026-11-30T22:59:59.999Z"), {
      timeZone: "Europe/Berlin",
    });
    const launch = resolveRecapSeason(at("2026-11-30T23:00:00.000Z"), {
      timeZone: "Europe/Berlin",
    });

    expect(before.phase).toBe("before");
    expect(launch.phase).toBe("active");
    expect(launch.start.toISOString()).toBe("2026-11-30T23:00:00.000Z");
  });

  it("never publishes next year's incomplete data on January 1", () => {
    const season = resolveRecapSeason(at("2027-01-01T09:00:00.000Z"), {
      timeZone: "UTC",
    });
    expect(season.reportingYear).toBe(2026);
    expect(season.end.getUTCFullYear()).toBe(2027);
  });

  it("supports administrator date and reporting-year overrides", () => {
    const season = resolveRecapSeason(at("2026-06-15T12:00:00.000Z"), {
      timeZone: "UTC",
      launchDate: "2026-06-01",
      endDate: "2026-06-30",
      reportingYear: 2025,
    });

    expect(season.phase).toBe("active");
    expect(season.reportingYear).toBe(2025);
    expect(season.start.toISOString()).toBe("2026-06-01T00:00:00.000Z");
    expect(season.end.toISOString()).toBe("2026-06-30T23:59:59.999Z");
  });

  it("infers the previous year when an override ends in January", () => {
    const season = resolveRecapSeason(at("2027-01-10T12:00:00.000Z"), {
      timeZone: "UTC",
      launchDate: "2026-12-15",
      endDate: "2027-01-15",
    });

    expect(season.phase).toBe("active");
    expect(season.reportingYear).toBe(2026);
  });

  it("blocks access to unpublished recaps", () => {
    const season = resolveRecapSeason(at("2026-12-10T12:00:00.000Z"), {
      timeZone: "UTC",
      published: false,
    });

    expect(season.phase).toBe("active");
    expect(season.isPublished).toBe(false);
    expect(season.canAccess).toBe(false);
  });

  it("shows a countdown only shortly before launch when enabled", () => {
    const config = {
      timeZone: "UTC",
      launchDate: "2026-12-01",
      endDate: "2027-01-31",
      countdownEnabled: true,
      countdownDays: 7,
    };
    const early = resolveRecapSeason(at("2026-11-01T12:00:00.000Z"), config);
    const soon = resolveRecapSeason(at("2026-11-28T12:00:00.000Z"), config);

    expect(early.showCountdown).toBe(false);
    expect(soon.showCountdown).toBe(true);
    expect(soon.daysUntilLaunch).toBe(3);
  });

  it("exposes default dates for a reporting year", () => {
    const { start, end } = defaultRecapSeasonDates(2026, "UTC");
    expect(start.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(end.toISOString()).toBe("2027-01-31T23:59:59.999Z");
  });
});
