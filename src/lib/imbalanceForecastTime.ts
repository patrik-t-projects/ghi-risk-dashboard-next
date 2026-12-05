import { localDay, zonedTimeOptions, zonedTimestamp, type DashboardTimeZone } from "./dashboardTime";

type EmbeddedDay = {
  timestamps: string[];
  series: { id: string; values: (number | null)[] }[];
};

const embeddedData = /(<script\b[^>]*\bid=["']chart-days-data["'][^>]*>)([\s\S]*?)(<\/script>)/i;
const dayPicker = /(<select\b[^>]*\bid=["']day-selector["'][^>]*>)[\s\S]*?(<\/select>)/i;

export function localizeImbalanceForecast(html: string, zone: DashboardTimeZone): string {
  if (zone === "UTC") return html;
  const match = embeddedData.exec(html);
  if (!match || !dayPicker.test(html) || !html.includes("timestamp.getUTCHours()")) return html;
  try {
    const entries = Object.values(JSON.parse(match[2]) as Record<string, EmbeddedDay>);
    const grouped = new Map<string, Map<number, Map<string, number | null>>>();
    const seriesInfo = new Map<string, EmbeddedDay["series"][number]>();
    for (const { timestamps, series } of entries) {
      for (const { values: _values, ...info } of series) seriesInfo.set(info.id, { ...info, values: [] });
      timestamps.forEach((value, index) => {
        const time = Date.parse(value);
        if (!Number.isFinite(time)) return;
        const day = localDay(time, zone);
        const rows = grouped.get(day) ?? new Map();
        rows.set(time, new Map(series.map(trace => [trace.id, trace.values[index] ?? null])));
        grouped.set(day, rows);
      });
    }
    const days = [...grouped.keys()].sort();
    if (!days.length) return html;
    const localized = Object.fromEntries(days.map(day => {
      const timestamps = zonedTimeOptions(day, zone);
      const rows = timestamps.map(time => grouped.get(day)?.get(Date.parse(time)));
      return [day, {
        timestamps,
        series: [...seriesInfo.values()].map(series => ({ ...series, values: rows.map(row => row?.get(series.id) ?? null) })),
      }];
    }));
    const json = JSON.stringify(localized).replace(/</g, "\\u003c");
    const options = days.map(day => `<option value="${day}"${day === days.at(-1) ? " selected" : ""}>${day}</option>`).join("");
    return html.replace(embeddedData, (_, opening: string, _body: string, closing: string) => opening + json + closing)
      .replace(dayPicker, (_, opening: string, closing: string) => opening + options + closing)
      .replace("Time UTC</text>", "Zurich time</text>")
      .replace("${day} · UTC", "${day} · Zurich time")
      .replace(/const hours = String\(timestamp\.getUTCHours\(\)\).*?;\s*const minutes = String\(timestamp\.getUTCMinutes\(\)\).*?;/,
        'const clock = timestamp.toLocaleTimeString("en-GB", { timeZone: "Europe/Zurich", hour: "2-digit", minute: "2-digit", timeZoneName: "short" });')
      .replace("${hours}:${minutes}", "${clock}")
      .replace("timeZone:'UTC', hour:'2-digit', minute:'2-digit', day:'2-digit', month:'short'})} UTC",
        "timeZone:'Europe/Zurich', hour:'2-digit', minute:'2-digit', day:'2-digit', month:'short', timeZoneName:'short'})}")
      .replace("let priceMinimum = Math.min(...priceValues);", "let priceMinimum = priceValues.length ? Math.min(...priceValues) : 0;")
      .replace("let priceMaximum = Math.max(...priceValues);", "let priceMaximum = priceValues.length ? Math.max(...priceValues) : 1;")
      .replace("const value = Number(series.values[index]);", "if (series.values[index] == null) return '';\n          const value = Number(series.values[index]);")
      .replace(/Generated (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) UTC/g,
        (_, date: string, time: string) => `Generated ${zonedTimestamp(Date.parse(`${date}T${time}:00Z`), zone)}`);
  } catch {
    return html;
  }
}
