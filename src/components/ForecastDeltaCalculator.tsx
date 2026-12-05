"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchForecast } from "@/lib/forecastClient";
import { combineStationDays } from "@/lib/forecastHistory";
import { calculatorHourQuarters, calculatorQuarterAt, deltaAussp, formatRun, futureGhiValues, futureHourOptions,
  measuredGhiOptions, modelRunOptions, predictedDeltaRange, referenceTimesForDay,
  type CalculatorDayInputs, type CalculatorForecast, type CalculatorInputDays, type CalculatorModel, type CalculatorQuarter, type DeltaRange } from "@/lib/forecastCalculator";
import type { StationForecastResponse, StationSummary } from "@/lib/forecastCsv";
import type { CalculatorSettings } from "@/lib/ghiCalculatorSession";
import { localDay, timeZoneLabel, wallTime, zoneAbbreviation, zonedTimestamp, type DashboardTimeZone } from "@/lib/dashboardTime";
import CalculatorDayInputsForm from "./CalculatorDayInputsForm";

type CalculatorData = ReturnType<typeof combineStationDays>;
type CalculatedRow = CalculatorForecast & { text: string; value: number | null; delta: DeltaRange | null };

const numberValue = (value: string) => value.trim() === "" ? Number.NaN : Number(value);

function NumericInput({ label, value, onChange, placeholder, unit }: {
  label: string; value: string; onChange: (value: string) => void; placeholder?: string; unit?: string;
}) {
  return <label className="text-xs text-slate-400">{label}
    <div className="mt-1 flex overflow-hidden rounded-lg border border-white/15 bg-[#0d1d2b] focus-within:border-cyan-400/50">
      <input type="number" step="any" value={value} placeholder={placeholder} onChange={event => onChange(event.target.value)}
        className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm text-white outline-none placeholder:text-slate-600" />
      {unit && <span className="flex items-center border-l border-white/10 px-2 text-[10px] text-slate-500">{unit}</span>}
    </div>
  </label>;
}

function ModelResults({ model, runs, activeRun, onRunChange, hours, activeHour, onHourChange, quarters, rows, onRowChange, timeZone }: {
  model: CalculatorModel;
  runs: string[];
  activeRun: string;
  onRunChange: (value: string) => void;
  hours: string[];
  activeHour: string;
  onHourChange: (value: string) => void;
  quarters: (CalculatorQuarter | null)[];
  rows: CalculatedRow[];
  onRowChange: (member: string, value: string) => void;
  timeZone: DashboardTimeZone;
}) {
  const [editingMember, setEditingMember] = useState<string | null>(null);
  const icon1 = model === "icon_ch1";
  const name = icon1 ? "ICON1" : "ICON2";
  const halfHour = quarters[2];
  return <section className={`overflow-hidden rounded-2xl border ${icon1 ? "border-amber-300/20" : "border-cyan-300/20"}`} aria-label={`${name} calculation results`}>
    <div className={`p-4 ${icon1 ? "bg-amber-300/[0.05]" : "bg-cyan-300/[0.05]"}`}>
      <div className="mb-4 flex items-center justify-between gap-3"><div><h4 className={`font-semibold ${icon1 ? "text-amber-100" : "text-cyan-100"}`}>{name}</h4>
        <p className="mt-1 text-xs text-slate-500">Control + {icon1 ? "10" : "20"} ensemble members</p></div>
        <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide ${icon1 ? "bg-amber-300/10 text-amber-200" : "bg-cyan-300/10 text-cyan-200"}`}>{name}</span></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-slate-400">{name} model run
          <select value={activeRun} onChange={event => onRunChange(event.target.value)} disabled={!runs.length}
            className="mt-1 block w-full rounded-lg border border-white/15 bg-[#0d1d2b] px-3 py-2 text-sm text-white disabled:opacity-50">
            {!runs.length && <option value="">No eligible {name} run</option>}
            {runs.map(run => <option key={run} value={run}>{formatRun(run)}{run === runs[0] ? " · latest" : ""}</option>)}
          </select>
        </label>
        <label className="text-xs text-slate-400">Future hour
          <select value={activeHour} onChange={event => onHourChange(event.target.value)} disabled={!hours.length}
            className="mt-1 block w-full rounded-lg border border-white/15 bg-[#0d1d2b] px-3 py-2 text-sm text-white disabled:opacity-50">
            {!hours.length && <option value="">No future hour in selected data</option>}
            {hours.map(hour => <option key={hour} value={hour}>{zonedTimestamp(Date.parse(hour), timeZone)}</option>)}
          </select>
        </label>
      </div>
      {activeHour && <div className="mt-3 text-sm text-slate-300">
        <span className="text-slate-400">At {zonedTimestamp(Date.parse(activeHour) + 1800000, timeZone).slice(13)}</span>
        <span className="ml-3">GHI DA {halfHour ? `${halfHour.ghiDa} W/m²` : "—"}</span>
        <span className="ml-3">Factor {halfHour?.factor?.toFixed(3) ?? "—"}</span>
        {quarters.every(quarter => quarter === null) && <p className="mt-1 text-xs text-slate-400">Save daily inputs for {localDay(Date.parse(activeHour), timeZone)} ({timeZoneLabel(timeZone)}) to calculate the range.</p>}
        {quarters.some(quarter => quarter?.factor == null) && <p className="mt-1 text-xs text-slate-400">The range requires a factor in all four quarters. A zero GHI DA gives no factor.</p>}
      </div>}
    </div>
    <div className="max-h-[34rem] overflow-auto border-t border-white/10">
      <table className="w-full min-w-[620px] text-left text-sm">
        <thead className="sticky top-0 z-10 bg-[#122635] text-xs uppercase tracking-wide text-slate-400"><tr>
          <th className="px-4 py-3">Series</th><th className="px-4 py-3">Future GHI [W/m²]</th><th className="px-4 py-3 text-right">Predicted Delta range [MW]</th>
        </tr></thead>
        <tbody className="divide-y divide-white/5">{rows.map(row => <tr key={row.member} className={row.control ? (icon1 ? "bg-amber-300/[0.05]" : "bg-cyan-400/[0.06]") : "hover:bg-white/[0.025]"}>
          <td className="px-4 py-2.5 font-medium text-slate-200">{row.label}{row.control && <span className={`ml-2 rounded px-2 py-0.5 text-[10px] font-semibold uppercase ${icon1 ? "bg-amber-300/15 text-amber-200" : "bg-cyan-400/15 text-cyan-200"}`}>Control</span>}</td>
          <td className="px-4 py-2.5"><input type="number" step="any"
            value={editingMember === row.member ? row.text : row.value?.toFixed(2) ?? ""}
            onChange={event => {
              setEditingMember(row.member);
              onRowChange(row.member, event.target.value);
            }}
            onBlur={() => setEditingMember(null)}
            aria-label={`${name} ${row.label} future GHI`} className="w-36 rounded border border-white/10 bg-[#0d1d2b] px-2 py-1.5 text-white outline-none focus:border-cyan-400/50" /></td>
          <td className="px-4 py-2.5 text-right tabular-nums text-slate-200">{row.delta === null ? "—" : `${row.delta.min.toFixed(2)} to ${row.delta.max.toFixed(2)}`}</td>
        </tr>)}</tbody>
      </table>
      {!rows.length && <p className="p-6 text-center text-sm text-slate-500">Choose a timestamp, model run and future hour to populate the {name} calculation.</p>}
    </div>
  </section>;
}

export default function ForecastDeltaCalculator({ stations, mode, from, to, refreshToken, settings, onSettingsChange, dailyInputs, onSaveDay,
  timeZone = "UTC" }: {
  stations: StationSummary[];
  mode: "today" | "history";
  from: string;
  to: string;
  refreshToken: number;
  settings: CalculatorSettings;
  onSettingsChange: (settings: CalculatorSettings) => void;
  dailyInputs: CalculatorInputDays;
  onSaveDay: (times: string[], inputs: CalculatorDayInputs) => void;
  timeZone?: DashboardTimeZone;
}) {
  const [loaded, setLoaded] = useState<{ key: string; data: CalculatorData } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const { stationId, currentTime, icon1Run, icon2Run, icon1Hour, icon2Hour, currentDelta, currentGhiEdits, futureEdits } = settings;
  function updateSetting<K extends keyof CalculatorSettings>(key: K, value: CalculatorSettings[K]) {
    onSettingsChange({ ...settings, [key]: value });
  }
  const activeStationId = stations.some(station => station.id === stationId)
    ? stationId : stations.find(station => station.id === "CHZ")?.id ?? stations[0]?.id ?? "";
  const requestKey = `${activeStationId}:${mode}:${from}:${to}`;
  const data = loaded?.key === requestKey ? loaded.data : null;

  useEffect(() => {
    if (!activeStationId) return;
    const controller = new AbortController();
    let pending = false;
    async function load() {
      if (pending || document.hidden) return;
      pending = true; setLoading(true); setError("");
      try {
        const params: Record<string, string> = { view: mode, station: activeStationId };
        if (mode === "history") Object.assign(params, { from, to });
        const result = await fetchForecast<StationForecastResponse>(params, controller.signal);
        if (!controller.signal.aborted) setLoaded({ key: requestKey, data: combineStationDays(result.segments) });
      } catch (caught) {
        if (!controller.signal.aborted) { setLoaded(null); setError(caught instanceof Error ? caught.message : "Could not load calculator data."); }
      } finally {
        pending = false;
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    const interval = mode === "today" ? setInterval(load, 60000) : undefined;
    if (mode === "today") document.addEventListener("visibilitychange", load);
    return () => {
      controller.abort();
      if (interval) clearInterval(interval);
      document.removeEventListener("visibilitychange", load);
    };
  }, [activeStationId, mode, from, to, requestKey, refreshToken, retry, timeZone]);

  const measurements = useMemo(() => data ? measuredGhiOptions(data.segments) : [], [data]);
  const measuredByTime = useMemo(() => new Map(measurements.map(({ time, value }) => [time, value])), [measurements]);
  const defaultTime = (mode === "today" ? measurements.at(-1)?.time : measurements[0]?.time) ?? "";
  const zoneLabel = timeZoneLabel(timeZone);
  const selectedDay = Number.isFinite(Date.parse(currentTime)) ? localDay(Date.parse(currentTime), timeZone) : "";
  const referenceDay = selectedDay >= from && selectedDay <= to ? selectedDay : defaultTime ? localDay(Date.parse(defaultTime), timeZone) : from;
  const referenceOptions = useMemo(() => referenceTimesForDay(referenceDay, timeZone), [referenceDay, timeZone]);
  const activeCurrentTime = referenceOptions.includes(currentTime) ? currentTime
    : referenceOptions.includes(defaultTime) ? defaultTime : referenceOptions[0] ?? "";
  const currentEditKey = `${requestKey}:${activeCurrentTime}`;
  const automaticCurrentGhi = measuredByTime.get(activeCurrentTime);
  const currentGhiText = currentGhiEdits[currentEditKey] ?? String(automaticCurrentGhi ?? "");
  const referenceQuarter = calculatorQuarterAt(dailyInputs[activeCurrentTime.slice(0, 10)], activeCurrentTime);
  const baseDelta = deltaAussp(numberValue(currentDelta), numberValue(currentGhiText), referenceQuarter);
  const icon1Runs = useMemo(() => data && activeCurrentTime ? modelRunOptions(data.segments, "icon_ch1", activeCurrentTime, mode === "history") : [],
    [data, activeCurrentTime, mode]);
  const icon2Runs = useMemo(() => data && activeCurrentTime ? modelRunOptions(data.segments, "icon_ch2", activeCurrentTime, mode === "history") : [],
    [data, activeCurrentTime, mode]);
  const activeIcon1Run = icon1Runs.includes(icon1Run) ? icon1Run : icon1Runs[0] ?? "";
  const activeIcon2Run = icon2Runs.includes(icon2Run) ? icon2Run : icon2Runs[0] ?? "";
  const icon1Hours = useMemo(() => data && activeIcon1Run && activeCurrentTime
    ? futureHourOptions(data.segments, "icon_ch1", activeIcon1Run, activeCurrentTime) : [], [data, activeIcon1Run, activeCurrentTime]);
  const icon2Hours = useMemo(() => data && activeIcon2Run && activeCurrentTime
    ? futureHourOptions(data.segments, "icon_ch2", activeIcon2Run, activeCurrentTime) : [], [data, activeIcon2Run, activeCurrentTime]);
  const activeIcon1Hour = icon1Hours.includes(icon1Hour) ? icon1Hour : icon1Hours[0] ?? "";
  const activeIcon2Hour = icon2Hours.includes(icon2Hour) ? icon2Hour : icon2Hours[0] ?? "";
  function modelResults(model: CalculatorModel, run: string, hour: string) {
    const key = `${requestKey}:${activeCurrentTime}:${model}:${run}:${hour}`;
    const forecasts = data && run && hour ? futureGhiValues(data.segments, model, run, hour) : [];
    const quarters = calculatorHourQuarters(dailyInputs[hour.slice(0, 10)], hour);
    const rows = forecasts.map(forecast => {
      const text = futureEdits[key]?.[forecast.member] ?? (forecast.ghi === null ? "" : String(forecast.ghi));
      const ghi = numberValue(text);
      return { ...forecast, text, value: Number.isFinite(ghi) ? ghi : null,
        delta: predictedDeltaRange(baseDelta, ghi, quarters) };
    }).sort((left, right) => (right.value ?? -Infinity) - (left.value ?? -Infinity));
    return { key, quarters, rows };
  }
  const icon1 = modelResults("icon_ch1", activeIcon1Run, activeIcon1Hour);
  const icon2 = modelResults("icon_ch2", activeIcon2Run, activeIcon2Hour);
  const updateFuture = (key: string, member: string, value: string) => updateSetting("futureEdits", {
    ...futureEdits,
    [key]: { ...futureEdits[key], [member]: value },
  });

  return <section className="rounded-2xl border border-white/10 bg-white/[0.025] p-4 sm:p-6" aria-label="GHI Delta calculator">
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div><p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-cyan-400">GHI sensitivity</p>
        <h3 className="mt-1 text-xl font-semibold">Calculator</h3>
        <p className="mt-2 max-w-3xl text-sm text-slate-400">Calculate Delta Aussp. from measured GHI, then compare separate ICON1 and ICON2 control and ensemble results.</p></div>
      {loading && <span role="status" className="text-xs text-slate-400">Loading station data…</span>}
    </div>
    {error && <div role="alert" className="mb-5 rounded-xl border border-amber-300/25 p-4 text-sm text-amber-100">{error}<button type="button" className="ml-4 underline" onClick={() => setRetry(value => value + 1)}>Retry</button></div>}
    <CalculatorDayInputsForm defaultDay={referenceDay} dailyInputs={dailyInputs} timeZone={timeZone} onSave={onSaveDay} />
    <div className={from === to ? "grid gap-4 md:grid-cols-2" : "grid gap-4 md:grid-cols-3"}>
      <label className="text-xs text-slate-400">Station
        <select value={activeStationId} onChange={event => updateSetting("stationId", event.target.value)} className="mt-1 block w-full rounded-lg border border-white/15 bg-[#0d1d2b] px-3 py-2 text-sm text-white">
          {stations.map(station => <option key={station.id} value={station.id}>{station.id}{station.name !== station.id ? ` · ${station.name}` : ""}</option>)}
        </select>
      </label>
      {from !== to && <label className="text-xs text-slate-400">Reference date ({zoneLabel})
        <input type="date" value={referenceDay} min={from} max={to}
          onChange={event => {
            const day = event.target.value;
            if (day >= from && day <= to) updateSetting("currentTime", referenceTimesForDay(day, timeZone)[0] ?? "");
          }}
          className="mt-1 block w-full rounded-lg border border-white/15 bg-[#0d1d2b] px-3 py-2 text-sm text-white [color-scheme:dark]" />
      </label>}
      <label className="text-xs text-slate-400">Reference time ({zoneLabel})
        <select value={activeCurrentTime} onChange={event => updateSetting("currentTime", event.target.value)}
          className="mt-1 block w-full rounded-lg border border-white/15 bg-[#0d1d2b] px-3 py-2 text-sm text-white">
          {referenceOptions.map(time => {
            const instant = Date.parse(time);
            const label = timeZone === "UTC" ? time.slice(11, 16) : `${wallTime(instant, timeZone).slice(11, 16)} ${zoneAbbreviation(instant, timeZone)}`;
            return <option key={time} value={time}>{label}{measuredByTime.has(time) ? "" : " · manual GHI"}</option>;
          })}
        </select>
      </label>
    </div>
    <fieldset className="mt-6 min-w-0">
      <legend className="mb-2 text-sm font-medium text-slate-300">Reference time inputs</legend>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <NumericInput label="Current Delta" value={currentDelta} onChange={value => updateSetting("currentDelta", value)} unit="MW" placeholder="Enter value" />
        <NumericInput label="Current GHI" value={currentGhiText}
          onChange={value => updateSetting("currentGhiEdits", { ...currentGhiEdits, [currentEditKey]: value })}
          unit="W/m²" placeholder={automaticCurrentGhi === undefined ? "Enter manually" : undefined} />
        <dl className="grid grid-cols-2 gap-4 sm:col-span-2">
          <div>
            <dt className="text-xs text-slate-400">GHI DA current</dt>
            <dd className="mt-2 text-sm">{referenceQuarter ? `${referenceQuarter.ghiDa} W/m²` : "—"}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-400">Reference factor</dt>
            <dd className="mt-2 text-sm">{referenceQuarter?.factor?.toFixed(2) ?? "—"}</dd>
          </div>
        </dl>
      </div>
      {referenceQuarter?.factor === null && <p className="mt-2 text-sm text-amber-200">The reference factor is unavailable at zero GHI DA.</p>}
    </fieldset>
    <div className="mt-6 grid gap-3 lg:grid-cols-2">
      <div className="rounded-xl border border-white/10 bg-[#0d1d2b]/70 p-4"><p className="text-xs text-slate-500">Delta Aussp.</p>
        <p className="mt-1 text-2xl font-semibold text-cyan-200">{baseDelta === null ? "—" : `${baseDelta.toFixed(2)} MW`}</p>
        <p className="mt-2 text-xs text-slate-500">Current Delta − (Reference factor / 125) × (Current GHI − GHI DA current)</p></div>
      <div className="rounded-xl border border-white/10 bg-[#0d1d2b]/70 p-4"><p className="text-xs text-slate-500">Future calculation</p>
        <p className="mt-2 text-sm text-slate-300">Delta Aussp. + (Quarter-hour factor / 125) × (Future GHI − Quarter-hour GHI DA)</p>
        <p className="mt-2 text-xs text-slate-500">Each range uses all four quarters of the selected hour. Future GHI is editable per row.</p></div>
    </div>
    <div className="mt-6 grid items-start gap-5 xl:grid-cols-2">
      <ModelResults model="icon_ch1" timeZone={timeZone} runs={icon1Runs} activeRun={activeIcon1Run} onRunChange={value => updateSetting("icon1Run", value)}
        hours={icon1Hours} activeHour={activeIcon1Hour} onHourChange={value => updateSetting("icon1Hour", value)} quarters={icon1.quarters} rows={icon1.rows}
        onRowChange={(member, value) => updateFuture(icon1.key, member, value)} />
      <ModelResults model="icon_ch2" timeZone={timeZone} runs={icon2Runs} activeRun={activeIcon2Run} onRunChange={value => updateSetting("icon2Run", value)}
        hours={icon2Hours} activeHour={activeIcon2Hour} onHourChange={value => updateSetting("icon2Hour", value)} quarters={icon2.quarters} rows={icon2.rows}
        onRowChange={(member, value) => updateFuture(icon2.key, member, value)} />
    </div>
  </section>;
}
