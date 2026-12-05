"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ControlAreaBalanceRow } from "@/lib/controlAreaBalanceCsv";
import { balanceAxisRanges, linkedBalanceAxisRange } from "@/lib/controlAreaBalanceAxes";
import { calendarBounds, plotTime, zonedTimestamp, type DashboardTimeZone } from "@/lib/dashboardTime";
import { localHoverTimes, plotTimeAxis, watchPlotTimeAxis } from "@/lib/plotTimeAxis";
import PinnablePlotCard from "./PinnablePlotCard";

type VerticalAxis = "yaxis" | "yaxis2";
type RelayoutListener = (update: Record<string, unknown>) => void;
type BalancePlot = HTMLDivElement & {
  layout?: Partial<Record<VerticalAxis, { range?: [number, number] }>>;
  on(event: "plotly_relayout", listener: RelayoutListener): void;
  removeListener(event: "plotly_relayout", listener: RelayoutListener): void;
};

const QUARTER_HOUR_MS = 15 * 60 * 1000;
const HALF_INTERVAL_MS = QUARTER_HOUR_MS / 2;

function currentUtcMinute(): string {
  const now = new Date();
  now.setUTCSeconds(0, 0);
  return now.toISOString().replace(/Z$/, "");
}

export default function ControlAreaBalanceChart({ rows, from, to, height = 590, fillHeight = false, onPin, pinned = false, timeZone = "UTC" }: {
  rows: ControlAreaBalanceRow[]; from: string; to: string; height?: number; fillHeight?: boolean; onPin?: () => void; pinned?: boolean;
  timeZone?: DashboardTimeZone;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [error, setError] = useState(false);
  const [nowMinute, setNowMinute] = useState(currentUtcMinute);
  const plotTimes = useMemo(() => rows.map(row => row.time.replace(/Z$/, "")), [rows]);
  const yRanges = useMemo(() => balanceAxisRanges(rows), [rows]);
  const period = `${from}-${to}`;
  const xRange = useMemo<[string, string]>(() => {
    const { start, end } = calendarBounds(from, to, timeZone);
    return [plotTime(start - HALF_INTERVAL_MS), plotTime(end - HALF_INTERVAL_MS)];
  }, [from, to, timeZone]);
  const localTimes = useMemo(() => localHoverTimes(plotTimes, timeZone), [plotTimes, timeZone]);

  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | undefined;
    const update = () => setNowMinute(currentUtcMinute());
    const timeout = setTimeout(() => {
      update();
      interval = setInterval(update, 60000);
    }, 60000 - Date.now() % 60000);
    return () => { clearTimeout(timeout); if (interval) clearInterval(interval); };
  }, []);

  useEffect(() => {
    const element = container.current as BalancePlot | null;
    if (!element) return;
    let disposed = false;
    let observer: ResizeObserver | undefined;
    let syncVerticalAxes: RelayoutListener | undefined;
    let stopTimeAxis: (() => void) | undefined;
    let frame = 0;
    async function draw() {
      try {
        const { default: Plotly } = await import("plotly.js/dist/plotly-basic.min.js");
        if (disposed || !element) return;
        const verticalRevision = `${period}:${yRanges.imbalance}:${yRanges.aep}`;
        const hoverPrefix = localTimes ? "%{customdata}<br>" : "";
        await Plotly.react(element, [
          { type: "bar", name: "Imbalance", x: plotTimes, customdata: localTimes, y: rows.map(row => row.imbalance),
            width: QUARTER_HOUR_MS, marker: { color: "#94a3b8" }, opacity: 0.82,
            hovertemplate: `${hoverPrefix}Imbalance: %{y:.2f} MW<extra></extra>` },
          { type: "scatter", mode: "lines", name: "AEP", x: plotTimes, customdata: localTimes, y: rows.map(row => row.aep),
            yaxis: "y2", line: { color: "#2563eb", width: 2.8 }, connectgaps: false,
            hovertemplate: `${hoverPrefix}AEP: %{y:.2f} EUR/MWh<extra></extra>` },
        ], {
          autosize: true, height: fillHeight ? Math.max(1, element.clientHeight) : height, paper_bgcolor: "#ffffff", plot_bgcolor: "#ffffff", bargap: 0.06,
          margin: { l: 72, r: 72, t: 48, b: 72 }, font: { family: "Arial, sans-serif", size: 12, color: "#334155" },
          xaxis: { ...plotTimeAxis(timeZone, xRange),
            hoverformat: "%d.%m.%Y, %H:%M UTC", gridcolor: "#e5e7eb", rangeslider: { visible: false },
            showspikes: true, spikemode: "across", spikesnap: "cursor", spikedash: "dot", spikecolor: "#475569", spikethickness: 1 },
          yaxis: { title: { text: "Imbalance [MW]" }, range: [...yRanges.imbalance], uirevision: verticalRevision,
            zeroline: true, zerolinecolor: "#64748b", gridcolor: "#e5e7eb" },
          yaxis2: { title: { text: "AEP [EUR/MWh]" }, range: [...yRanges.aep], uirevision: verticalRevision,
            overlaying: "y", side: "right", showgrid: false, zeroline: false },
          shapes: [{ type: "line", xref: "x", yref: "paper", x0: nowMinute, x1: nowMinute, y0: 0, y1: 1,
            line: { color: "#000000", width: 1.5 } }],
          annotations: [{ x: nowMinute, xref: "x", y: 1, yref: "paper", xanchor: "center", yanchor: "bottom", showarrow: false,
            text: `Now · ${zonedTimestamp(Date.parse(`${nowMinute}Z`), timeZone).slice(13)}`, bgcolor: "#0f172a", bordercolor: "#0f172a", borderpad: 4,
            font: { color: "#ffffff", size: 10 } }],
          hovermode: "x unified", hoverdistance: -1, spikedistance: -1, hoverlabel: { align: "left" },
          showlegend: true, legend: { orientation: "h", x: 0, y: 1.08 },
          uirevision: `${period}:${timeZone}`,
        }, { responsive: true, displaylogo: false, scrollZoom: true, toImageButtonOptions: { filename: `ch-imbalance-aep-${period}`, scale: 2 } });
        if (disposed) return;
        stopTimeAxis = watchPlotTimeAxis(element, timeZone, Plotly.relayout);
        const originalRanges = { yaxis: yRanges.imbalance, yaxis2: yRanges.aep };
        let syncing = false;
        syncVerticalAxes = update => {
          if (disposed || syncing) return;
          const changed = (axis: VerticalAxis) => [`${axis}.range`, `${axis}.range[0]`, `${axis}.range[1]`]
            .some(key => key in update);
          let aligned: Record<string, unknown>;
          if (update["yaxis.autorange"] === true || update["yaxis2.autorange"] === true) {
            aligned = { "yaxis.range": [...originalRanges.yaxis], "yaxis2.range": [...originalRanges.yaxis2],
              "yaxis.autorange": false, "yaxis2.autorange": false };
          } else {
            const source = changed("yaxis") ? "yaxis" : changed("yaxis2") ? "yaxis2" : null;
            if (!source) return;
            const target = source === "yaxis" ? "yaxis2" : "yaxis";
            const sourceRange = element.layout?.[source]?.range;
            const targetRange = element.layout?.[target]?.range;
            if (!sourceRange?.every(Number.isFinite) || !targetRange?.every(Number.isFinite)) return;
            const range = linkedBalanceAxisRange(sourceRange, originalRanges[source], originalRanges[target]);
            if (range.every((bound, index) => Math.abs(bound - targetRange[index]) <= Math.max(1, Math.abs(bound)) * 1e-10)) return;
            aligned = { [`${target}.range`]: range };
          }
          syncing = true;
          void Plotly.relayout(element, aligned).catch(() => undefined).finally(() => { syncing = false; });
        };
        element.on("plotly_relayout", syncVerticalAxes);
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
    return () => {
      disposed = true; observer?.disconnect(); cancelAnimationFrame(frame);
      stopTimeAxis?.();
      if (syncVerticalAxes) element.removeListener("plotly_relayout", syncVerticalAxes);
    };
  }, [rows, period, plotTimes, xRange, yRanges, height, fillHeight, nowMinute, timeZone, localTimes]);

  if (error) return <div role="alert" className="rounded-xl border border-amber-300/20 p-8 text-amber-100">The imbalance chart could not be rendered.</div>;
  return <PinnablePlotCard tone="light" onPin={onPin} pinned={pinned} className={fillHeight ? "flex h-full min-h-0 flex-col" : ""}>
    <div ref={container} data-control-area-balance-chart style={fillHeight ? undefined : { height }} className={fillHeight ? "min-h-0 w-full flex-1" : "w-full"} aria-label="Swiss control-area imbalance and AEP chart" />
  </PinnablePlotCard>;
}
