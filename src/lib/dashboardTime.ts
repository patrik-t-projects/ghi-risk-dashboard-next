export type DashboardTimeZone = "UTC" | "Europe/Zurich";
export type TimeBounds = { start: number; end: number };
export const DAY_MS = 86400000;
export const QUARTER_MS = 900000;

export function normalizeDashboardTimeZone(value: unknown): DashboardTimeZone {
  return value === "Europe/Zurich" ? value : "UTC";
}

const zurichClock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Zurich", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});
const zurichName = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Zurich", timeZoneName: "short" });

export const utcIso = (instant: number) => new Date(instant).toISOString().replace(".000Z", "Z");
export const plotTime = (instant: number) => utcIso(instant).replace(/Z$/, "");
export const timeZoneLabel = (zone: DashboardTimeZone) => zone === "UTC" ? "UTC" : "Zurich time";

export function wallTime(instant: number, zone: DashboardTimeZone) {
  return zone === "UTC" ? plotTime(instant).slice(0, 19) : zurichClock.format(instant).replace(" ", "T");
}

export function localDay(instant: number, zone: DashboardTimeZone) {
  return wallTime(instant, zone).slice(0, 10);
}

export function addCalendarDays(day: string, days: number) {
  return utcIso(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).slice(0, 10);
}

function midnight(day: string, zone: DashboardTimeZone) {
  const utc = Date.parse(`${day}T00:00:00Z`);
  if (zone === "UTC") return utc;
  // Zurich transitions take place after midnight. The offset at noon UTC on
  // the preceding date is the offset in effect at this local midnight.
  const probe = utc - DAY_MS / 2;
  const offset = Date.parse(`${wallTime(probe, zone)}Z`) - probe;
  return utc - offset;
}

export function calendarBounds(from: string, to: string, zone: DashboardTimeZone): TimeBounds {
  const next = addCalendarDays(to, 1);
  return { start: midnight(from, zone), end: midnight(next, zone) };
}

export function zoneAbbreviation(instant: number, zone: DashboardTimeZone) {
  return zone === "UTC" ? "UTC" : zurichName.formatToParts(instant).find(part => part.type === "timeZoneName")?.value ?? "Zurich";
}

export function zonedTimestamp(instant: number, zone: DashboardTimeZone) {
  const time = wallTime(instant, zone);
  return `${time.slice(0, 10)} · ${time.slice(11, 16)} ${zoneAbbreviation(instant, zone)}`;
}

export function offsetTimestamp(value: string, zone: DashboardTimeZone) {
  if (zone === "UTC") return value;
  const instant = Date.parse(value);
  const wall = wallTime(instant, zone);
  const offsetMinutes = (Date.parse(`${wall}Z`) - instant) / 60000;
  const absolute = Math.abs(offsetMinutes);
  const two = (number: number) => String(number).padStart(2, "0");
  return `${wall}${offsetMinutes < 0 ? "-" : "+"}${two(Math.floor(absolute / 60))}:${two(absolute % 60)}`;
}

export function zonedTimeOptions(day: string, zone: DashboardTimeZone) {
  const { start, end } = calendarBounds(day, day, zone);
  const times: string[] = [];
  for (let instant = start; instant < end; instant += QUARTER_MS) times.push(utcIso(instant));
  return times;
}
