import { createClient } from "@supabase/supabase-js";
import { validUtcDay } from "@/lib/controlAreaBalanceCsv";
import { ControlAreaBalanceSourceError, loadControlAreaBalance } from "@/lib/controlAreaBalanceSource";
import { calendarBounds, localDay, normalizeDashboardTimeZone } from "@/lib/dashboardTime";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return Response.json({ error: "Authentication required." }, { status: 401, headers });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return Response.json({ error: "Authentication unavailable." }, { status: 503, headers });
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: user, error: userError } = await client.auth.getUser(token);
  if (userError || !user.user) return Response.json({ error: "Please sign in again." }, { status: 401, headers });

  const params = new URL(request.url).searchParams;
  const view = params.get("view") ?? "today";
  const zone = normalizeDashboardTimeZone(user.user.user_metadata?.dashboard_time_zone);
  const today = localDay(Date.now(), zone);
  const from = view === "today" ? today : params.get("from");
  const to = view === "today" ? today : params.get("to");
  if (view !== "today" && view !== "history") return Response.json({ error: "Invalid balance-data view." }, { status: 400, headers });
  if (view === "history" && (!from || !to || !validUtcDay(from) || !validUtcDay(to) || from > to ||
      Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`) > 366 * 86400000)) {
    return Response.json({ error: "Choose a valid historical date range of at most 367 days." }, { status: 400, headers });
  }

  try {
    const bounds = calendarBounds(from!, to!, zone);
    const primary = await loadControlAreaBalance(view === "today" ? "today" : "yearly").catch(error => {
      if (zone === "Europe/Zurich" && view === "today" && error instanceof ControlAreaBalanceSourceError && error.status === 404) return null;
      throw error;
    });
    const archive = zone === "Europe/Zurich" && view === "today" && (!primary || Date.parse(primary.data.start) > bounds.start)
      ? await loadControlAreaBalance("yearly").catch(error => {
        if (primary && error instanceof ControlAreaBalanceSourceError && error.status === 404) return null;
        throw error;
      }) : null;
    const snapshot = primary ?? archive;
    if (!snapshot) throw new ControlAreaBalanceSourceError("No Swissgrid values are available.", 404);
    const unique = new Map();
    for (const source of [archive, primary]) {
      for (const row of source?.data.rows ?? []) {
        const time = Date.parse(row.time);
        if (time >= bounds.start && time < bounds.end) unique.set(row.time, row);
      }
    }
    const rows = [...unique.values()].sort((a, b) => a.time.localeCompare(b.time));
    return Response.json({ rows, start: rows[0]?.time ?? null, end: rows.at(-1)?.time ?? null,
      availableFrom: localDay(Date.parse((archive ?? snapshot).data.start), zone),
      availableTo: localDay(Date.parse(snapshot.data.end), zone), version: [primary?.version, archive?.version].filter(Boolean).join(":") }, { headers });
  } catch (error) {
    return Response.json({ error: error instanceof ControlAreaBalanceSourceError ? error.message : "Swissgrid data is temporarily unavailable." },
      { status: error instanceof ControlAreaBalanceSourceError ? error.status : 503, headers });
  }
}
