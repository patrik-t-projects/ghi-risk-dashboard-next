import { DAY_MS, plotTime, timeZoneLabel, wallTime, zoneAbbreviation, zonedTimestamp, type DashboardTimeZone } from "./dashboardTime";

type PlotRange = [string | number, string | number];
type PlotRelayout = (event: Record<string, unknown>) => void;
type PlotWithTimeAxis = HTMLElement & {
  _fullLayout?: { xaxis?: { range?: PlotRange } };
  on(event: "plotly_relayout", listener: PlotRelayout): void;
  removeListener(event: "plotly_relayout", listener: PlotRelayout): void;
};

const steps = [1, 5, 15, 30, 60, 120, 180, 240, 360, 720, 1440, 2880, 10080, 20160, 43200, 86400];
const tickDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Europe/Zurich" });
const instant = (time: string | number) => typeof time === "number" ? time : Date.parse(time.replace(" ", "T") + (/[Z+-]\d*:?\d*$/.test(time.slice(10)) ? "" : "Z"));

function zurichTicks(range: PlotRange) {
  const [start, end] = range.map(instant).sort((a, b) => a - b);
  const tickvals: string[] = [];
  const ticktext: string[] = [];
  if (!Number.isFinite(start) || !Number.isFinite(end)) return { tickvals, ticktext };
  const desired = (end - start) / 6;
  const step = (steps.find(minutes => minutes * 60000 >= desired) ?? 86400) * 60000;
  const hours = (wallTime(start, "Europe/Zurich").slice(11, 13));
  const offset = (Number(hours) - new Date(start).getUTCHours()) * 3600000;
  const phase = step >= DAY_MS ? ((offset % DAY_MS) + DAY_MS) % DAY_MS : offset;
  for (let time = Math.ceil((start + phase) / step) * step - phase; time <= end; time += step) {
    tickvals.push(plotTime(time));
    ticktext.push(`${tickDate.format(time)}<br>${wallTime(time, "Europe/Zurich").slice(11, 16)} ${zoneAbbreviation(time, "Europe/Zurich")}`);
  }
  return { tickvals, ticktext };
}

export function plotTimeAxis(zone: DashboardTimeZone, range?: PlotRange) {
  return {
    title: { text: `Datetime (${timeZoneLabel(zone)})` }, type: "date",
    ...(range && { range }),
    ...(zone === "UTC" ? { tickformat: "%d %b<br>%H:%M", unifiedhovertitle: { text: "%{x|%d %b<br>%H:%M UTC}" } }
      : { tickmode: "array", ...(range && zurichTicks(range)), unifiedhovertitle: { text: " " } }),
  };
}

export function localHoverTimes(times: string[], zone: DashboardTimeZone, cache = new Map<string, string>()) {
  if (zone === "UTC") return undefined;
  return times.map(time => {
    const cached = cache.get(time);
    if (cached) return cached;
    const label = zonedTimestamp(instant(time), zone);
    cache.set(time, label);
    return label;
  });
}

export function watchPlotTimeAxis(element: HTMLElement, zone: DashboardTimeZone,
  relayout: (element: HTMLElement, update: Record<string, unknown>) => Promise<unknown>) {
  if (zone === "UTC") return;
  const plot = element as PlotWithTimeAxis;
  const update: PlotRelayout = event => {
    if (!Object.keys(event).some(key => /^xaxis\.(?:range(?:\[[01]\])?|autorange)$/.test(key))) return;
    const range = plot._fullLayout?.xaxis?.range;
    if (!range) return;
    const { tickvals, ticktext } = zurichTicks(range);
    void relayout(element, { "xaxis.tickvals": tickvals, "xaxis.ticktext": ticktext }).catch(() => undefined);
  };
  plot.on("plotly_relayout", update);
  update({ "xaxis.range": true });
  return () => plot.removeListener("plotly_relayout", update);
}
