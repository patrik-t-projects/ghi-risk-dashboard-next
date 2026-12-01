import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const context = { exports: {}, require: name => { throw Error(`Unexpected dependency: ${name}`); } };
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

test('calculator applies independent reference and future coefficients and rejects zero denominators', () => {
  const base = calculator.deltaAussp(100, 9, 125, 500, 450);
  assert.equal(base, 96.4);
  assert.equal(calculator.predictedDelta(base, 9, 125, 600, 550), 100);
  assert.equal(calculator.predictedDelta(base, 18, 100, 600, 550), 105.4);
  assert.equal(calculator.predictedDelta(base, 18, 100, 575, 550), 100.9);
  assert.equal(calculator.deltaAussp(100, 9, 0, 500, 450), null);
  assert.equal(calculator.predictedDelta(null, 18, 100, 600, 550), null);
  assert.equal(calculator.predictedDelta(base, 9, 0, 600, 550), null);
});

test('calculator UI exposes editable inputs, control marking and descending GHI sorting', () => {
  const source = fs.readFileSync('src/components/ForecastDeltaCalculator.tsx', 'utf8');
  assert.match(source, /GHI DA current/);
  assert.match(source, /GHI DA future/);
  assert.match(source, /label="Reference a" value=\{referenceA\} onChange=\{value => updateSetting\("referenceA", value\)\}/);
  assert.match(source, /label="Reference b" value=\{referenceB\} onChange=\{value => updateSetting\("referenceB", value\)\}/);
  assert.match(source, /label="Future a" value=\{futureA\} onChange=\{value => updateSetting\("futureA", value\)\}/);
  assert.match(source, /label="Future b" value=\{futureB\} onChange=\{value => updateSetting\("futureB", value\)\}/);
  assert.match(source, /deltaAussp\(numberValue\(currentDelta\), numberValue\(referenceA\), referenceDenominator,/);
  assert.match(source, /predictedDelta\(baseDelta, futureNumerator, futureDenominator,/);
  assert.match(source, /Future GHI \[W\/m²\]/);
  assert.match(source, /model="icon_ch1"/);
  assert.match(source, /model="icon_ch2"/);
  assert.match(source, /Control \+ \{icon1 \? "10" : "20"\} ensemble members/);
  assert.match(source, /row\.control/);
  assert.match(source, /right\.value \?\? -Infinity/);
});

test('calculator restores both modes, scoped to the same account and login session', () => {
  const stored = new Map();
  const storageContext = { exports: {}, localStorage: {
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
  Object.assign(settings.today, { stationId: 'BER', currentDelta: '0', referenceA: '15', futureB: '' });
  Object.assign(settings.history, {
    stationId: 'CHZ', currentTime: '2026-10-11T07:15:00Z', icon1Run: run06, icon2Run: run06,
    icon1Hour: '2026-10-11T08:00:00Z', icon2Hour: '2026-10-11T08:00:00Z',
    currentGhiDa: '300', futureGhiDa: '500', referenceB: '120', futureA: '18',
    currentGhiEdit: { key: 'reference-key', value: '550' },
    futureEdits: { 'forecast-key': { control: '650', member_1: '' } },
  });
  saveCalculatorSession('user-a', 'login-1', settings);
  assert.equal(JSON.stringify(loadCalculatorSession('user-a', 'login-1')), JSON.stringify(settings));
  assert.deepEqual(loadCalculatorSession('user-b', 'login-1'), emptyCalculatorSession());
  assert.deepEqual(loadCalculatorSession('user-a', 'login-2'), emptyCalculatorSession());
  clearCalculatorSession('user-a');
  assert.deepEqual(loadCalculatorSession('user-a', 'login-1'), emptyCalculatorSession());
});
