import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { dashboardTime } from './helpers/dashboard-time.mjs';

const context = { exports: {}, require: name => {
  if (name === './dashboardTime') return dashboardTime;
  throw Error(`Unexpected dependency: ${name}`);
} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/forecastCalculator.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, context);
const calculator = context.exports;

const run06 = '20261011T060000Z';
const run12 = '20261011T120000Z';
const series = [
  { key: 'i1c6', model: 'icon_ch1', run: run06, member: 'control' },
  { key: 'i1m6', model: 'icon_ch1', run: run06, member: 'member_1' },
  { key: 'c6', model: 'icon_ch2', run: run06, member: 'control' },
  { key: 'm6', model: 'icon_ch2', run: run06, member: 'member_1' },
  { key: 'c12', model: 'icon_ch2', run: run12, member: 'control' },
];
const segments = [{ series, rows: [
  { time: '2026-10-11T07:15:00Z', measured: 500, values: [560, 570, 580, 590, null] },
  { time: '2026-10-11T08:00:00Z', measured: null, values: [575, 585, 600, 610, null] },
  { time: '2026-10-11T08:15:00Z', measured: null, values: [575, 585, 600, 610, null] },
  { time: '2026-10-11T08:30:00Z', measured: null, values: [575, 585, 600, 610, null] },
  { time: '2026-10-11T08:45:00Z', measured: null, values: [575, 585, 600, 610, null] },
] }];

test('calculator derives measured timestamps and historical run eligibility', () => {
  const measured = calculator.measuredGhiOptions(segments);
  assert.equal(measured.length, 1);
  assert.equal(measured[0].time, '2026-10-11T07:15:00Z');
  assert.equal(measured[0].value, 500);
  assert.deepEqual(Array.from(calculator.icon2RunOptions(segments, '2026-10-11T07:15:00Z', true)), [run06]);
  assert.deepEqual(Array.from(calculator.icon2RunOptions(segments, '2026-10-11T07:15:00Z', false)), [run12, run06]);
  assert.deepEqual(Array.from(calculator.modelRunOptions(segments, 'icon_ch1', '2026-10-11T07:15:00Z', true)), [run06]);
});

test('calculator keeps ICON1 and ICON2 member values separate for the selected future hour', () => {
  assert.deepEqual(Array.from(calculator.futureHourOptions(segments, 'icon_ch2', run06, '2026-10-11T07:15:00Z')), ['2026-10-11T08:00:00Z']);
  const values = calculator.futureGhiValues(segments, 'icon_ch2', run06, '2026-10-11T08:00:00Z');
  assert.equal(values.length, 21);
  assert.equal(values[0].member, 'control');
  assert.equal(values[0].ghi, 600);
  assert.equal(values[1].member, 'member_1');
  assert.equal(values[1].ghi, 610);
  assert.equal(values[20].member, 'member_20');
  assert.equal(values[20].ghi, null);
  const icon1 = calculator.futureGhiValues(segments, 'icon_ch1', run06, '2026-10-11T08:00:00Z');
  assert.equal(icon1.length, 11);
  assert.equal(icon1[0].ghi, 575);
  assert.equal(icon1[1].ghi, 585);
  assert.equal(icon1[10].member, 'member_10');
});

const ghiColumn = Array(96).fill(500);
const pvColumn = Array(96).fill(20);
ghiColumn[29] = 400;
pvColumn.splice(32, 4, 10, 50, 20, 40);
const dayInputs = calculator.parseCalculatorDayInputs(ghiColumn.join('\n'), pvColumn.join('\n'));

test('pasted daily inputs accept 96 values, or expand 24 hourly GHI values into quarters', () => {
  const pasted = calculator.splitDailyPaste(ghiColumn.map((ghi, index) => `${ghi}\t${pvColumn[index]},5`).join('\r\n') + '\r\n');
  const quarterHourly = calculator.parseCalculatorDayInputs(pasted.ghiDa, pasted.pvFeedIn);
  assert.equal(quarterHourly.ghiDa.length, 96);
  assert.equal(quarterHourly.ghiDa[29], 400);
  assert.equal(quarterHourly.pvFeedIn[33], 50.5);
  const hourly = Array.from({ length: 24 }, (_, index) => index * 10);
  const expanded = calculator.parseCalculatorDayInputs(hourly.join('\n'), pvColumn.join('\n'));
  assert.deepEqual(Array.from(expanded.ghiDa.slice(32, 36)), [80, 80, 80, 80]);
  assert.throws(() => calculator.parseCalculatorDayInputs(hourly.join('\n'), pvColumn.slice(1).join('\n')), /needs 96 values/);
  assert.throws(() => calculator.parseCalculatorDayInputs(['', ...ghiColumn.slice(1)].join('\n'), pvColumn.join('\n')), /row 1 must contain a number/);
});

test('calculator uses the exact reference quarter and all four future factors for the Delta range', () => {
  const reference = calculator.calculatorQuarterAt(dayInputs, '2026-10-11T07:15:00Z');
  assert.equal(reference.factor, 6.25);
  assert.equal(reference.ghiDa, 400);
  const base = calculator.deltaAussp(100, 500, reference);
  assert.equal(base, 95);
  const quarters = calculator.calculatorHourQuarters(dayInputs, '2026-10-11T08:00:00Z');
  assert.deepEqual(Array.from(quarters, quarter => quarter.factor), [2.5, 12.5, 5, 10]);
  assert.deepEqual({ ...calculator.predictedDeltaRange(base, 600, quarters) }, { min: 97, max: 105 });
  assert.deepEqual({ ...calculator.predictedDeltaRange(base, 575, quarters) }, { min: 96.5, max: 102.5 });
  assert.deepEqual({ ...calculator.predictedDeltaRange(base, 450, quarters) }, { min: 90, max: 94 });

  const withZeroGhi = { ...dayInputs, ghiDa: dayInputs.ghiDa.map((value, index) => index === 32 ? 0 : value) };
  const incompleteHour = calculator.calculatorHourQuarters(withZeroGhi, '2026-10-11T08:00:00Z');
  assert.equal(incompleteHour[0].factor, null);
  assert.equal(calculator.predictedDeltaRange(base, 600, incompleteHour), null);
  assert.equal(calculator.predictedDeltaRange(base, 600, []), null);
  assert.equal(calculator.deltaAussp(100, NaN, reference), null);
});

test('calculator renders a manual reference time and both model ranges with their :30 factors', () => {
  const require = createRequire(import.meta.url);
  const day = '2026-10-11';
  const currentTime = `${day}T07:30:00Z`;
  const requestKey = `CHZ:history:${day}:${day}`;
  let injectLoadedData = true;
  const componentContext = { exports: {}, require: name => {
    if (name === 'react') return { ...React, useState(initial) {
      if (injectLoadedData) {
        injectLoadedData = false;
        return React.useState({ key: requestKey, data: { segments } });
      }
      return React.useState(initial);
    } };
    if (name === 'react/jsx-runtime') return require(name);
    if (name === '@/lib/forecastCalculator') return calculator;
    if (name === '@/lib/dashboardTime') return dashboardTime;
    if (name === '@/lib/forecastClient' || name === '@/lib/forecastHistory') return {};
    if (name === './CalculatorDayInputsForm') return { default: () => null };
    throw Error(`Unexpected dependency: ${name}`);
  } };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/components/ForecastDeltaCalculator.tsx', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, componentContext);
  const html = renderToStaticMarkup(React.createElement(componentContext.exports.default, {
    stations: [{ id: 'CHZ', name: 'Cham' }], mode: 'history', from: day, to: day, refreshToken: 0,
    settings: { stationId: 'CHZ', currentTime, currentDelta: '100',
      futureEdits: { [`${requestKey}:${currentTime}:icon_ch1:${run06}:${day}T08:00:00Z`]: { member_1: '585.1267' } },
      currentGhiEdits: { [`${requestKey}:${currentTime}`]: '500' } },
    dailyInputs: { [day]: dayInputs }, onSettingsChange: () => {},
  }));
  assert.match(html, /07:30 · manual GHI/);
  assert.match(html, /23:45 · manual GHI/);
  assert.match(html, /07:15<\/option>/);
  assert.match(html, /value="500"/);
  assert.match(html, /At 08:30 UTC/);
  assert.match(html, /Reference factor<\/dt><dd[^>]*>5\.00<\/dd>/);
  assert.match(html, /aria-label="ICON1 Member 1 future GHI"[^>]*value="585\.13"/);
  assert.match(html, /aria-label="ICON2 Control future GHI"[^>]*value="600\.00"/);
  assert.match(html, /Factor 5\.000/);
  assert.match(html, /Predicted Delta range \[MW\]/);
  assert.match(html, /101\.50 to 107\.50/);
  assert.match(html, /102\.00 to 110\.00/);
  assert.match(html, /Control \+ 10 ensemble members/);
  assert.match(html, /Control \+ 20 ensemble members/);
  assert.ok(html.indexOf('aria-label="ICON1 Member 1 future GHI"') < html.indexOf('aria-label="ICON1 Control future GHI"'));
  assert.equal(calculator.referenceTimesForDay(day).length, 96);
});

test('calculator restores both modes, scoped to the same account and login session', () => {
  const stored = new Map();
  const storageContext = { exports: {}, require: name => {
    if (name === './forecastCalculator') return calculator;
    throw Error(`Unexpected dependency: ${name}`);
  }, localStorage: {
    getItem: key => stored.get(key) ?? null,
    setItem: (key, value) => stored.set(key, value),
    removeItem: key => stored.delete(key),
  } };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/ghiCalculatorSession.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, storageContext);
  const { emptyCalculatorSession, loadCalculatorSession, saveCalculatorSession, clearCalculatorSession } = storageContext.exports;

  const settings = emptyCalculatorSession();
  settings.historyRange = { from: '2026-10-10', to: '2026-10-11' };
  settings.dailyInputs = { '2026-10-11': dayInputs };
  Object.assign(settings.today, { stationId: 'BER', currentDelta: '0' });
  Object.assign(settings.history, {
    stationId: 'CHZ', currentTime: '2026-10-11T07:15:00Z', icon1Run: run06, icon2Run: run06,
    icon1Hour: '2026-10-11T08:00:00Z', icon2Hour: '2026-10-11T08:00:00Z',
    currentGhiEdits: { 'reference-key': '550', 'second-reference-key': '505' },
    futureEdits: { 'forecast-key': { control: '650', member_1: '' } },
  });
  saveCalculatorSession('user-a', 'login-1', settings);
  assert.equal(JSON.stringify(loadCalculatorSession('user-a', 'login-1')), JSON.stringify(settings));
  assert.deepEqual(loadCalculatorSession('user-b', 'login-1'), emptyCalculatorSession());
  assert.deepEqual(loadCalculatorSession('user-a', 'login-2'), emptyCalculatorSession());
  const oldSettings = { ...settings, today: { ...settings.today, currentGhiEdit: { key: 'old-key', value: '400' } } };
  saveCalculatorSession('user-a', 'login-1', oldSettings);
  assert.equal(loadCalculatorSession('user-a', 'login-1').today.currentGhiEdits['old-key'], '400');
  clearCalculatorSession('user-a');
  assert.deepEqual(loadCalculatorSession('user-a', 'login-1'), emptyCalculatorSession());
});
