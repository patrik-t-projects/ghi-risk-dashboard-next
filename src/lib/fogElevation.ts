import type { FogDisplayRecord } from "./fogCsv";
import { fogGridKey } from "./fogGrid";

function verticalProfiles(records: FogDisplayRecord[]): FogDisplayRecord[][] {
  const grid = new Map<string, Map<number, FogDisplayRecord>>();
  for (const record of records) {
    const key = fogGridKey(record);
    let levels = grid.get(key);
    if (!levels) {
      levels = new Map();
      grid.set(key, levels);
    }
    if (!levels.has(record.modelLevel)) levels.set(record.modelLevel, record);
  }
  return [...grid.values()].map(levels => [...levels.values()].sort((a, b) => a.heightAslM - b.heightAslM));
}

function nearestLevel(profile: FogDisplayRecord[], elevation: number): FogDisplayRecord | undefined {
  if (elevation < Math.max(profile[0].surfaceHeightAslM, profile[0].heightAslM) ||
      elevation > profile[profile.length - 1].heightAslM) return;

  const index = profile.findIndex(level => level.heightAslM >= elevation);
  const upper = profile[index];
  const lower = profile[index - 1];
  return lower && elevation - lower.heightAslM <= upper.heightAslM - elevation ? lower : upper;
}

export function fogGridPointsAtElevation(records: FogDisplayRecord[], elevation: number): FogDisplayRecord[] {
  return verticalProfiles(records).flatMap(profile => {
    const level = nearestLevel(profile, elevation);
    return level ? [level] : [];
  });
}

export function fogElevationStops(records: FogDisplayRecord[]): number[] {
  const profiles = verticalProfiles(records);
  if (!profiles.length) return [];

  const lowest = Math.min(...profiles.map(profile => profile[0].heightAslM));
  const highest = Math.max(...profiles.map(profile => profile[profile.length - 1].heightAslM));
  const terrain = profiles.map(profile => profile[0].surfaceHeightAslM);
  const stops = new Set<number>();

  for (let elevation = Math.ceil(lowest / 10) * 10; elevation <= highest; elevation += 10) {
    // The closest ground below the slice supplies the finest applicable step.
    const aboveGround = Math.min(...terrain.filter(ground => ground <= elevation).map(ground => elevation - ground));
    const step = aboveGround <= 100 ? 10 : aboveGround <= 500 ? 50 : 100;
    if (elevation % step === 0 && profiles.some(profile => nearestLevel(profile, elevation))) {
      stops.add(elevation);
    }
  }

  // Cap the slider at the highest populated 100 m stop when one exists.
  const limit = [...stops].reverse().find(elevation => elevation % 100 === 0) ?? highest;
  for (const elevation of stops) {
    if (elevation > limit) stops.delete(elevation);
  }

  // Preserve the finer model levels within the selectable range.
  for (const profile of profiles) {
    const reached = new Set([...stops].map(elevation => nearestLevel(profile, elevation)));
    for (const level of profile) {
      if (reached.has(level) || level.heightAslM < level.surfaceHeightAslM || level.heightAslM > limit) continue;
      const rounded = Math.round(level.heightAslM);
      stops.add(rounded <= limit && nearestLevel(profile, rounded) === level ? rounded : level.heightAslM);
    }
  }
  return [...stops].sort((a, b) => a - b);
}
