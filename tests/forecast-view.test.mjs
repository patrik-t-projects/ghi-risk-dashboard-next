import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { dashboardTime } from './helpers/dashboard-time.mjs';

const require = createRequire(import.meta.url);
const context = { exports: {}, require: name => {
  if (name.startsWith('react')) return require(name);
  if (name.endsWith('.module.css')) return { default: {} };
  if (name === './ForecastDeltaCalculator') return { default: () => null };
  if (name === './StationPlots') return { default: () => null };
  if (name === '@/lib/forecastClient') return {};
  if (name === '@/lib/forecastExport') return {};
  if (name === '@/lib/dashboardTime') return dashboardTime;
  if (name === '@/lib/forecastCalculator') return {};
  throw Error(`Unexpected dependency: ${name}`);
} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/components/SwitzerlandBeta.tsx', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText, context);

for (const mode of ['today', 'history']) test(`${mode} controls and map render before any storage data arrives`, () => {
  const html = renderToStaticMarkup(React.createElement(context.exports.default, {
    mode, onModeChange: () => {}, calculatorSession: { historyRange: null },
  }));
  assert.match(html, /Forecast period/);
  assert.match(html, /Auto-update: every minute/);
  assert.match(html, /Map of Switzerland with canton boundaries/);
  assert.match(html, /Zoom map in/);
  assert.match(html, /Choose format/);
  assert.match(html, />Forecasts</);
  assert.match(html, />Calculator</);
  assert.match(html, /Loading stations/);
  assert.doesNotMatch(html, /Supabase Storage/);
  if (mode === 'history') {
    assert.match(html, /From \(UTC day\)/);
    assert.match(html, /To \(UTC day\)/);
    assert.match(html, /Show range/);
  }
});

test('the saved historical range is applied to the date controls on remount', () => {
  const html = renderToStaticMarkup(React.createElement(context.exports.default, {
    mode: 'history', onModeChange: () => {}, calculatorSession: { historyRange: { from: '2026-10-10', to: '2026-10-11' } },
  }));
  assert.match(html, /type="date"[^>]+value="2026-10-10"/);
  assert.match(html, /type="date"[^>]+value="2026-10-11"/);
});

test('GHI map station selections persist per period until logout', () => {
  const page = fs.readFileSync('src/app/dashboard/page.tsx', 'utf8');
  assert.match(page, /energy-dashboard-ghi-stations:/);
  assert.match(page, /localStorage\.removeItem\(`energy-dashboard-ghi-stations:/);
  assert.match(page, /selected=\{ghiStationSelections\[betaMode\]\}/);
  assert.match(page, /today: \[\], history: \[\]/);
});
