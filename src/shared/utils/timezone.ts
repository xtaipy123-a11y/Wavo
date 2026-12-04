/**
 * Small, dependency-free timezone helpers used by seasonal features such as
 * Wavo Recap. They deliberately avoid relying on the host's local timezone so
 * the same instant resolves to the same calendar day for every user.
 */

export type ZonedDateParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  const cached = formatterCache.get(timeZone);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    calendar: "gregory",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  formatterCache.set(timeZone, formatter);
  return formatter;
}

export function isValidTimeZone(timeZone: string | null | undefined): boolean {
  if (!timeZone) return false;
  try {
    formatterFor(timeZone).format(new Date());
    return true;
  } catch {
    return false;
  }
}

/** Uses the supplied zone when valid, then the runtime zone, then UTC. */
export function resolveTimeZone(
  preferred?: string | null,
  fallback?: string | null,
): string {
  if (isValidTimeZone(preferred)) return preferred as string;
  if (isValidTimeZone(fallback)) return fallback as string;
  try {
    const runtime = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (isValidTimeZone(runtime)) return runtime;
  } catch {
    /* Intl can be unavailable in very old runtimes. */
  }
  return "UTC";
}

export function getZonedParts(
  date: Date | number,
  timeZone: string,
): ZonedDateParts {
  const value = date instanceof Date ? date : new Date(date);
  const parts = formatterFor(resolveTimeZone(timeZone)).formatToParts(value);
  const result: ZonedDateParts = {
    year: 1970,
    month: 1,
    day: 1,
    hour: 0,
    minute: 0,
    second: 0,
  };
  for (const part of parts) {
    if (part.type === "year") result.year = Number(part.value);
    else if (part.type === "month") result.month = Number(part.value);
    else if (part.type === "day") result.day = Number(part.value);
    else if (part.type === "hour") result.hour = Number(part.value) % 24;
    else if (part.type === "minute") result.minute = Number(part.value);
    else if (part.type === "second") result.second = Number(part.value);
  }
  return result;
}

/**
 * Returns how far ahead the wall clock in `timeZone` is from UTC, in
 * milliseconds, at the given instant.
 */
export function getTimeZoneOffsetMs(date: Date, timeZone: string): number {
  const parts = getZonedParts(date, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return asUtc - (date.getTime() - date.getMilliseconds());
}

/**
 * Converts a wall-clock date/time in a named timezone to the matching UTC
 * instant. The second offset pass handles DST boundaries.
 */
export function zonedDateTimeToUtc(
  parts: ZonedDateParts & { millisecond?: number },
  timeZone: string,
): Date {
  const zone = resolveTimeZone(timeZone);
  const wallClock = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
    parts.millisecond ?? 0,
  );
  const firstOffset = getTimeZoneOffsetMs(new Date(wallClock), zone);
  let timestamp = wallClock - firstOffset;
  const secondOffset = getTimeZoneOffsetMs(new Date(timestamp), zone);
  if (secondOffset !== firstOffset) timestamp = wallClock - secondOffset;
  return new Date(timestamp);
}

export function startOfZonedDay(
  year: number,
  month: number,
  day: number,
  timeZone: string,
): Date {
  return zonedDateTimeToUtc(
    { year, month, day, hour: 0, minute: 0, second: 0, millisecond: 0 },
    timeZone,
  );
}

export function endOfZonedDay(
  year: number,
  month: number,
  day: number,
  timeZone: string,
): Date {
  return zonedDateTimeToUtc(
    { year, month, day, hour: 23, minute: 59, second: 59, millisecond: 999 },
    timeZone,
  );
}

export function getZonedDateKey(
  date: Date | number | string,
  timeZone: string,
): string {
  const value =
    typeof date === "string" ? new Date(date) : date instanceof Date ? date : new Date(date);
  if (Number.isNaN(value.getTime())) return "";
  const parts = getZonedParts(value, timeZone);
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

export function getZonedMonthIndex(
  date: Date | number | string,
  timeZone: string,
): number {
  const value =
    typeof date === "string" ? new Date(date) : date instanceof Date ? date : new Date(date);
  if (Number.isNaN(value.getTime())) return 0;
  return getZonedParts(value, timeZone).month - 1;
}

export function zonedDayDiff(from: Date, to: Date, timeZone: string): number {
  const fromParts = getZonedParts(from, timeZone);
  const toParts = getZonedParts(to, timeZone);
  const fromUtc = Date.UTC(fromParts.year, fromParts.month - 1, fromParts.day);
  const toUtc = Date.UTC(toParts.year, toParts.month - 1, toParts.day);
  return Math.round((toUtc - fromUtc) / 86_400_000);
}
