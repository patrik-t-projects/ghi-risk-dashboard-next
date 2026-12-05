import type { ForecastSegments, ForecastSeries } from "./forecastCsv";
import { zonedTimeOptions, type DashboardTimeZone } from "./dashboardTime";

export type CalculatorForecast = { member: string; label: string; ghi: number | null; control: boolean };
export type CalculatorModel = "icon_ch1" | "icon_ch2";
export type CalculatorDayInputs = { ghiDa: number[]; pvFeedIn: number[] };
export type CalculatorUtcInputs = { ghiDa: (number | null)[]; pvFeedIn: (number | null)[] };
export type CalculatorInputDays = Record<string, CalculatorUtcInputs>;
export type CalculatorQuarter = { ghiDa: number; factor: number | null };
export type DeltaRange = { min: number; max: number };

const QUARTERS_PER_DAY = 96;
const MINUTES_PER_QUARTER = 15;
export const PV_FACTOR_DENOMINATOR = 125;

function pasteLines(text: string): string[] {
  return text.replace(/^\uFEFF/, "").replace(/[\r\n]+$/, "").split(/\r\n|\n|\r/);
}

function pasteColumn(text: string, label: string, counts: number[]): number[] {
  const lines = pasteLines(text);
  if (!counts.includes(lines.length)) throw new Error(`${label} needs ${counts.join(" or ")} values. Found ${lines.length}.`);
  return lines.map((line, index) => {
    const value = line.trim();
    const number = Number(value.replace(",", "."));
    if (!/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)(?:e[+-]?\d+)?$/i.test(value) || !Number.isFinite(number)) {
      throw new Error(`${label} row ${index + 1} must contain a number.`);
    }
    return number;
  });
}

export function splitDailyPaste(text: string): { ghiDa: string; pvFeedIn: string } | null {
  const rows = pasteLines(text).map(line => line.split("\t"));
  if (!rows.every(row => row.length === 2)) return null;
  return { ghiDa: rows.map(row => row[0]).join("\n"), pvFeedIn: rows.map(row => row[1]).join("\n") };
}

export function parseCalculatorDayInputs(ghiDaText: string, pvText: string, quarters = QUARTERS_PER_DAY): CalculatorDayInputs {
  const hours = quarters / 4;
  const ghiDa = pasteColumn(ghiDaText, "GHI DA", [hours, quarters]);
  return {
    ghiDa: ghiDa.length === hours ? ghiDa.flatMap(value => [value, value, value, value]) : ghiDa,
    pvFeedIn: pasteColumn(pvText, "PV Einspeisung", [quarters]),
  };
}

export function isCalculatorDayInputs(value: unknown): value is CalculatorUtcInputs {
  if (!value || typeof value !== "object") return false;
  const { ghiDa, pvFeedIn } = value as Partial<CalculatorUtcInputs>;
  return [ghiDa, pvFeedIn].every(column => Array.isArray(column) && column.length === QUARTERS_PER_DAY &&
    column.every(entry => entry === null || Number.isFinite(entry)));
}

export function referenceTimesForDay(day: string, zone: DashboardTimeZone = "UTC"): string[] {
  return day ? zonedTimeOptions(day, zone) : [];
}

const utcQuarterIndex = (time: string) => (Number(time.slice(11, 13)) * 60 + Number(time.slice(14, 16))) / MINUTES_PER_QUARTER;

export function mergeCalculatorDayInputs(current: CalculatorInputDays, times: string[], inputs: CalculatorDayInputs): CalculatorInputDays {
  const next = { ...current };
  const updated = new Set<string>();
  times.forEach((time, index) => {
    const day = time.slice(0, 10);
    if (!updated.has(day)) {
      next[day] = {
        ghiDa: current[day]?.ghiDa.slice() ?? Array(QUARTERS_PER_DAY).fill(null),
        pvFeedIn: current[day]?.pvFeedIn.slice() ?? Array(QUARTERS_PER_DAY).fill(null),
      };
      updated.add(day);
    }
    const quarter = utcQuarterIndex(time);
    next[day].ghiDa[quarter] = inputs.ghiDa[index];
    next[day].pvFeedIn[quarter] = inputs.pvFeedIn[index];
  });
  return next;
}

export function savedCalculatorInputs(current: CalculatorInputDays, times: string[]): { ghiDa: string; pvFeedIn: string; complete: boolean } {
  const ghiDa: string[] = [];
  const pvFeedIn: string[] = [];
  for (const time of times) {
    const inputs = current[time.slice(0, 10)];
    const index = utcQuarterIndex(time);
    ghiDa.push(String(inputs?.ghiDa[index] ?? ""));
    pvFeedIn.push(String(inputs?.pvFeedIn[index] ?? ""));
  }
  return {
    ghiDa: ghiDa.some(Boolean) ? ghiDa.join("\n") : "",
    pvFeedIn: pvFeedIn.some(Boolean) ? pvFeedIn.join("\n") : "",
    complete: times.length > 0 && ghiDa.every(Boolean) && pvFeedIn.every(Boolean),
  };
}

export function calculatorQuarterAt(inputs: CalculatorUtcInputs | undefined, time: string): CalculatorQuarter | null {
  if (!inputs || !time) return null;
  const index = utcQuarterIndex(time);
  const ghiDa = inputs.ghiDa[index];
  const pv = inputs.pvFeedIn[index];
  if (ghiDa === null || pv === null || !Number.isFinite(ghiDa) || !Number.isFinite(pv)) return null;
  const factor = pv / ghiDa * PV_FACTOR_DENOMINATOR;
  return { ghiDa, factor: Number.isFinite(factor) ? factor : null };
}

export function calculatorHourQuarters(inputs: CalculatorUtcInputs | undefined, hour: string): (CalculatorQuarter | null)[] {
  if (!inputs || !hour) return [];
  return ["00", "15", "30", "45"].map(minute => calculatorQuarterAt(inputs, `${hour.slice(0, 13)}:${minute}:00Z`));
}

const memberIds = (model: CalculatorModel) => ["control", ...Array.from({ length: model === "icon_ch1" ? 10 : 20 }, (_, index) => `member_${index + 1}`)];

export function runTimestamp(run: string): number {
  return Date.parse(`${run.slice(0, 4)}-${run.slice(4, 6)}-${run.slice(6, 8)}T${run.slice(9, 11)}:${run.slice(11, 13)}:00Z`);
}

export function formatRun(run: string): string {
  return `${run.slice(6, 8)}.${run.slice(4, 6)}.${run.slice(0, 4)} ${Number(run.slice(9, 11))} UTC`;
}

export function measuredGhiOptions(segments: ForecastSegments): { time: string; value: number }[] {
  const values = new Map<string, number>();
  for (const segment of segments) {
    for (const row of segment.rows) if (row.measured !== null) values.set(row.time, row.measured);
  }
  return [...values].sort(([a], [b]) => a.localeCompare(b)).map(([time, value]) => ({ time, value }));
}

export function modelRunOptions(segments: ForecastSegments, model: CalculatorModel, currentTime: string, historical: boolean): string[] {
  const latestAllowed = Date.parse(currentTime);
  const runs = new Set<string>();
  for (const segment of segments) {
    for (const series of segment.series) {
      if (series.model === model && (!historical || runTimestamp(series.run) <= latestAllowed)) runs.add(series.run);
    }
  }
  return [...runs].sort((a, b) => runTimestamp(b) - runTimestamp(a));
}

export const icon2RunOptions = (segments: ForecastSegments, currentTime: string, historical: boolean) =>
  modelRunOptions(segments, "icon_ch2", currentTime, historical);

const hourStart = (time: string) => `${time.slice(0, 13)}:00:00Z`;

function seriesIndexes(segment: ForecastSegments[number], model: CalculatorModel, run: string): number[] {
  return segment.series.flatMap((series, index) => series.model === model && series.run === run ? [index] : []);
}

export function futureHourOptions(segments: ForecastSegments, model: CalculatorModel, run: string, currentTime: string): string[] {
  const current = Date.parse(currentTime);
  const hours = new Set<string>();
  for (const segment of segments) {
    const indexes = seriesIndexes(segment, model, run);
    if (!indexes.length) continue;
    for (const row of segment.rows) {
      const hour = hourStart(row.time);
      if (Date.parse(hour) > current && indexes.some(index => row.values[index] !== null)) hours.add(hour);
    }
  }
  return [...hours].sort();
}

function seriesValue(segments: ForecastSegments, model: CalculatorModel, run: string, member: string, hour: string): number | null {
  const end = Date.parse(hour) + 3600000;
  for (const segment of segments) {
    const index = segment.series.findIndex((series: ForecastSeries) =>
      series.model === model && series.run === run && series.member === member);
    if (index < 0) continue;
    for (const row of segment.rows) {
      const time = Date.parse(row.time);
      const value = row.values[index];
      if (time >= Date.parse(hour) && time < end && value !== null && value !== undefined) return value;
    }
  }
  return null;
}

export function futureGhiValues(segments: ForecastSegments, model: CalculatorModel, run: string, hour: string): CalculatorForecast[] {
  return memberIds(model).map(member => ({
    member,
    label: member === "control" ? "Control" : member.replace("member_", "Member "),
    ghi: seriesValue(segments, model, run, member, hour),
    control: member === "control",
  }));
}

function ghiAdjustment(ghi: number, quarter: CalculatorQuarter | null): number | null {
  if (!quarter || quarter.factor === null || !Number.isFinite(ghi)) return null;
  const adjustment = (quarter.factor / PV_FACTOR_DENOMINATOR) * (ghi - quarter.ghiDa);
  return Number.isFinite(adjustment) ? adjustment : null;
}

export function deltaAussp(currentDelta: number, currentGhi: number, quarter: CalculatorQuarter | null): number | null {
  const adjustment = ghiAdjustment(currentGhi, quarter);
  return Number.isFinite(currentDelta) && adjustment !== null ? currentDelta - adjustment : null;
}

export function predictedDeltaRange(baseDelta: number | null, futureGhi: number, quarters: (CalculatorQuarter | null)[]): DeltaRange | null {
  if (baseDelta === null || quarters.length !== 4) return null;
  let min = Infinity;
  let max = -Infinity;
  for (const quarter of quarters) {
    const adjustment = ghiAdjustment(futureGhi, quarter);
    if (adjustment === null) return null;
    const delta = baseDelta + adjustment;
    min = Math.min(min, delta);
    max = Math.max(max, delta);
  }
  return { min, max };
}
