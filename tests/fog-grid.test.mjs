import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const context = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/fogGrid.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, context);

const elevationContext = { exports: {}, require: () => context.exports };
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/fogElevation.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, elevationContext);
const { fogElevationScale, fogGridPointsAtElevation } = elevationContext.exports;

const point = (id, latitude, longitude, probability = 0.5) => ({
  locationId: id, locationLatitude: latitude, locationLongitude: longitude,
  gridLatitude: latitude, gridLongitude: longitude, gridDistanceKm: 0,
  modelLevel: 80, heightAslM: 500, surfaceHeightAslM: 450, heightAglM: 50, fogProbability: probability,
});

test('grid topology deduplicates model points and distinguishes adjacent from isolated points', () => {
  const first = point('A', 47, 8);
  const duplicate = point('B', 47, 8);
  const neighbor = point('C', 47, 8.026);
  const isolated = point('D', 47, 8.09);
  const unique = context.exports.uniqueFogGridPoints([first, duplicate, neighbor, isolated]);
  assert.equal(unique.length, 3);
  const components = context.exports.fogGridComponents([first, duplicate, neighbor, isolated]);
  assert.equal(components.length, 2);
  assert.equal(components[0].points.length, 2);
  assert.equal(components[0].edges.length, 1);
  assert.equal(components[0].isolated, false);
  assert.equal(components[1].points.length, 1);
  assert.equal(components[1].isolated, true);
  assert.ok(context.exports.gridDistanceKm(first, neighbor) > 1.8);
  assert.ok(context.exports.gridDistanceKm(first, neighbor) < context.exports.ICON2_NEIGHBOR_MAX_KM);
});

test('connected-field mask measures distance from the actual neighbor edge', () => {
  const first = point('A', 47, 8);
  const neighbor = point('B', 47, 8.026);
  const middleDistance = context.exports.distanceToGridEdgeKm(47, 8.013, [first, neighbor]);
  const outsideDistance = context.exports.distanceToGridEdgeKm(47.02, 8.013, [first, neighbor]);
  assert.ok(middleDistance < 0.01);
  assert.ok(outsideDistance > 2);
});

function profile(id, longitude, ground, heights) {
  return heights.map((height, index) => ({
    ...point(id, 47, longitude),
    modelLevel: 80 - index,
    heightAslM: height,
    surfaceHeightAslM: ground,
    heightAglM: height - ground,
  }));
}

test('elevation stops use the finest applicable spacing across all terrain heights', () => {
  const low = profile('low', 8, 400, [410, 460, 500, 550, 600, 700, 800, 900, 1000, 1100, 1200, 1300, 1400]);
  const high = profile('high', 8.026, 800, [810, 860, 900, 950, 1000, 1100, 1200, 1300, 1400, 1500]);
  const { stops } = fogElevationScale([...low, ...high]);
  assert.deepEqual(Array.from(stops.filter(height => height <= 550)), [410, 420, 430, 440, 450, 460, 470, 480, 490, 500, 550]);
  assert.deepEqual(Array.from(stops.filter(height => height >= 750 && height <= 950)), [
    750, 800, 810, 820, 830, 840, 850, 860, 870, 880, 890, 900, 950,
  ]);
  assert.deepEqual(Array.from(stops.filter(height => height >= 1200)), [1200, 1250, 1300, 1400, 1500]);
});

test('the same elevation selects local levels and skips points outside their profiles', () => {
  const low = profile('low', 8, 400, [410, 440, 480, 835]);
  const high = profile('high', 8.026, 450, [460, 490, 530, 850]);
  const records = [...low, ...high, { ...high[0], locationId: 'same-grid-point' }];
  assert.deepEqual(Array.from(fogGridPointsAtElevation(records, 475), row => row.modelLevel), [78, 80]);
  assert.deepEqual(Array.from(fogGridPointsAtElevation(records, 440), row => row.locationId), ['low']);
  assert.deepEqual(Array.from(fogGridPointsAtElevation(records, 845), row => row.locationId), ['high']);
  assert.equal(fogGridPointsAtElevation(records, 900).length, 0);
});

test('supplemental stops make every native level reachable, including fractional endpoints', () => {
  const records = profile('low', 8, 400, [410.3, 418, 560, 660, 760, 860, 966, 992, 1030, 1060.7]);
  const { stops } = fogElevationScale(records);
  assert.ok(stops.includes(410.3));
  assert.ok(stops.includes(1060.7));
  const reached = new Set(stops.flatMap(height => fogGridPointsAtElevation(records, height).map(row => row.modelLevel)));
  assert.equal(reached.size, records.length);
});

test('the default is the lowest stop with full grid coverage', () => {
  const low = profile('low', 8, 400, [410, 450, 650, 950]);
  const high = profile('high', 8.026, 800, [810, 860, 1000, 1300]);
  const records = [...low, ...high];
  const { stops, defaultIndex } = fogElevationScale(records);
  assert.equal(stops[0], 410);
  assert.equal(fogGridPointsAtElevation(records, stops[0]).length, 1);
  assert.equal(stops[defaultIndex], 810);
  assert.equal(fogGridPointsAtElevation(records, stops[defaultIndex]).length, 2);
});

test('the default maximizes coverage when the profiles have no common elevation', () => {
  const low = profile('low', 8, 400, [410, 450, 500]);
  const high = profile('high', 8.026, 800, [810, 860, 900]);
  const higher = profile('higher', 8.052, 850, [860, 910, 1000]);
  const records = [...low, ...high, ...higher];
  const { stops, defaultIndex } = fogElevationScale(records);
  assert.equal(stops[defaultIndex], 860);
  assert.equal(fogGridPointsAtElevation(records, stops[defaultIndex]).length, 2);
});
