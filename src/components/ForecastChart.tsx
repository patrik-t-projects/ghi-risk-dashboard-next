"use client";

import { useEffect, useRef, useState } from "react";
import type { ForecastData, ForecastSegments, StationForecast } from "@/lib/forecastCsv";
import { memberLegendIdentity, observationHoverPoints, runtimeLegendIdentity, seriesPoints, sharedGhiRange } from "@/lib/forecastHistory";
import { interpolateForecastSegments, type GhiForecastResolution } from "@/lib/ghiResolution";
import { calendarBounds, plotTime, zonedTimestamp, type DashboardTimeZone } from "@/lib/dashboardTime";
import { localHoverTimes, plotTimeAxis, watchPlotTimeAxis } from "@/lib/plotTimeAxis";
import PinnablePlotCard from "./PinnablePlotCard";

function currentUtcMinute(): string {
  const now = new Date();
  now.setUTCSeconds(0, 0);
  return now.toISOString().replace(/Z$/, "");
}

export default function ForecastChart({ data, station, model, period = "", height = 520, fillHeight = false, onPin, pinned = false,
  resolution = "hourly", timeZone = "UTC" }: {
  data: Pick<ForecastData, "series"> & { segments?: ForecastSegments }; station: StationForecast; model: "icon_ch1" | "icon_ch2"; period?: string;
  height?: number; fillHeight?: boolean; onPin?: () => void; pinned?: boolean; resolution?: GhiForecastResolution;
  timeZone?: DashboardTimeZone;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [error, setError] = useState(false);
  const [hiddenRuns, setHiddenRuns] = useState<string[]>([]);
  const [members, setMembers] = useState(false);
  const [showActual, setShowActual] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [nowMinute, setNowMinute] = useState(currentUtcMinute);
  useEffect(() => {
    const element = container.current;
    return () => { if (element) void import("plotly.js/dist/plotly-basic.min.js").then(({ default: plotly }) => plotly.purge(element)); };
  }, []);
  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | undefined;
    const update = () => setNowMinute(currentUtcMinute());
    const timeout = setTimeout(() => {
      update();
      interval = setInterval(update, 60000);
    }, 60000 - Date.now() % 60000);
    return () => { clearTimeout(timeout); if (interval) clearInterval(interval); };
  }, []);
  const runs = [...new Set(data.series.filter(s => s.model === model).map(s => s.run))].sort();
  const [periodFrom, periodTo] = period.split(":");
  const groupHistoricalRuns = Boolean(periodFrom && periodTo && periodFrom < periodTo);
  const runGroups = [...new Map(runs.map(run => {
    const identity = runtimeLegendIdentity(run, groupHistoricalRuns);
    return [identity.key, identity];
  })).values()].sort((a, b) => groupHistoricalRuns
    ? Number(a.key.slice(5)) - Number(b.key.slice(5))
    : a.key.localeCompare(b.key));
  const title = `${model === "icon_ch1" ? "ICON1" : "ICON2"} · Global horizontal irradiance`;
  const exportLegend = JSON.stringify([
    ...runGroups.map((run, index) => ({ label: run.label, color: index === runGroups.length - 1 ? "#2563eb" : "#9ca3af", checked: !hiddenRuns.includes(run.key) })),
    { label: "Members", checked: members },
    { label: "Actual GHI", color: "#16a34a", checked: showActual },
  ]);


  useEffect(() => {
    const element = container.current;
    if (!element) return;
    let disposed = false;
    let observer: ResizeObserver | undefined;
    let stopTimeAxis: (() => void) | undefined;
    let frame = 0;
    async function draw() {
      try {
        const { default: Plotly } = await import("plotly.js/dist/plotly-basic.min.js");
        if (disposed || !element) return;
        const modelRuns = [...new Set(data.series.filter(s => s.model === model).map(s => s.run))].sort();
        const modelRunGroups = [...new Map(modelRuns.map(run => {
          const identity = runtimeLegendIdentity(run, groupHistoricalRuns);
          return [identity.key, identity];
        })).values()].sort((a, b) => groupHistoricalRuns
          ? Number(a.key.slice(5)) - Number(b.key.slice(5))
          : a.key.localeCompare(b.key));
        const latestRunGroup = modelRunGroups.at(-1)?.key;
        const shownMemberLegends = new Set<string>();
        const traces: Record<string, unknown>[] = [];
        const hoverCache = new Map<string, string>();
        const localHoverPrefix = timeZone === "Europe/Zurich" ? "%{customdata}<br>" : "";
        const sourceSegments = data.segments ?? [{ series: data.series, rows: station.rows }];
        const segments = interpolateForecastSegments(sourceSegments, resolution);
        const yRange = sharedGhiRange(segments);
        data.series.forEach((series) => {
          if (series.model !== model) return;
          const runIdentity = runtimeLegendIdentity(series.run, groupHistoricalRuns);
          const latest = runIdentity.key === latestRunGroup;
          const control = series.member === "control";
          const runVisible = !hiddenRuns.includes(runIdentity.key);
          const memberIdentity = memberLegendIdentity(series, groupHistoricalRuns);
          const firstMemberLegend = !shownMemberLegends.has(memberIdentity.key);
          if (!control) shownMemberLegends.add(memberIdentity.key);
          const date = `${series.run.slice(0, 4)}-${series.run.slice(4, 6)}-${series.run.slice(6, 8)}`;
          const run = `${date} ${series.run.slice(9, 11)}:${series.run.slice(11, 13)} UTC`;
          const points = seriesPoints(segments, series.key);
          traces.push({
            type: "scatter", mode: "lines", name: control ? "Control" : memberIdentity.label,
            ...points, customdata: localHoverTimes(points.x, timeZone, hoverCache),
            connectgaps: false,
            legendgroup: groupHistoricalRuns ? (control ? `control:${runIdentity.key}` : memberIdentity.key) : series.run,
            ...(groupHistoricalRuns ? {} : { legendgrouptitle: { text: runIdentity.label } }),
            showlegend: !control && (!groupHistoricalRuns || firstMemberLegend),
            visible: control ? runVisible : runVisible && members ? true : "legendonly",
            line: { color: latest ? "#2563eb" : "#9ca3af", width: control ? 3.2 : 1.4 }, opacity: control ? 1 : 0.5,
            hovertemplate: `${localHoverPrefix}${control ? "Control" : series.member.replace("member_", "Member ")} · ${run}<br>%{y:.1f} W/m²<extra></extra>`,
          });
        });
        const actual = observationHoverPoints(segments);
        const actualTimes = localHoverTimes(actual.native.x, timeZone, hoverCache);
        traces.push({ type: "scatter", mode: "lines", name: "Actual GHI", legendgroup: "actual", showlegend: false, visible: showActual,
          ...actual.native,
          hovertext: actualTimes ? actual.native.hovertext.map((text, index) => text ? `${actualTimes[index]}<br>${text}` : "") : actual.native.hovertext,
          line: { color: "#16a34a", width: 3.2 }, connectgaps: false,
        });
        const bounds = periodFrom && periodTo ? calendarBounds(periodFrom, periodTo, timeZone) : null;
        await Plotly.react(element, traces, {
          autosize: true, height: fillHeight ? Math.max(1, element.clientHeight) : height, paper_bgcolor: "#ffffff", plot_bgcolor: "#ffffff",
          margin: { l: 62, r: 18, t: 42, b: 105 }, font: { family: "Arial, sans-serif", size: 11, color: "#334155" },
          xaxis: { ...plotTimeAxis(timeZone, bounds ? [plotTime(bounds.start), plotTime(bounds.end)] : undefined), gridcolor: "#e5e7eb", nticks: 7 },
          yaxis: { title: { text: "GHI [W/m²]" }, range: yRange, fixedrange: false, gridcolor: "#e5e7eb" },
          shapes: [{ type: "line", xref: "x", yref: "paper", x0: nowMinute, x1: nowMinute, y0: 0, y1: 1,
            line: { color: "#000000", width: 1.5 } }],
          annotations: [{ x: nowMinute, xref: "x", y: 1, yref: "paper", xanchor: "center", yanchor: "bottom", showarrow: false,
            text: `Now · ${zonedTimestamp(Date.parse(`${nowMinute}Z`), timeZone).slice(13)}`, bgcolor: "#0f172a", bordercolor: "#0f172a", borderpad: 4,
            font: { color: "#ffffff", size: 10 } }],
          hovermode: "x unified", uirevision: `${station.id}-${model}-${period}-${timeZone}`, showlegend: true,
          legend: { orientation: "h", y: -0.22, x: 0, maxheight: 58, groupclick: groupHistoricalRuns ? "togglegroup" : "toggleitem", font: { size: 9 } },
        }, { responsive: true, displaylogo: false, scrollZoom: false, toImageButtonOptions: { filename: `${station.id}-${model}-ghi`, scale: 2 } });
        if (disposed) return;
        stopTimeAxis = watchPlotTimeAxis(element, timeZone, Plotly.relayout);
        observer = new ResizeObserver(() => {
          cancelAnimationFrame(frame);
          frame = requestAnimationFrame(() => {
            if (disposed) return;
            if (fillHeight) void Plotly.relayout(element, {
              width: Math.max(1, element.clientWidth),
              height: Math.max(1, element.clientHeight),
            });
            else Plotly.Plots.resize(element);
          });
        });
        observer.observe(element);
      } catch { if (!disposed) setError(true); }
    }
    void draw();
    return () => { disposed = true; stopTimeAxis?.(); observer?.disconnect(); cancelAnimationFrame(frame); };
  }, [data, station, model, hiddenRuns, members, showActual, attempt, period, periodFrom, periodTo, groupHistoricalRuns, nowMinute, height, fillHeight, resolution, timeZone]);

  return <PinnablePlotCard tone="light" onPin={onPin} pinned={pinned}
    className={fillHeight ? "flex h-full min-h-0 flex-col" : ""}
    header={<div className="px-5 py-4"><h3 className="font-semibold">{model === "icon_ch1" ? "ICON1" : "ICON2"} <span className="ml-2 font-normal text-slate-400">Global horizontal irradiance</span></h3></div>}>
    <div className="border-b border-slate-100 px-5 py-3">
      <div className="flex max-h-28 flex-wrap items-center gap-x-4 gap-y-2 overflow-y-auto text-xs">
        {runGroups.map((run, index) => <label key={run.key} className="flex cursor-pointer items-center gap-2">
          <input type="checkbox" checked={!hiddenRuns.includes(run.key)} onChange={e => setHiddenRuns(current => e.target.checked ? current.filter(r => r !== run.key) : [...current, run.key])} />
          <span className="h-0.5 w-4" style={{ background: index === runGroups.length - 1 ? "#2563eb" : "#9ca3af" }} />{run.label}
        </label>)}
        <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" checked={members} onChange={e => setMembers(e.target.checked)} />Members</label>
        <label className="flex cursor-pointer items-center gap-2 text-green-600"><input type="checkbox" checked={showActual} onChange={e => setShowActual(e.target.checked)} /><span>━ Actual GHI</span></label>
      </div>
    </div>
    {error ? <div role="alert" className={fillHeight ? "min-h-0 flex-1 p-8" : "p-8"}>Chart could not be loaded. <button className="underline" onClick={() => { setError(false); setAttempt(a => a + 1); }}>Retry</button></div> : <div ref={container} data-export-chart data-export-station={station.id} data-export-model={model} data-export-title={title} data-export-legend={exportLegend} style={fillHeight ? undefined : { height }} className={fillHeight ? "min-h-0 w-full flex-1" : "w-full"} aria-label={`${model === "icon_ch1" ? "ICON1" : "ICON2"} forecast and measured GHI for ${station.name}`} />}
  </PinnablePlotCard>;
}
