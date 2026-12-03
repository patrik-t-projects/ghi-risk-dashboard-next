import type { ControlAreaBalanceRow } from "./controlAreaBalanceCsv";

type AxisRange = [number, number];
type AxisExtent = { negative: number; positive: number };

function includeValue(extent: AxisExtent, value: number | null) {
  if (value === null || !Number.isFinite(value)) return;
  extent.negative = Math.max(extent.negative, -value);
  extent.positive = Math.max(extent.positive, value);
}

export function balanceAxisRanges(rows: ControlAreaBalanceRow[]): { imbalance: AxisRange; aep: AxisRange } {
  const imbalance = { negative: 0, positive: 0 };
  const aep = { negative: 0, positive: 0 };
  for (const row of rows) {
    includeValue(imbalance, row.imbalance);
    includeValue(aep, row.aep);
  }

  // Normalize each series to its own extent before choosing the shared zero position.
  const share = (extent: AxisExtent, side: keyof AxisExtent) => extent[side] / (extent.negative + extent.positive || 1);
  const below = Math.max(share(imbalance, "negative"), share(aep, "negative"));
  const above = Math.max(share(imbalance, "positive"), share(aep, "positive"));
  const zero = below + above ? below / (below + above) : 0.5;

  function range(extent: AxisExtent): AxisRange {
    const span = Math.max(zero > 0 ? extent.negative / zero : 0, zero < 1 ? extent.positive / (1 - zero) : 0);
    const padded = span ? span * 1.08 : 1;
    return [zero ? -zero * padded : 0, (1 - zero) * padded];
  }

  return { imbalance: range(imbalance), aep: range(aep) };
}

export function linkedBalanceAxisRange(range: AxisRange, original: AxisRange, otherOriginal: AxisRange): AxisRange {
  const unitRatio = (otherOriginal[1] - otherOriginal[0]) / (original[1] - original[0]);
  return [range[0] * unitRatio, range[1] * unitRatio];
}
