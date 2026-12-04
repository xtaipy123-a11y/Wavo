import {
  endOfZonedDay,
  getZonedParts,
  resolveTimeZone,
  startOfZonedDay,
  zonedDayDiff,
} from "@/shared/utils/timezone";

/**
 * Wavo Recap season resolution.
 *
 * Default schedule (local timezone):
 *   launch: December 1, 00:00
 *   end:    January 31, 23:59
 *
 * A season launched in December 2026 reports on 2026 and stays available
 * through January 2027. Administrators can override the dates, reporting year,
 * copy and publication state through the recap configuration.
 */

export type RecapPhase = "before" | "active" | "ended";

export type RecapSeasonConfig = {
  /** IANA timezone, for example "Europe/Berlin". */
  timeZone?: string;
  /** Inclusive first day of the season, YYYY-MM-DD. */
  launchDate?: string;
  /** Inclusive last day of the season, YYYY-MM-DD. */
  endDate?: string;
  /** Reporting year override. Defaults to the completed listening year. */
  reportingYear?: number;
  headline?: string;
  subtitle?: string;
  ctaLabel?: string;
  badgeLabel?: string;
  artworkUrl?: string;
  accentFrom?: string;
  accentVia?: string;
  accentTo?: string;
  /** Banner visibility. Defaults to true. */
  visible?: boolean;
  /** Publication gate. Unpublished recaps cannot be opened. */
  published?: boolean;
  /** Optional countdown announcement shortly before launch. */
  countdownEnabled?: boolean;
  countdownDays?: number;
  updatedAt?: string;
};

export type RecapSeason = {
  phase: RecapPhase;
  reportingYear: number;
  start: Date;
  end: Date;
  timeZone: string;
  isActive: boolean;
  isVisible: boolean;
  isPublished: boolean;
  /** True only while the season is active and the recap is published/visible. */
  canAccess: boolean;
  /** Days until launch when the phase is "before", otherwise null. */
  daysUntilLaunch: number | null;
  /** True when a pre-launch countdown should be rendered. */
  showCountdown: boolean;
  /** Resolved copy with sensible defaults applied. */
  copy: {
    headline: string;
    subtitle: string;
    ctaLabel: string;
    badgeLabel: string;
    accentFrom: string;
    accentVia: string;
    accentTo: string;
    artworkUrl?: string;
  };
  config: RecapSeasonConfig;
};

type DateParts = { year: number; month: number; day: number };

export const DEFAULT_RECAP_ACCENTS = {
  from: "#ff2d6f",
  via: "#8b5cf6",
  to: "#22d3ee",
} as const;

export const DEFAULT_RECAP_COPY = {
  headline: "YOUR WAVO RECAP IS HERE",
  subtitle: "Your year. Your music. Your memories.",
  ctaLabel: "DISCOVER YOUR RECAP",
  badgeLabel: "RECAP",
} as const;

const DEFAULT_COUNTDOWN_DAYS = 7;

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function parseDate(value: string | undefined): DateParts | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function defaultDatesForYear(year: number, timeZone: string): { start: Date; end: Date } {
  return {
    start: startOfZonedDay(year, 12, 1, timeZone),
    end: endOfZonedDay(year + 1, 1, 31, timeZone),
  };
}

function inferReportingYear(
  launch: DateParts | null,
  end: DateParts | null,
): number {
  if (launch && end) {
    // A season that ends in January or February reports on the previous year,
    // even when an administrator moved the launch into January.
    if (end.month <= 2) return end.year - 1;
    return launch.year;
  }
  if (launch) {
    // Launching late in the year reports on that year. Launching in the first
    // half of the year is treated as the tail of the previous reporting year.
    return launch.month >= 7 ? launch.year : launch.year - 1;
  }
  if (end) {
    return end.month <= 2 ? end.year - 1 : end.year;
  }
  return new Date().getFullYear();
}

type Candidate = { year: number; start: Date; end: Date };

function buildCandidates(
  now: Date,
  config: RecapSeasonConfig,
  timeZone: string,
): Candidate[] {
  const launch = parseDate(config.launchDate);
  const end = parseDate(config.endDate);
  const explicitYear =
    Number.isInteger(config.reportingYear) && Number(config.reportingYear) > 1900
      ? Number(config.reportingYear)
      : undefined;

  if (launch && end) {
    const year = explicitYear ?? inferReportingYear(launch, end);
    return [
      {
        year,
        start: startOfZonedDay(launch.year, launch.month, launch.day, timeZone),
        end: endOfZonedDay(end.year, end.month, end.day, timeZone),
      },
    ];
  }

  if (launch) {
    const year = explicitYear ?? inferReportingYear(launch, end);
    const defaults = defaultDatesForYear(year, timeZone);
    return [
      {
        year,
        start: startOfZonedDay(launch.year, launch.month, launch.day, timeZone),
        end: defaults.end,
      },
    ];
  }

  if (end) {
    const year = explicitYear ?? inferReportingYear(launch, end);
    const defaults = defaultDatesForYear(year, timeZone);
    return [
      {
        year,
        start: defaults.start,
        end: endOfZonedDay(end.year, end.month, end.day, timeZone),
      },
    ];
  }

  if (explicitYear !== undefined) {
    return [{ year: explicitYear, ...defaultDatesForYear(explicitYear, timeZone) }];
  }

  const nowParts = getZonedParts(now, timeZone);
  return [nowParts.year, nowParts.year - 1, nowParts.year + 1].map((year) => ({
    year,
    ...defaultDatesForYear(year, timeZone),
  }));
}

function resolveCandidate(now: Date, candidates: Candidate[]): {
  candidate: Candidate;
  phase: RecapPhase;
} {
  const active = candidates.find(
    (candidate) => now >= candidate.start && now <= candidate.end,
  );
  if (active) return { candidate: active, phase: "active" };

  const upcoming = candidates
    .filter((candidate) => candidate.start > now)
    .sort((a, b) => a.start.getTime() - b.start.getTime())[0];
  const past = candidates
    .filter((candidate) => candidate.end < now)
    .sort((a, b) => b.end.getTime() - a.end.getTime())[0];

  if (upcoming && past) {
    const untilUpcoming = upcoming.start.getTime() - now.getTime();
    const sincePast = now.getTime() - past.end.getTime();
    return untilUpcoming <= sincePast
      ? { candidate: upcoming, phase: "before" }
      : { candidate: past, phase: "ended" };
  }
  if (upcoming) return { candidate: upcoming, phase: "before" };
  if (past) return { candidate: past, phase: "ended" };

  // Should be unreachable with at least one candidate.
  return { candidate: candidates[0], phase: "before" };
}

export function resolveRecapSeason(
  now: Date = new Date(),
  config: RecapSeasonConfig = {},
  fallbackTimeZone?: string,
): RecapSeason {
  const timeZone = resolveTimeZone(config.timeZone, fallbackTimeZone);
  const candidates = buildCandidates(now, config, timeZone);
  const { candidate, phase } = resolveCandidate(now, candidates);

  const isVisible = config.visible !== false;
  const isPublished = config.published !== false;
  const isActive = phase === "active";
  const daysUntilLaunch =
    phase === "before"
      ? Math.max(0, zonedDayDiff(now, candidate.start, timeZone))
      : null;
  const countdownDays =
    Number.isFinite(config.countdownDays) && Number(config.countdownDays) > 0
      ? Math.floor(Number(config.countdownDays))
      : DEFAULT_COUNTDOWN_DAYS;
  const showCountdown =
    phase === "before" &&
    config.countdownEnabled === true &&
    isVisible &&
    isPublished &&
    daysUntilLaunch !== null &&
    daysUntilLaunch <= countdownDays;

  return {
    phase,
    reportingYear: candidate.year,
    start: candidate.start,
    end: candidate.end,
    timeZone,
    isActive,
    isVisible,
    isPublished,
    canAccess: isActive && isVisible && isPublished,
    daysUntilLaunch,
    showCountdown,
    copy: {
      headline: config.headline?.trim() || DEFAULT_RECAP_COPY.headline,
      subtitle: config.subtitle?.trim() || DEFAULT_RECAP_COPY.subtitle,
      ctaLabel: config.ctaLabel?.trim() || DEFAULT_RECAP_COPY.ctaLabel,
      badgeLabel:
        config.badgeLabel?.trim() || `${candidate.year} ${DEFAULT_RECAP_COPY.badgeLabel}`,
      accentFrom: config.accentFrom?.trim() || DEFAULT_RECAP_ACCENTS.from,
      accentVia: config.accentVia?.trim() || DEFAULT_RECAP_ACCENTS.via,
      accentTo: config.accentTo?.trim() || DEFAULT_RECAP_ACCENTS.to,
      artworkUrl: config.artworkUrl?.trim() || undefined,
    },
    config,
  };
}

/** Returns the default season dates for a reporting year. */
export function defaultRecapSeasonDates(
  year: number,
  timeZone?: string,
): { start: Date; end: Date } {
  return defaultDatesForYear(year, resolveTimeZone(timeZone));
}

export function formatRecapDateRange(season: RecapSeason, locale = "en"): string {
  const formatter = new Intl.DateTimeFormat(locale, {
    timeZone: season.timeZone,
    year: "numeric",
    month: "short",
    day: "numeric",
  });
  return `${formatter.format(season.start)} – ${formatter.format(season.end)}`;
}

export function recapDateInputValue(date: Date, timeZone: string): string {
  const parts = getZonedParts(date, timeZone);
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`;
}
