"use client";

import { useState, type ClipboardEvent, type FormEvent } from "react";
import { parseCalculatorDayInputs, splitDailyPaste, type CalculatorDayInputs } from "@/lib/forecastCalculator";

type Props = {
  defaultDay: string;
  dailyInputs: Record<string, CalculatorDayInputs>;
  onSave: (day: string, inputs: CalculatorDayInputs) => void;
};

const columnClass = "mt-1 block w-full resize-y rounded-lg border border-white/15 bg-[#0d1d2b] px-3 py-2 font-mono text-sm text-white";

function PasteColumns({ day, saved, onSave }: { day: string; saved?: CalculatorDayInputs; onSave: Props["onSave"] }) {
  const [ghiDa, setGhiDa] = useState(() => saved?.ghiDa.join("\n") ?? "");
  const [pvFeedIn, setPvFeedIn] = useState(() => saved?.pvFeedIn.join("\n") ?? "");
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
      onSave(day, parseCalculatorDayInputs(ghiDa, pvFeedIn));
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
          placeholder="Paste 96 quarter-hour values or 24 hourly values" />
      </label>
      <label className="text-sm text-slate-300">PV Einspeisung [MW]
        <textarea className={columnClass} rows={4} spellCheck={false} value={pvFeedIn}
          onChange={event => setPvFeedIn(event.target.value)} placeholder="Paste 96 quarter-hour values" />
      </label>
    </div>
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <button type="submit" disabled={!day} className="rounded-lg bg-cyan-500 px-3 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50">Save daily inputs</button>
      {error ? <p role="alert" className="text-sm text-amber-200">{error}</p>
        : saved && <p role="status" className="text-sm text-cyan-200">96 quarter-hours saved for {day} UTC</p>}
    </div>
  </form>;
}

export default function CalculatorDayInputsForm({ defaultDay, dailyInputs, onSave }: Props) {
  const [chosenDay, setChosenDay] = useState<string | null>(null);
  const day = chosenDay ?? defaultDay;
  return <section aria-label="Daily GHI DA and PV inputs" className="mb-6 rounded-xl border border-white/10 p-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h4 className="font-semibold">Daily GHI DA and PV inputs</h4>
        <p className="mt-1 max-w-2xl text-sm text-slate-400">Paste one value per row, starting at 00:00 UTC and leaving out the header.
          You can also paste both Excel columns into GHI DA, with GHI first and PV second.</p>
      </div>
      <label className="text-sm text-slate-300">Input date (UTC)
        <input type="date" value={day} onChange={event => setChosenDay(event.target.value)}
          className="mt-1 block rounded-lg border border-white/15 bg-[#0d1d2b] px-3 py-2 text-sm text-white [color-scheme:dark]" />
      </label>
    </div>
    <PasteColumns key={day} day={day} saved={dailyInputs[day]} onSave={onSave} />
  </section>;
}
