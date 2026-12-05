import { isCalculatorDayInputs, type CalculatorInputDays, type CalculatorUtcInputs } from "./forecastCalculator";

const inputDefaults = {
  stationId: "CHZ",
  currentTime: "",
  icon1Run: "",
  icon2Run: "",
  icon1Hour: "",
  icon2Hour: "",
  currentDelta: "",
};

export type CalculatorSettings = typeof inputDefaults & {
  currentGhiEdits: Record<string, string>;
  futureEdits: Record<string, Record<string, string>>;
};

export type CalculatorSession = {
  today: CalculatorSettings;
  history: CalculatorSettings;
  historyRange: { from: string; to: string } | null;
  dailyInputs: CalculatorInputDays;
};

const defaultSettings = (): CalculatorSettings => ({ ...inputDefaults, currentGhiEdits: {}, futureEdits: {} });

export const emptyCalculatorSession = (): CalculatorSession => ({
  today: defaultSettings(),
  history: defaultSettings(),
  historyRange: null,
  dailyInputs: {},
});

const storageKey = (userId: string) => `energy-dashboard-ghi-calculator:${userId}`;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function stringValues(value: unknown): Record<string, string> {
  return Object.fromEntries(Object.entries(record(value)).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

function normalizeSettings(value: unknown): CalculatorSettings {
  const stored = record(value);
  const settings = defaultSettings();
  for (const key of Object.keys(inputDefaults) as (keyof typeof inputDefaults)[]) {
    const input = stored[key];
    if (typeof input === "string") settings[key] = input;
  }

  settings.currentGhiEdits = stringValues(stored.currentGhiEdits);
  const previousEdit = record(stored.currentGhiEdit);
  if (typeof previousEdit.key === "string" && typeof previousEdit.value === "string") {
    settings.currentGhiEdits = { [previousEdit.key]: previousEdit.value, ...settings.currentGhiEdits };
  }
  settings.futureEdits = Object.fromEntries(Object.entries(record(stored.futureEdits)).map(([key, edits]) => [key, stringValues(edits)]));
  return settings;
}

function isUtcDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function loadCalculatorSession(userId: string, sessionId: string): CalculatorSession {
  try {
    const stored = record(JSON.parse(localStorage.getItem(storageKey(userId)) ?? "null"));
    if (stored.sessionId !== sessionId) return emptyCalculatorSession();
    const { today, history, historyRange, dailyInputs } = record(stored.settings);
    const { from, to } = record(historyRange);
    return {
      today: normalizeSettings(today),
      history: normalizeSettings(history),
      historyRange: isUtcDay(from) && isUtcDay(to) && from <= to ? { from, to } : null,
      dailyInputs: Object.fromEntries(Object.entries(record(dailyInputs))
        .filter((entry): entry is [string, CalculatorUtcInputs] => isUtcDay(entry[0]) && isCalculatorDayInputs(entry[1]))),
    };
  } catch {
    return emptyCalculatorSession();
  }
}

export function saveCalculatorSession(userId: string, sessionId: string, settings: CalculatorSession) {
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify({ sessionId, settings }));
  } catch {
    // Settings are still available in dashboard state if storage is blocked or full.
  }
}

export function clearCalculatorSession(userId: string) {
  try {
    localStorage.removeItem(storageKey(userId));
  } catch {
    // Sign-out can proceed when browser storage is unavailable.
  }
}
