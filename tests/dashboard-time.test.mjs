import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { compileTimeModule, dashboardTime as time } from './helpers/dashboard-time.mjs';

const calculator = compileTimeModule('src/lib/forecastCalculator.ts', { './dashboardTime': time });
const chart = compileTimeModule('src/lib/plotTimeAxis.ts', { './dashboardTime': time });
const embedded = compileTimeModule('src/lib/imbalanceForecastTime.ts', { './dashboardTime': time });
const zurich = 'Europe/Zurich';

test('selected calendar days use the actual Zurich midnights and DST duration', () => {
  for (const [day, start, end, count] of [
    ['2026-01-01', '2025-12-31T23:00:00Z', '2026-01-01T23:00:00Z', 96],
    ['2026-03-29', '2026-03-28T23:00:00Z', '2026-03-29T22:00:00Z', 92],
    ['2026-10-25', '2026-10-24T22:00:00Z', '2026-10-25T23:00:00Z', 100],
  ]) {
    const bounds = time.calendarBounds(day, day, zurich);
    assert.equal(time.utcIso(bounds.start), start);
    assert.equal(time.utcIso(bounds.end), end);
    assert.equal(time.zonedTimeOptions(day, zurich).length, count);
    assert.equal(time.zonedTimeOptions(day, 'UTC').length, 96);
  }
});

test('repeated Zurich hours have separate plot positions, hover labels, and CSV offsets', () => {
  const repeats = ['2026-10-25T00:15:00Z', '2026-10-25T01:15:00Z'];
  assert.deepEqual(repeats.map(value => time.offsetTimestamp(value, zurich)), ['2026-10-25T02:15:00+02:00', '2026-10-25T02:15:00+01:00']);
  const plot = chart.plotTimeAxis(zurich, ['2026-10-25T00:00:00', '2026-10-25T01:30:00']);
  assert.ok(plot.ticktext.some(label => label.includes('02:00 CEST')));
  assert.ok(plot.ticktext.some(label => label.includes('02:00 CET')));
  assert.deepEqual(Array.from(chart.localHoverTimes(repeats, zurich)), ['2026-10-25 · 02:15 CEST', '2026-10-25 · 02:15 CET']);
});

test('local calculator pastes preserve both occurrences of the autumn hour and restore by instant', () => {
  const day = '2026-10-25';
  const times = calculator.referenceTimesForDay(day, zurich);
  const pv = Array.from({ length: times.length }, (_, index) => index);
  const pasted = calculator.parseCalculatorDayInputs(Array(25).fill(500).join('\n'), pv.join('\n'), times.length);
  const saved = calculator.mergeCalculatorDayInputs({}, times, pasted);
  assert.ok(calculator.savedCalculatorInputs(saved, times).complete);
  const first = calculator.calculatorQuarterAt(saved[day], '2026-10-25T00:15:00Z');
  const second = calculator.calculatorQuarterAt(saved[day], '2026-10-25T01:15:00Z');
  assert.equal(first.factor, 2.25);
  assert.equal(second.factor, 3.25);
  const spring = calculator.referenceTimesForDay('2026-03-29', zurich);
  assert.equal(calculator.parseCalculatorDayInputs(Array(23).fill(500).join('\n'), Array(92).fill(1).join('\n'), spring.length).ghiDa.length, 92);
});

test('embedded imbalance forecast regroups supplied UTC data into Zurich days', () => {
  const original = fs.readFileSync('dashboard-html/imbalance_dashboard.html', 'utf8');
  const html = embedded.localizeImbalanceForecast(original, zurich);
  assert.match(html, /Zurich time<\/text>/);
  assert.match(html, /timeZone:'Europe\/Zurich'/);
  const data = JSON.parse(/id="chart-days-data"[^>]*>([\s\S]*?)<\/script>/.exec(html)[1]);
  const day = data['2026-07-02'];
  assert.equal(day.timestamps[0], '2026-07-01T22:00:00Z');
  assert.equal(day.timestamps.at(-1), '2026-07-02T21:45:00Z');
  assert.equal(day.series[0].values.length, 96);
  assert.equal(embedded.localizeImbalanceForecast(original, 'UTC'), original);
});
