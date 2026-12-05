"use client";

import { useState, type ClipboardEvent, type FormEvent } from "react";
import { parseCalculatorDayInputs, referenceTimesForDay, savedCalculatorInputs, splitDailyPaste,
  type CalculatorDayInputs, type CalculatorInputDays } from "@/lib/forecastCalculator";
import { timeZoneLabel, type DashboardTimeZone } from "@/lib/dashboardTime";

type Props = {
  defaultDay: string;
  timeZone: DashboardTimeZone;
  dailyInputs: CalculatorInputDays;
  onSave: (times: string[], inputs: CalculatorDayInputs) => void;
};

const columnClass = "mt-1 block w-full resize-y rounded-lg border border-white/15 bg-[#0d1d2b] px-3 py-2 font-mono text-sm text-white";

function PasteColumns({ day, times, saved, zoneLabel, onSave }: {
  day: string; times: string[]; saved: ReturnType<typeof savedCalculatorInputs>; zoneLabel: string; onSave: Props["onSave"];
}) {
  const [ghiDa, setGhiDa] = useState(saved.ghiDa);
  const [pvFeedIn, setPvFeedIn] = useState(saved.pvFeedIn);
  const [error, setError] = useState("");

  function pasteBoth(event: ClipboardEvent<HTMLTextAreaElement>) {
    const columns = splitDailyPaste(event.clipboardData.getData("text"));
    if (!columns) return;
    event.preventDefault();
    setGhiDa(columns.ghiDa);
    setPvFeedIn(columns.pvFeedIn);
    setError("");
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!day) return;
    try {
      onSave(times, parseCalculatorDayInputs(ghiDa, pvFeedIn, times.length));
      setError("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The daily inputs could not be saved.");
    }
  }

  return <form className="mt-4" onSubmit={save}>
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="text-sm text-slate-300">GHI DA [W/m²]
        <textarea className={columnClass} rows={4} spellCheck={false} value={ghiDa}
          onChange={event => setGhiDa(event.target.value)} onPaste={pasteBoth}
          placeholder={`Paste ${times.length} quarter-hour or ${times.length / 4} hourly values`} />
      </label>
      <label className="text-sm text-slate-300">PV Einspeisung [MW]
        <textarea className={columnClass} rows={4} spellCheck={false} value={pvFeedIn}
          onChange={event => setPvFeedIn(event.target.value)} placeholder={`Paste ${times.length} quarter-hour values`} />
      </label>
    </div>
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <button type="submit" disabled={!day} className="rounded-lg bg-cyan-500 px-3 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50">Save daily inputs</button>
      {error ? <p role="alert" className="text-sm text-amber-200">{error}</p>
        : saved.complete && <p role="status" className="text-sm text-cyan-200">{times.length} quarter-hours saved for {day} ({zoneLabel})</p>}
    </div>
  </form>;
}

export default function CalculatorDayInputsForm({ defaultDay, dailyInputs, timeZone, onSave }: Props) {
  const [chosenDay, setChosenDay] = useState<string | null>(null);
  const day = chosenDay ?? defaultDay;
  const times = referenceTimesForDay(day, timeZone);
  const zoneLabel = timeZoneLabel(timeZone);
  return <section aria-label="Daily GHI DA and PV inputs" className="mb-6 rounded-xl border border-white/10 p-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h4 className="font-semibold">Daily GHI DA and PV inputs</h4>
        <p className="mt-1 max-w-2xl text-sm text-slate-400">Paste one value per row, starting at 00:00 ({zoneLabel}) and leaving out the header.
          You can also paste both Excel columns into GHI DA, with GHI first and PV second.</p>
        {times.length !== 96 && times.length > 0 && <p className="mt-1 text-sm text-slate-400">This clock-change day has {times.length} quarter-hours. Paste them in chronological order.</p>}
      </div>
      <label className="text-sm text-slate-300">Input date ({zoneLabel})
        <input type="date" value={day} onChange={event => setChosenDay(event.target.value)}
          className="mt-1 block rounded-lg border border-white/15 bg-[#0d1d2b] px-3 py-2 text-sm text-white [color-scheme:dark]" />
      </label>
    </div>
    <PasteColumns key={`${timeZone}:${day}`} day={day} times={times} saved={savedCalculatorInputs(dailyInputs, times)} zoneLabel={zoneLabel} onSave={onSave} />
  </section>;
}
