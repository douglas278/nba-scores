// NBA Scores: static page that reads ESPN's public scoreboard and team schedule JSON
// directly in the browser (both send Access-Control-Allow-Origin: *).

export const TZ = "America/Denver";
export const NUGGETS_ID = "7";
export const SCOREBOARD_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard";
export const NUGGETS_SCHEDULE_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/7/schedule";
export const SUMMARY_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary";
export const TRANSACTIONS_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/transactions";
export const UPCOMING_DAYS = 7;
export const TRANSACTION_DAYS = 7;
const TRANSACTION_PAGE_SIZE = 200;
const TRANSACTION_MAX_PAGES = 3;
export const LIVE_REFRESH_MS = 30 * 1000;
export const IDLE_REFRESH_MS = 5 * 60 * 1000;
export const CACHE_PREFIX = "nba-scores:v1:";

const LOGO_BASE = "https://a.espncdn.com/i/teamlogos/nba";

// ---------------------------------------------------------------- dates (Denver)

const ymdFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const timeFmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
const dayLabelFmt = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "short", day: "numeric" });
const shortDayFmt = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });

export function denverYmd(date = new Date()) {
  const p = Object.fromEntries(ymdFmt.formatToParts(date).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

export function addDays(ymd, n) {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n, 12));
  return dt.toISOString().slice(0, 10);
}

export function ymdToEspn(ymd) {
  return ymd.replace(/-/g, "");
}

function ymdAsUtcNoon(ymd) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12));
}

// "Today · Monday, Dec 7", "Yesterday · Sunday, Dec 6", "Thursday, Dec 10"
export function dayLabel(ymd, todayYmd) {
  const base = dayLabelFmt.format(ymdAsUtcNoon(ymd));
  if (ymd === todayYmd) return `Today · ${base}`;
  if (ymd === addDays(todayYmd, -1)) return `Yesterday · ${base}`;
  if (ymd === addDays(todayYmd, 1)) return `Tomorrow · ${base}`;
  const year = ymd.slice(0, 4) !== todayYmd.slice(0, 4) ? `, ${ymd.slice(0, 4)}` : "";
  return base + year;
}

export function shortDayLabel(ymd, todayYmd) {
  if (ymd === todayYmd) return "Today";
  if (ymd === addDays(todayYmd, 1)) return "Tomorrow";
  const year = ymd.slice(0, 4) !== todayYmd.slice(0, 4) ? `, ${ymd.slice(0, 4)}` : "";
  return shortDayFmt.format(ymdAsUtcNoon(ymd)) + year;
}

export function formatTipMT(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "TBD";
  return `${timeFmt.format(d)} MT`;
}

export function formatUpdated(ms) {
  if (!ms) return "";
  const d = new Date(ms);
  const sameDay = denverYmd(d) === denverYmd(new Date());
  const t = timeFmt.format(d);
  return sameDay ? `${t} MT` : `${shortDayFmt.format(ymdAsUtcNoon(denverYmd(d)))}, ${t} MT`;
}

// ---------------------------------------------------------------- parsing

function str(v) {
  if (v == null) return "";
  if (typeof v === "object") return v.displayValue != null ? String(v.displayValue) : "";
  return String(v);
}

function logoFor(team, dark) {
  const abbr = (team?.abbreviation || "").toLowerCase();
  if (!abbr || abbr === "tbd") return "";
  const fromList = (team?.logos || []).find((l) => (l.rel || []).includes("scoreboard") && (l.rel || []).includes(dark ? "dark" : "full") && !(l.rel || []).includes(dark ? "full" : "dark"));
  if (fromList?.href) return fromList.href;
  if (!dark && team?.logo) return team.logo;
  if (dark && team?.logoDark) return team.logoDark;
  return `${LOGO_BASE}/${dark ? "500-dark" : "500"}/scoreboard/${abbr}.png`;
}

const LEADER_KEYS = {
  points: ["points", "pointsPerGame"],
  rebounds: ["rebounds", "reboundsPerGame"],
  assists: ["assists", "assistsPerGame"],
};

function parseLeaders(list) {
  if (!Array.isArray(list) || !list.length) return null;
  const out = { season: false };
  let any = false;
  for (const [key, names] of Object.entries(LEADER_KEYS)) {
    const cat = list.find((c) => names.includes(c?.name));
    const entries = (cat?.leaders || [])
      .map((l) => ({ name: l?.athlete?.shortName || l?.athlete?.displayName || "", value: str(l?.displayValue) }))
      .filter((l) => l.name);
    if (entries.length) {
      out[key] = entries;
      any = true;
      if (String(cat.name).endsWith("PerGame")) out.season = true;
    }
  }
  return any ? out : null;
}

function parseTeam(comp) {
  const t = comp?.team || {};
  const records = comp?.records || [];
  const total = records.find((r) => r.type === "total") || records[0];
  return {
    id: String(t.id ?? comp?.id ?? ""),
    abbr: t.abbreviation || "",
    name: t.displayName || t.name || "TBD",
    short: t.shortDisplayName || t.name || t.abbreviation || "TBD",
    location: t.location || "",
    logo: logoFor(t, false),
    logoDark: logoFor(t, true),
    score: str(comp?.score),
    winner: comp?.winner === true,
    record: total?.summary || "",
    homeAway: comp?.homeAway || "",
    leaders: parseLeaders(comp?.leaders),
  };
}

const SCOPE_ORDER = { national: 0, home: 1, away: 2 };
const KIND_ORDER = { TV: 0, Streaming: 1, "Subscription Package": 2, Radio: 3 };

export function parseBroadcasts(competition) {
  const raw = [];
  const geo = Array.isArray(competition?.geoBroadcasts) ? competition.geoBroadcasts : [];
  const bc = Array.isArray(competition?.broadcasts) ? competition.broadcasts : [];
  for (const g of geo) {
    const name = g?.media?.shortName;
    if (!name) continue;
    raw.push({ scope: String(g?.market?.type || "national").toLowerCase(), kind: g?.type?.shortName || "TV", name });
  }
  for (const b of bc) {
    const scope = String((typeof b?.market === "object" ? b.market?.type : b?.market) || "national").toLowerCase();
    const kind = b?.type?.shortName || "";
    const names = b?.media?.shortName ? [b.media.shortName] : Array.isArray(b?.names) ? b.names : [];
    for (const name of names) if (name) raw.push({ scope, kind, name });
  }
  const seen = new Set();
  const out = [];
  for (const b of raw) {
    const scope = SCOPE_ORDER[b.scope] != null ? b.scope : "national";
    const key = `${scope}|${b.name.toLowerCase()}`;
    if (seen.has(key)) {
      // Prefer a known kind if the duplicate carries one.
      const prev = out.find((x) => `${x.scope}|${x.name.toLowerCase()}` === key);
      if (prev && !prev.kind && b.kind) prev.kind = b.kind;
      continue;
    }
    seen.add(key);
    out.push({ scope, kind: b.kind, name: b.name });
  }
  out.sort((a, b) => (SCOPE_ORDER[a.scope] - SCOPE_ORDER[b.scope]) || ((KIND_ORDER[a.kind] ?? 1.5) - (KIND_ORDER[b.kind] ?? 1.5)));
  return out;
}

const STATUS_WORDS = {
  STATUS_POSTPONED: "Postponed",
  STATUS_CANCELED: "Canceled",
  STATUS_CANCELLED: "Canceled",
  STATUS_SUSPENDED: "Suspended",
  STATUS_DELAYED: "Delayed",
  STATUS_RAIN_DELAY: "Delayed",
  STATUS_FORFEIT: "Forfeit",
};

function ordinal(n) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export function periodLabel(period) {
  if (!period) return "";
  if (period <= 4) return ordinal(period);
  return period === 5 ? "OT" : `${period - 4}OT`;
}

export function parseEvent(ev) {
  const c = ev?.competitions?.[0] || {};
  const st = ev?.status?.type ? ev.status : c.status || {};
  const type = st.type || {};
  const competitors = Array.isArray(c.competitors) ? c.competitors : [];
  const homeC = competitors.find((x) => x.homeAway === "home") || competitors[0];
  const awayC = competitors.find((x) => x.homeAway === "away") || competitors[1];
  const start = ev?.date || c.date || "";
  const startMs = Date.parse(start);
  const neutral = c.neutralSite === true;
  const away = parseTeam(awayC);
  const home = parseTeam(homeC);
  const state = type.state || "pre";
  return {
    id: String(ev?.id || c.id || ""),
    start,
    startMs: Number.isNaN(startMs) ? 0 : startMs,
    day: Number.isNaN(startMs) ? "" : denverYmd(new Date(startMs)),
    state, // pre | in | post
    statusName: type.name || "",
    statusDetail: type.shortDetail || type.detail || "",
    statusText: STATUS_WORDS[type.name] || "",
    period: st.period ?? c.status?.period ?? 0,
    clock: st.displayClock || "",
    timeValid: c.timeValid !== false,
    neutral,
    note: (c.notes || []).map((n) => n?.headline).filter(Boolean).join(" · "),
    venue: [c.venue?.fullName, c.venue?.address?.city].filter(Boolean).join(", "),
    away,
    home,
    broadcasts: parseBroadcasts(c),
    nuggets: away.id === NUGGETS_ID || home.id === NUGGETS_ID,
  };
}

// Returns { ok, games }. ok=false means the payload wasn't a scoreboard at all.
export function parseScoreboard(json) {
  if (!json || !Array.isArray(json.events)) return { ok: false, games: [] };
  return { ok: true, games: sortGames(json.events.map(parseEvent)) };
}

export function parseTeamSchedule(json) {
  if (!json || !Array.isArray(json.events)) return { ok: false, games: [] };
  return { ok: true, games: json.events.map(parseEvent).sort((a, b) => a.startMs - b.startMs) };
}

export function sortGames(games) {
  return [...games].sort((a, b) => (Number(b.nuggets) - Number(a.nuggets)) || (a.startMs - b.startMs));
}

// Keep only games whose Denver calendar date is ymd (guards against an API date quirk).
export function gamesOnDay(games, ymd) {
  return games.filter((g) => !g.day || g.day === ymd);
}

export function hasLive(games) {
  return (games || []).some((g) => g.state === "in");
}

// Status shown on a card.
export function statusInfo(g) {
  if (g.statusText) return { kind: "other", text: g.statusText };
  if (g.state === "in") {
    const d = g.statusDetail || "";
    if (/half/i.test(d)) return { kind: "live", text: "Halftime" };
    if (/end of/i.test(d)) return { kind: "live", text: d.replace(/\s*-\s*\d+\/\d+.*$/, "") };
    const p = periodLabel(g.period);
    const clock = g.clock && g.clock !== "0.0" ? g.clock : "";
    return { kind: "live", text: [p, clock].filter(Boolean).join(" ") || d || "Live" };
  }
  if (g.state === "post") {
    const d = g.statusDetail || "Final";
    return { kind: "final", text: /^final/i.test(d) ? d : "Final" };
  }
  if (!g.timeValid) return { kind: "pre", text: "TBD" };
  return { kind: "pre", text: formatTipMT(g.start) };
}

// ---------------------------------------------------------------- game summary (box score)

// Player columns in the order Doug asked for. Values are looked up by ESPN key.
const PLAYER_COLUMNS = [
  ["minutes", "MIN"],
  ["points", "PTS"],
  ["rebounds", "REB"],
  ["assists", "AST"],
  ["steals", "STL"],
  ["blocks", "BLK"],
  ["turnovers", "TO"],
  ["fieldGoalsMade-fieldGoalsAttempted", "FG"],
  ["threePointFieldGoalsMade-threePointFieldGoalsAttempted", "3PT"],
  ["freeThrowsMade-freeThrowsAttempted", "FT"],
  ["plusMinus", "+/-"],
];
export const PLAYER_COLUMN_LABELS = PLAYER_COLUMNS.map(([, label]) => label);

// Team stats, in display order. Only rows present in the data are shown.
const TEAM_STAT_ROWS = [
  ["fieldGoalsMade-fieldGoalsAttempted", "FG"],
  ["fieldGoalPct", "Field goal %", "%"],
  ["threePointFieldGoalsMade-threePointFieldGoalsAttempted", "3PT"],
  ["threePointFieldGoalPct", "3-point %", "%"],
  ["freeThrowsMade-freeThrowsAttempted", "FT"],
  ["freeThrowPct", "Free throw %", "%"],
  ["totalRebounds", "Rebounds"],
  ["offensiveRebounds", "Offensive rebounds"],
  ["defensiveRebounds", "Defensive rebounds"],
  ["assists", "Assists"],
  ["steals", "Steals"],
  ["blocks", "Blocks"],
  ["totalTurnovers", "Turnovers"],
  ["turnoverPoints", "Points conceded off turnovers"],
  ["fastBreakPoints", "Fast break points"],
  ["pointsInPaint", "Points in paint"],
  ["fouls", "Fouls"],
  ["technicalFouls", "Technical fouls"],
  ["largestLead", "Largest lead"],
  ["leadChanges", "Lead changes"],
];

function summaryTeam(c) {
  const t = c?.team || {};
  const records = c?.record || c?.records || [];
  const rec = records.find((r) => r?.type === "total") || records[0];
  return {
    id: String(t.id ?? ""),
    abbr: t.abbreviation || "",
    name: t.displayName || t.name || "TBD",
    short: t.shortDisplayName || t.name || t.abbreviation || "TBD",
    logo: logoFor(t, false),
    logoDark: logoFor(t, true),
    score: str(c?.score),
    winner: c?.winner === true,
    record: rec?.summary || rec?.displayValue || "",
    homeAway: c?.homeAway || "",
    linescores: (c?.linescores || []).map((l) => str(l?.displayValue ?? l?.value)),
  };
}

function statMap(list) {
  const m = {};
  for (const st of Array.isArray(list) ? list : []) {
    if (st?.name) m[st.name] = str(st.displayValue);
  }
  return m;
}

function parsePlayerGroup(teamBlock) {
  const group = (teamBlock?.statistics || [])[0];
  if (!group || !Array.isArray(group.athletes)) return null;
  const keys = Array.isArray(group.keys) ? group.keys : [];
  const pick = (arr) => {
    const out = {};
    for (const [key] of PLAYER_COLUMNS) {
      const i = keys.indexOf(key);
      out[key] = i >= 0 && Array.isArray(arr) && arr[i] != null ? String(arr[i]) : "";
    }
    return out;
  };
  const players = group.athletes.map((a) => ({
    name: a?.athlete?.shortName || a?.athlete?.displayName || "",
    fullName: a?.athlete?.displayName || "",
    pos: a?.athlete?.position?.abbreviation || "",
    jersey: a?.athlete?.jersey || "",
    starter: a?.starter === true,
    dnp: a?.didNotPlay === true || !Array.isArray(a?.stats) || a.stats.length === 0,
    reason: a?.reason || "",
    stats: pick(a?.stats),
  }));
  const starters = players.filter((p) => !p.dnp && p.starter);
  const bench = players.filter((p) => !p.dnp && !p.starter);
  const dnp = players.filter((p) => p.dnp);
  return {
    teamId: String(teamBlock?.team?.id ?? ""),
    abbr: teamBlock?.team?.abbreviation || "",
    starters,
    bench,
    dnp,
    totals: Array.isArray(group.totals) && group.totals.length ? pick(group.totals) : null,
  };
}

// Parse ESPN summary JSON into a compact object. ok=false if it isn't a summary.
export function parseSummary(json, eventId = "") {
  if (!json || typeof json !== "object") return { ok: false };
  const comp = json.header?.competitions?.[0];
  if (!comp && !json.boxscore) return { ok: false };
  const competitors = Array.isArray(comp?.competitors) ? comp.competitors : [];
  const home = summaryTeam(competitors.find((c) => c.homeAway === "home") || competitors[1]);
  const away = summaryTeam(competitors.find((c) => c.homeAway === "away") || competitors[0]);
  const type = comp?.status?.type || {};

  const playerBlocks = Array.isArray(json.boxscore?.players) ? json.boxscore.players : [];
  const byTeam = (team) => {
    const block = playerBlocks.find((b) => String(b?.team?.id ?? "") === team.id) ||
      playerBlocks.find((b) => b?.team?.abbreviation && b.team.abbreviation === team.abbr);
    return block ? parsePlayerGroup(block) : null;
  };
  const players = { away: byTeam(away), home: byTeam(home) };

  const teamBlocks = Array.isArray(json.boxscore?.teams) ? json.boxscore.teams : [];
  const teamStatsOf = (team, fallbackIdx) => {
    const block = teamBlocks.find((b) => String(b?.team?.id ?? "") === team.id) ||
      teamBlocks.find((b) => b?.team?.abbreviation && b.team.abbreviation === team.abbr) ||
      teamBlocks[fallbackIdx];
    return statMap(block?.statistics);
  };
  const awayStats = teamStatsOf(away, 0);
  const homeStats = teamStatsOf(home, 1);
  // Before tip-off ESPN lists season averages instead of game stats; only show game stats.
  const gameTeamStats = "pointsInPaint" in awayStats || "pointsInPaint" in homeStats ||
    "fieldGoalsMade-fieldGoalsAttempted" in awayStats || "fieldGoalsMade-fieldGoalsAttempted" in homeStats;
  const teamStats = gameTeamStats
    ? TEAM_STAT_ROWS
        .filter(([key]) => key in awayStats || key in homeStats)
        .map(([key, label, suffix]) => ({
          key,
          label,
          away: awayStats[key] != null && awayStats[key] !== "" ? awayStats[key] + (suffix || "") : "–",
          home: homeStats[key] != null && homeStats[key] !== "" ? homeStats[key] + (suffix || "") : "–",
        }))
    : [];

  const nPeriods = Math.max(away.linescores.length, home.linescores.length);
  return {
    ok: true,
    id: String(eventId || json.header?.id || comp?.id || ""),
    state: type.state || "",
    statusName: type.name || "",
    neutral: comp?.neutralSite === true,
    away,
    home,
    players,
    teamStats,
    nPeriods,
    hasBox: Boolean((players.away && (players.away.starters.length || players.away.bench.length || players.away.dnp.length)) ||
      (players.home && (players.home.starters.length || players.home.bench.length || players.home.dnp.length))),
  };
}

export async function fetchSummary(eventId) {
  const json = await fetchJson(`${SUMMARY_URL}?event=${encodeURIComponent(eventId)}`);
  const parsed = parseSummary(json, eventId);
  if (!parsed.ok) throw new Error("Unexpected data");
  return parsed;
}

export function periodHeader(i) {
  if (i < 4) return String(i + 1);
  return i === 4 ? "OT" : `${i - 3}OT`;
}

// ---------------------------------------------------------------- transactions

const pacificDayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" });

// ESPN stamps each transaction at midnight Pacific on the day it happened, so read the
// date in Pacific time. Mountain is one hour ahead, so the calendar date is the same.
function pacificYmd(date) {
  const p = Object.fromEntries(pacificDayFmt.formatToParts(date).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

function txTeam(t) {
  if (!t) return null;
  return {
    id: String(t.id ?? ""),
    abbr: t.abbreviation || "",
    name: t.displayName || t.name || "",
    short: t.name || t.abbreviation || "",
    logo: logoFor(t, false),
    logoDark: logoFor(t, true),
  };
}

export function involvesNuggets(tx) {
  return tx.team?.id === NUGGETS_ID || tx.team?.abbr === "DEN" || /\b(Denver|Nuggets)\b/.test(tx.description || "");
}

export function parseTransactions(json) {
  if (!json || !Array.isArray(json.transactions)) return { ok: false, items: [], pageCount: 0 };
  const items = [];
  for (const t of json.transactions) {
    const d = new Date(t?.date);
    const desc = typeof t?.description === "string" ? t.description.trim() : "";
    if (!desc || Number.isNaN(d.getTime())) continue;
    const item = { date: d.toISOString(), day: pacificYmd(d), team: txTeam(t.team), description: desc };
    item.nuggets = involvesNuggets(item);
    items.push(item);
  }
  return { ok: true, items, pageCount: Number(json.pageCount) || 1 };
}

function txKey(tx) {
  return `${tx.date}|${tx.team?.id || ""}|${tx.description}`;
}

// Newest first; ties keep ESPN's order. Drops exact duplicates.
export function mergeTransactions(lists) {
  const seen = new Set();
  const out = [];
  for (const tx of lists.flat()) {
    const k = txKey(tx);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(tx);
  }
  return out
    .map((tx, i) => [tx, i])
    .sort((a, b) => (a[0].date < b[0].date ? 1 : a[0].date > b[0].date ? -1 : a[1] - b[1]))
    .map(([tx]) => tx);
}

// The last N days including today, in MT.
export function transactionsInWindow(items, todayYmd, days = TRANSACTION_DAYS) {
  const start = addDays(todayYmd, -(days - 1));
  return items.filter((tx) => tx.day >= start && tx.day <= todayYmd);
}

// One page of 200 goes back several months, which is plenty for the last week and for
// finding the Nuggets' most recent move. If it doesn't reach the start of the week
// (very busy offseason), fetch more pages.
export async function fetchTransactions({ todayYmd = denverYmd() } = {}) {
  const first = parseTransactions(await fetchJson(`${TRANSACTIONS_URL}?limit=${TRANSACTION_PAGE_SIZE}`));
  if (!first.ok) throw new Error("Unexpected data");
  const lists = [first.items];
  const start = addDays(todayYmd, -(TRANSACTION_DAYS - 1));
  const oldest = () => mergeTransactions(lists).at(-1)?.day || "";
  const pages = Math.min(first.pageCount, TRANSACTION_MAX_PAGES);
  for (let page = 2; page <= pages && oldest() > start; page++) {
    try {
      const more = parseTransactions(await fetchJson(`${TRANSACTIONS_URL}?limit=${TRANSACTION_PAGE_SIZE}&page=${page}`));
      if (more.ok) lists.push(more.items);
    } catch {
      break;
    }
  }
  return mergeTransactions(lists);
}

// ---------------------------------------------------------------- fetch

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchJson(url, { tries = 2, timeoutMs = 12000 } = {}) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      // No custom headers: keeps this a "simple" CORS request (no preflight).
      const res = await fetch(url, { signal: ctrl.signal, cache: "no-store" });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      lastErr = err;
      if (i < tries - 1) await sleep(800 * 2 ** i);
    }
  }
  throw lastErr;
}

export async function fetchDay(ymd) {
  const json = await fetchJson(`${SCOREBOARD_URL}?dates=${ymdToEspn(ymd)}`);
  const parsed = parseScoreboard(json);
  if (!parsed.ok) throw new Error("Unexpected data");
  return gamesOnDay(parsed.games, ymd);
}

export async function fetchNuggetsSchedule() {
  const json = await fetchJson(NUGGETS_SCHEDULE_URL);
  const parsed = parseTeamSchedule(json);
  if (!parsed.ok) throw new Error("Unexpected data");
  return parsed.games;
}

// ---------------------------------------------------------------- cache

function storageOrNull() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function readCache(key, storage = storageOrNull()) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const data = JSON.parse(raw);
    return data && (Array.isArray(data.games) || data.summary || Array.isArray(data.items)) ? data : null;
  } catch {
    return null;
  }
}

export function writeCache(key, entry, storage = storageOrNull()) {
  if (!storage) return;
  try {
    storage.setItem(CACHE_PREFIX + key, JSON.stringify(entry));
  } catch {
    // Ignore quota or private-mode failures.
  }
}

// Drop cached scoreboard days older than ~2 weeks so storage doesn't grow forever.
export function pruneCache(storage = storageOrNull(), todayYmd = denverYmd()) {
  if (!storage) return;
  try {
    const cutoff = addDays(todayYmd, -14);
    const ahead = addDays(todayYmd, 21);
    for (let i = storage.length - 1; i >= 0; i--) {
      const k = storage.key(i);
      if (!k || !k.startsWith(CACHE_PREFIX + "day:")) continue;
      const d = k.slice((CACHE_PREFIX + "day:").length);
      if (d < cutoff || d > ahead) storage.removeItem(k);
    }
    // Keep only the 12 most recently viewed game summaries.
    const sums = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (!k || !k.startsWith(CACHE_PREFIX + "summary:")) continue;
      let at = 0;
      try { at = JSON.parse(storage.getItem(k))?.fetchedAt || 0; } catch { at = 0; }
      sums.push([at, k]);
    }
    sums.sort((a, b) => b[0] - a[0]);
    for (const [, k] of sums.slice(12)) storage.removeItem(k);
  } catch {
    // ignore
  }
}

// Decide whether fresh data replaces what is on screen.
// A failed fetch never replaces. An empty result never replaces a non-empty one
// unless the empty result is a genuine "no games" on first load (nothing shown yet).
export function shouldReplace(prevEntry, freshGames, fetchOk) {
  if (!fetchOk) return false;
  if (!prevEntry) return true;
  if (freshGames.length === 0 && prevEntry.games.length > 0) return false;
  return true;
}

// ---------------------------------------------------------------- rendering

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function logoHtml(team) {
  if (!team.logo) return `<span class="logo logo-empty" aria-hidden="true">?</span>`;
  return `<picture class="logo"><source srcset="${esc(team.logoDark)}" media="(prefers-color-scheme: dark)"><img src="${esc(team.logo)}" alt="" width="36" height="36" loading="lazy" decoding="async"></picture>`;
}

function teamRowHtml(team, g, { showScore, side }) {
  const lost = g.state === "post" && !team.winner && (g.away.winner || g.home.winner);
  const nug = team.id === NUGGETS_ID ? " nuggets-team" : "";
  const label = g.neutral ? "" : side === "away" ? "Away" : "Home";
  const meta = [label, team.record].filter(Boolean).join(" · ");
  return `<div class="team${lost ? " lost" : ""}${nug}">
    ${logoHtml(team)}
    <div class="team-name"><span class="name-full">${esc(team.name)}</span><span class="name-short">${esc(team.short)}</span>${meta ? `<span class="team-meta">${esc(meta)}</span>` : ""}</div>
    <div class="score">${showScore ? esc(team.score || "–") : ""}</div>
  </div>`;
}

function scopeLabel(scope, g) {
  if (scope === "national") return "National";
  const team = scope === "home" ? g.home : g.away;
  const who = team.short && team.abbr !== "TBD" ? team.short : scope === "home" ? "Home" : "Away";
  return `${who} (${scope})`;
}

export function broadcastsHtml(g, { compact = false } = {}) {
  if (!g.broadcasts.length) {
    return `<p class="tv none">No broadcast listed</p>`;
  }
  if (compact) {
    const seen = new Set();
    const names = [];
    for (const b of g.broadcasts) {
      if (seen.has(b.name)) continue;
      seen.add(b.name);
      names.push(b.kind === "Radio" ? `${b.name} (radio)` : b.name);
    }
    return `<p class="tv">${esc(names.join(", "))}</p>`;
  }
  const groups = ["national", "home", "away"]
    .map((scope) => {
      const items = g.broadcasts.filter((b) => b.scope === scope);
      if (!items.length) return "";
      const chips = items
        .map((b) => `<span class="chip${b.kind && b.kind !== "TV" ? " chip-stream" : ""}">${esc(b.name)}${b.kind === "Radio" ? " <small>radio</small>" : ""}</span>`)
        .join("");
      return `<div class="tv-group"><span class="tv-scope">${esc(scopeLabel(scope, g))}</span><span class="chips">${chips}</span></div>`;
    })
    .join("");
  return `<div class="tv-list">${groups}</div>`;
}

function leaderLine(label, entries) {
  const v = entries?.length ? entries.map((e) => `${esc(e.name)} <b>${esc(e.value)}</b>`).join(", ") : "—";
  return `<div class="ld-line"><dt>${label}</dt><dd>${v}</dd></div>`;
}

export function leadersHtml(g) {
  const cols = [g.away, g.home]
    .filter((t) => t.leaders)
    .map((t) => `<div class="ld-team"><p class="ld-team-name">${esc(t.short || t.abbr)}</p><dl class="ld-list">${leaderLine("PTS", t.leaders.points)}${leaderLine("REB", t.leaders.rebounds)}${leaderLine("AST", t.leaders.assists)}</dl></div>`)
    .join("");
  const season = [g.away, g.home].some((t) => t.leaders?.season);
  const title = season ? "Season leaders (per game)" : "Game leaders";
  const venue = g.venue ? `<p class="venue">${esc(g.venue)}</p>` : "";
  if (!cols) return `<div class="details-inner"><p class="muted">No leaders listed yet.</p>${venue}</div>`;
  return `<div class="details-inner">
    <p class="details-title">${title}</p>
    <div class="ld-grid">${cols}</div>
    ${venue}
  </div>`;
}

export function scoreCardHtml(g) {
  const s = statusInfo(g);
  const showScore = g.state !== "pre";
  return `<article class="game card${g.nuggets ? " nuggets" : ""}" data-id="${esc(g.id)}">
    <button type="button" class="game-main" aria-haspopup="dialog" aria-controls="game-modal">
      <div class="game-head">
        <span class="st st-${s.kind}">${s.kind === "live" ? `<span class="live-dot" aria-hidden="true"></span>` : ""}${esc(s.text)}</span>
        ${g.nuggets ? `<span class="badge">Nuggets</span>` : ""}
        <span class="more" aria-hidden="true">Box score <svg viewBox="0 0 24 24" width="14" height="14"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M9 6l6 6-6 6"/></svg></span>
      </div>
      <div class="teams">
        ${teamRowHtml(g.away, g, { showScore, side: "away" })}
        ${teamRowHtml(g.home, g, { showScore, side: "home" })}
      </div>
      <div class="game-foot">
        ${broadcastsHtml(g, { compact: true })}
        ${g.note ? `<span class="note">${esc(g.note)}</span>` : ""}
      </div>
    </button>
  </article>`;
}

function nuggetsSide(g) {
  if (g.away.id === NUGGETS_ID) return g.neutral ? "vs" : "@";
  if (g.home.id === NUGGETS_ID) return "vs";
  return "";
}

export function upcomingRowHtml(g, { nuggetsView = false } = {}) {
  const s = statusInfo(g);
  let matchup;
  if (nuggetsView && g.nuggets) {
    const opp = g.away.id === NUGGETS_ID ? g.home : g.away;
    const at = nuggetsSide(g);
    const where = g.neutral ? "Neutral site" : at === "@" ? "Away" : "Home";
    matchup = `<div class="up-match">
      ${logoHtml(opp)}
      <div class="team-name"><span class="up-opp"><span class="at">${esc(at)}</span> ${esc(opp.name)}</span><span class="team-meta">${esc(where)}${opp.record ? ` · ${esc(opp.record)}` : ""}</span></div>
    </div>`;
  } else {
    const sep = g.neutral ? "vs" : "@";
    matchup = `<div class="up-match two">
      <div class="up-team">${logoHtml(g.away)}<span class="up-names"><span>${esc(g.away.short)}</span>${g.neutral ? "" : `<small>Away</small>`}</span></div>
      <span class="sep">${sep}</span>
      <div class="up-team">${logoHtml(g.home)}<span class="up-names"><span>${esc(g.home.short)}</span>${g.neutral ? "" : `<small>Home</small>`}</span></div>
    </div>`;
  }
  const result = g.state !== "pre" ? `<span class="up-score">${esc(g.away.score)}–${esc(g.home.score)}</span>` : "";
  return `<article class="up-row card${g.nuggets ? " nuggets" : ""}" data-id="${esc(g.id)}">
    <button type="button" class="up-open" aria-haspopup="dialog" aria-controls="game-modal">
    <div class="up-time"><span class="st st-${s.kind}">${s.kind === "live" ? `<span class="live-dot" aria-hidden="true"></span>` : ""}${esc(s.text)}</span>${result}</div>
    ${matchup}
    <div class="up-tv">${broadcastsHtml(g)}${g.note ? `<p class="note">${esc(g.note)}</p>` : ""}</div>
    </button>
  </article>`;
}

export function groupByDay(games) {
  const map = new Map();
  for (const g of games) {
    if (!map.has(g.day)) map.set(g.day, []);
    map.get(g.day).push(g);
  }
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

// ---------------------------------------------------------------- game stats panel

const BOX_COLS = [
  ["minutes", "MIN"],
  ["points", "PTS"],
  ["rebounds", "REB"],
  ["assists", "AST"],
  ["steals", "STL"],
  ["blocks", "BLK"],
  ["turnovers", "TO"],
  ["fieldGoalsMade-fieldGoalsAttempted", "FG"],
  ["threePointFieldGoalsMade-threePointFieldGoalsAttempted", "3PT"],
  ["freeThrowsMade-freeThrowsAttempted", "FT"],
  ["plusMinus", "+/-"],
];

function reasonText(r) {
  if (!r) return "DNP";
  const t = r.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()).replace(/'S\b/g, "'s");
  return `DNP – ${t}`;
}

function playerRowHtml(p) {
  const pos = p.pos ? ` <small>${esc(p.pos)}</small>` : "";
  if (p.dnp) {
    return `<tr class="dnp"><th scope="row" class="pl">${esc(p.name)}${pos}</th><td class="dnp-reason" colspan="${BOX_COLS.length}">${esc(reasonText(p.reason))}</td></tr>`;
  }
  const cells = BOX_COLS.map(([key, label]) => `<td${label === "PTS" ? ' class="pts"' : ""}>${esc(p.stats[key] || "–")}</td>`).join("");
  return `<tr><th scope="row" class="pl">${esc(p.name)}${pos}</th>${cells}</tr>`;
}

function groupRowHtml(label) {
  return `<tr class="grp"><th scope="rowgroup" colspan="${BOX_COLS.length + 1}">${esc(label)}</th></tr>`;
}

export function boxScoreHtml(group, team, sideLabel) {
  if (!group || !(group.starters.length || group.bench.length || group.dnp.length)) return "";
  const head = BOX_COLS.map(([, label]) => `<th scope="col">${esc(label)}</th>`).join("");
  const body = [
    group.starters.length ? groupRowHtml("Starters") + group.starters.map(playerRowHtml).join("") : "",
    group.bench.length ? groupRowHtml("Bench") + group.bench.map(playerRowHtml).join("") : "",
    group.dnp.length ? groupRowHtml("Did not play") + group.dnp.map(playerRowHtml).join("") : "",
  ].join("");
  const totals = group.totals
    ? `<tr class="tot"><th scope="row" class="pl">Team</th>${BOX_COLS.map(([key]) => `<td>${esc(group.totals[key] || "")}</td>`).join("")}</tr>`
    : "";
  return `<section class="box">
    <h3 class="gm-h3">${logoHtml(team)}<span>${esc(team.name)}</span>${sideLabel ? `<small>${esc(sideLabel)}</small>` : ""}</h3>
    <div class="scroll" tabindex="0" role="region" aria-label="${esc(team.short)} box score, scroll sideways for more">
      <table class="box-table">
        <thead><tr><th scope="col" class="pl">Player</th>${head}</tr></thead>
        <tbody>${body}</tbody>
        ${totals ? `<tfoot>${totals}</tfoot>` : ""}
      </table>
    </div>
  </section>`;
}

export function lineScoreHtml(away, home, neutral = false) {
  away = { ...(away || {}), linescores: Array.isArray(away?.linescores) ? away.linescores : [] };
  home = { ...(home || {}), linescores: Array.isArray(home?.linescores) ? home.linescores : [] };
  const n = Math.max(away.linescores.length, home.linescores.length);
  if (!n) return "";
  const heads = Array.from({ length: n }, (_, i) => `<th scope="col">${periodHeader(i)}</th>`).join("");
  const row = (t, side) => {
    const cells = Array.from({ length: n }, (_, i) => `<td>${esc(t.linescores[i] ?? "–")}</td>`).join("");
    const label = neutral ? "" : ` <small>${side}</small>`;
    return `<tr><th scope="row" class="pl">${esc(t.abbr || t.short)}${label}</th>${cells}<td class="tot-col">${esc(t.score || "–")}</td></tr>`;
  };
  return `<section class="lines">
    <h3 class="gm-h3 plain">Line score</h3>
    <div class="scroll">
      <table class="line-table">
        <thead><tr><th scope="col" class="pl">Team</th>${heads}<th scope="col" class="tot-col">T</th></tr></thead>
        <tbody>${row(away, "Away")}${row(home, "Home")}</tbody>
      </table>
    </div>
  </section>`;
}

export function teamStatsHtml(rows, away, home) {
  if (!rows?.length) return "";
  const body = rows
    .map((r) => `<tr><td class="ts-away">${esc(r.away)}</td><th scope="row">${esc(r.label)}</th><td class="ts-home">${esc(r.home)}</td></tr>`)
    .join("");
  return `<section class="teamstats">
    <h3 class="gm-h3 plain">Team stats</h3>
    <table class="ts-table">
      <thead><tr><th scope="col" class="ts-away">${esc(away.abbr || away.short)}</th><th scope="col"></th><th scope="col" class="ts-home">${esc(home.abbr || home.short)}</th></tr></thead>
      <tbody>${body}</tbody>
    </table>
  </section>`;
}

// Header of the panel: both teams with scores and status, from the latest scoreboard game
// (kept fresh by the normal refresh) with the summary as a fallback.
export function modalHeaderHtml(g, sum) {
  const away = g?.away || sum?.away || {};
  const home = g?.home || sum?.home || {};
  const s = g ? statusInfo(g) : { kind: sum?.state === "post" ? "final" : sum?.state === "in" ? "live" : "pre", text: sum?.state === "post" ? "Final" : "" };
  const showScore = g ? g.state !== "pre" : sum?.state && sum.state !== "pre";
  const neutral = g ? g.neutral : sum?.neutral;
  const team = (t, side) => {
    const label = neutral ? "" : side;
    const meta = [label, t.record].filter(Boolean).join(" · ");
    return `<div class="gm-team">
      ${logoHtml(t)}
      <span class="gm-team-name">${esc(t.name || t.short || "TBD")}</span>
      ${meta ? `<span class="team-meta">${esc(meta)}</span>` : ""}
      <span class="gm-score">${showScore ? esc(t.score || "–") : ""}</span>
    </div>`;
  };
  const when = g?.start ? `${shortDayFmt.format(ymdAsUtcNoon(g.day || denverYmd(new Date(g.start))))} · ` : "";
  return `<div class="gm-score-head${(g?.nuggets) ? " nuggets" : ""}">
    ${team(away, "Away")}
    <div class="gm-mid">
      <span class="st st-${s.kind}">${s.kind === "live" ? `<span class="live-dot" aria-hidden="true"></span>` : ""}${esc(s.text)}</span>
      <span class="gm-date">${esc(when.replace(/ · $/, ""))}</span>
    </div>
    ${team(home, "Home")}
  </div>`;
}


// ---------------------------------------------------------------- game modal state

function txTeamHtml(team) {
  if (!team) return `<div class="tx-team"><span class="logo logo-empty" aria-hidden="true">?</span></div>`;
  return `<div class="tx-team"><span role="img" aria-label="${esc(team.name)}" title="${esc(team.name)}">${logoHtml(team)}</span><span class="tx-abbr" aria-hidden="true">${esc(team.abbr)}</span></div>`;
}

export function transactionRowHtml(tx) {
  return `<li class="tx-row card${tx.nuggets ? " nuggets" : ""}">
    ${txTeamHtml(tx.team)}
    <p class="tx-desc">${esc(tx.description)}</p>
    ${tx.nuggets ? `<span class="badge">Nuggets</span>` : ""}
  </li>`;
}

// Newest day first; within a day, ESPN's order (already newest first).
export function groupTransactionsByDay(items) {
  const map = new Map();
  for (const tx of items) {
    if (!map.has(tx.day)) map.set(tx.day, []);
    map.get(tx.day).push(tx);
  }
  return [...map.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
}

export function transactionsHtml(items, todayYmd) {
  return groupTransactionsByDay(items)
    .map(([d, list]) => `<section class="day-group"><h3 class="day-group-title">${esc(dayLabel(d, todayYmd))}</h3><ul class="tx-list">${list.map(transactionRowHtml).join("")}</ul></section>`)
    .join("");
}

const modalState = {
  open: false,
  id: null,
  game: null, // scoreboard game (leaders, status, broadcasts)
  summaries: new Map(), // id -> { summary, fetchedAt, stale }
  opener: null,
  pushed: false,
};

function findGameById(id) {
  const pools = [];
  for (const e of state.days.values()) pools.push(e.games || []);
  for (const d of Object.values(state.upcoming?.days || {})) pools.push(d.games || []);
  if (state.nuggets?.games) pools.push(state.nuggets.games);
  for (const games of pools) {
    const g = games.find((x) => x.id === id);
    if (g) return g;
  }
  return null;
}

function summaryKey(id) {
  return `summary:${id}`;
}

function readSummaryCache(id) {
  const c = readCache(summaryKey(id));
  return c && c.summary ? c : null;
}

// Is the fresh summary "worse" than what we have (lost its box score)?
function summaryHasContent(sum) {
  return Boolean(sum && (sum.hasBox || sum.teamStats?.length || sum.nPeriods));
}

const summaryInflight = new Map(); // id -> Promise, so refresh and open don't double-fetch

function loadSummary(id) {
  if (summaryInflight.has(id)) return summaryInflight.get(id);
  const p = (async () => {
    try {
      const sum = await fetchSummary(id);
      const prev = modalState.summaries.get(id) || readSummaryCache(id);
      if (prev && summaryHasContent(prev.summary) && !summaryHasContent(sum)) {
        modalState.summaries.set(id, { ...prev, stale: true });
      } else {
        const entry = { summary: sum, fetchedAt: Date.now(), stale: false };
        modalState.summaries.set(id, entry);
        writeCache(summaryKey(id), entry);
      }
    } catch {
      const prev = modalState.summaries.get(id) || readSummaryCache(id);
      if (prev) modalState.summaries.set(id, { ...prev, stale: true });
    }
  })().finally(() => {
    summaryInflight.delete(id);
  });
  summaryInflight.set(id, p);
  return p;
}

function currentSummaryEntry() {
  if (!modalState.id) return null;
  if (modalState.summaries.has(modalState.id)) return modalState.summaries.get(modalState.id);
  const cached = readSummaryCache(modalState.id);
  if (cached) modalState.summaries.set(modalState.id, cached);
  return cached;
}

function renderGameModal() {
  const modal = $("game-modal");
  if (!modal || !modalState.open) return;
  const g = findGameById(modalState.id) || modalState.game;
  modalState.game = g || modalState.game;
  const entry = currentSummaryEntry();
  const sum = entry?.summary || null;
  $("gm-title").textContent = g
    ? `${g.away.short} ${g.neutral ? "vs" : "at"} ${g.home.short}`
    : sum ? `${sum.away.short} ${sum.neutral ? "vs" : "at"} ${sum.home.short}` : "Game stats";

  const parts = [];
  parts.push(modalHeaderHtml(g, sum));

  const statusBits = [];
  if (entry?.fetchedAt) {
    statusBits.push(`${entry.stale ? "Last updated" : "Updated"} ${formatUpdated(entry.fetchedAt)}`);
  }
  if (entry?.stale) statusBits.push("Refresh failed or returned no data. Still showing the last good stats.");
  if (statusBits.length) parts.push(`<p class="gm-updated${entry?.stale ? " stale" : ""}">${esc(statusBits.join(" · "))}</p>`);

  // Leaders (existing view) at the top.
  if (g) parts.push(`<section class="gm-leaders card">${leadersHtml(g)}</section>`);

  if (!sum) {
    if (summaryInflight.has(modalState.id)) parts.push(`<p class="placeholder card">Loading box score…</p>`);
    else parts.push(`<p class="placeholder card">Couldn't load the box score. It will retry on the next refresh.</p>`);
  } else {
    const away = sum.away?.abbr || sum.away?.id ? sum.away : g?.away || sum.away;
    const home = sum.home?.abbr || sum.home?.id ? sum.home : g?.home || sum.home;
    // Prefer scoreboard scores for the line-score total when available.
    const lineAway = { ...away, score: g?.away?.score && g.state !== "pre" ? g.away.score : away.score };
    const lineHome = { ...home, score: g?.home?.score && g.state !== "pre" ? g.home.score : home.score };
    parts.push(lineScoreHtml(lineAway, lineHome, g ? g.neutral : sum.neutral));

    const gameState = g?.state || sum.state;
    if (sum.hasBox) {
      const neutral = g ? g.neutral : sum.neutral;
      parts.push(boxScoreHtml(sum.players.away, away, neutral ? "" : "Away"));
      parts.push(boxScoreHtml(sum.players.home, home, neutral ? "" : "Home"));
    } else if (gameState === "pre") {
      parts.push(`<p class="placeholder card">The box score will appear once the game starts.</p>`);
    } else {
      parts.push(`<p class="placeholder card">No player stats listed for this game.</p>`);
    }
    parts.push(teamStatsHtml(sum.teamStats, away, home));
  }

  if (g) {
    parts.push(`<section class="gm-tv"><h3 class="gm-h3 plain">Broadcast</h3>${broadcastsHtml(g)}</section>`);
  }
  const body = $("gm-body");
  // Keep the scroll position when refreshing in place.
  const top = body.scrollTop;
  const scrolls = [...body.querySelectorAll(".scroll")].map((el) => el.scrollLeft);
  body.innerHTML = parts.filter(Boolean).join("");
  body.scrollTop = top;
  body.querySelectorAll(".scroll").forEach((el, i) => { if (scrolls[i]) el.scrollLeft = scrolls[i]; });
}

function openGameModal(id, opener) {
  if (!id) return;
  const modal = $("game-modal");
  modalState.open = true;
  modalState.id = id;
  modalState.game = findGameById(id);
  modalState.opener = opener || document.activeElement;
  renderGameModal();
  if (!modal.open) {
    if (typeof modal.showModal === "function") modal.showModal();
    else modal.setAttribute("open", "");
  }
  document.documentElement.classList.add("modal-open");
  try {
    history.pushState({ nbaGameModal: id }, "");
    modalState.pushed = true;
  } catch {
    modalState.pushed = false;
  }
  $("gm-close").focus({ preventScroll: true });
  loadSummary(id).then(() => renderGameModal());
}

function closeGameModal({ fromPop = false } = {}) {
  if (!modalState.open) return;
  const modal = $("game-modal");
  modalState.open = false;
  if (modal.open) modal.close();
  document.documentElement.classList.remove("modal-open");
  if (modalState.pushed && !fromPop) {
    modalState.pushed = false;
    history.back();
  } else {
    modalState.pushed = false;
  }
  const opener = modalState.opener;
  modalState.opener = null;
  if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- app

const isBrowser = typeof document !== "undefined" && typeof window !== "undefined";

const state = {
  view: "scores",
  day: null,
  followToday: true,
  upcomingNuggets: false,
  days: new Map(), // ymd -> { games, fetchedAt, stale }
  upcoming: null, // { days: { ymd: {games, fetchedAt} }, failed: [ymd] }
  nuggets: null, // { games, fetchedAt }
  transactionsNuggets: false,
  transactions: null, // { items, fetchedAt, stale }
  timer: null,
  busy: false,
};

function $(id) {
  return document.getElementById(id);
}

function setUpdated(text) {
  const el = $("updated");
  if (el) el.textContent = text;
}

function setStatus(text) {
  const el = $("status");
  if (!el) return;
  el.hidden = !text;
  el.textContent = text || "";
}

function readHash() {
  const h = (location.hash || "").replace(/^#\/?/, "");
  const [view, arg] = h.split("/");
  if (view === "upcoming" || view === "nuggets") {
    state.view = "upcoming";
    state.upcomingNuggets = view === "nuggets";
  } else if (view === "transactions" || view === "transactions-nuggets") {
    state.view = "transactions";
    state.transactionsNuggets = view === "transactions-nuggets";
  } else {
    state.view = "scores";
    if (/^\d{4}-\d{2}-\d{2}$/.test(arg || "")) {
      state.day = arg;
      state.followToday = arg === denverYmd();
    }
  }
}

function writeHash() {
  let h = "#scores";
  if (state.view === "upcoming") h = state.upcomingNuggets ? "#nuggets" : "#upcoming";
  else if (state.view === "transactions") h = state.transactionsNuggets ? "#transactions-nuggets" : "#transactions";
  else if (!state.followToday) h = `#scores/${state.day}`;
  if (location.hash !== h) history.replaceState(null, "", h);
}

function getDayEntry(ymd) {
  if (state.days.has(ymd)) return state.days.get(ymd);
  const cached = readCache(`day:${ymd}`);
  if (cached) {
    cached.fromCache = true;
    state.days.set(ymd, cached);
    return cached;
  }
  return null;
}

async function loadDay(ymd) {
  const prev = getDayEntry(ymd);
  try {
    const games = await fetchDay(ymd);
    if (shouldReplace(prev, games, true)) {
      const entry = { games, fetchedAt: Date.now(), stale: false };
      state.days.set(ymd, entry);
      writeCache(`day:${ymd}`, entry);
      return { ok: true };
    }
    // Empty refresh while we have good data: keep it.
    prev.stale = true;
    return { ok: false, reason: "empty refresh" };
  } catch (err) {
    if (prev) prev.stale = true;
    return { ok: false, reason: err?.message || String(err) };
  }
}

function renderScores() {
  const today = denverYmd();
  const ymd = state.day;
  $("day-label").textContent = dayLabel(ymd, today);
  $("today-btn").disabled = ymd === today;
  const box = $("games");
  const entry = getDayEntry(ymd);
  if (!entry) {
    box.innerHTML = `<p class="placeholder card">Loading scores…</p>`;
    setUpdated("Loading…");
    return;
  }
  if (!entry.games.length) {
    box.innerHTML = `<p class="placeholder card">No NBA games ${ymd === today ? "today" : `on ${shortDayFmt.format(ymdAsUtcNoon(ymd))}`}.</p>`;
  } else {
    box.innerHTML = entry.games.map((g) => scoreCardHtml(g)).join("");
  }
  const when = formatUpdated(entry.fetchedAt);
  if (entry.stale) {
    setUpdated(`Last updated ${when}`);
    setStatus(`Refresh failed or returned no data. Still showing the scores from ${when}.`);
  } else {
    setUpdated(`Updated ${when}`);
    setStatus("");
  }
}

async function loadUpcoming() {
  const today = denverYmd();
  const days = Array.from({ length: UPCOMING_DAYS }, (_, i) => addDays(today, i));
  const results = await Promise.allSettled(days.map((d) => fetchDay(d)));
  const prev = state.upcoming || readCache("upcoming") || { days: {} };
  const next = { days: { ...prev.days }, failed: [], fetchedAt: prev.fetchedAt || 0 };
  let anyOk = false;
  results.forEach((r, i) => {
    const d = days[i];
    const prevDay = prev.days[d] ? { games: prev.days[d].games } : null;
    if (r.status === "fulfilled" && shouldReplace(prevDay, r.value, true)) {
      next.days[d] = { games: r.value, fetchedAt: Date.now() };
      anyOk = true;
    } else {
      next.failed.push(d);
    }
  });
  // Keep only the window.
  for (const k of Object.keys(next.days)) if (!days.includes(k)) delete next.days[k];
  if (anyOk) next.fetchedAt = Date.now();
  next.window = days;
  state.upcoming = next;
  if (anyOk) writeCache("upcoming", next);
}

async function loadNuggets() {
  const prev = state.nuggets || readCache("nuggets");
  try {
    const games = await fetchNuggetsSchedule();
    if (shouldReplace(prev, games, true)) {
      state.nuggets = { games, fetchedAt: Date.now(), stale: false };
      writeCache("nuggets", state.nuggets);
    } else if (prev) {
      state.nuggets = { ...prev, stale: true };
    }
  } catch {
    if (prev) state.nuggets = { ...prev, stale: true };
    else state.nuggets = { games: [], fetchedAt: 0, stale: true, missing: true };
  }
}

function renderUpcoming() {
  const today = denverYmd();
  const box = $("upcoming");
  const nug = state.upcomingNuggets;
  $("filter-all").setAttribute("aria-pressed", nug ? "false" : "true");
  $("filter-nuggets").setAttribute("aria-pressed", nug ? "true" : "false");
  $("upcoming-label").textContent = nug ? "Nuggets schedule" : "Next 7 days";

  if (nug) {
    const entry = state.nuggets || readCache("nuggets");
    if (entry && !state.nuggets) state.nuggets = entry;
    $("upcoming-caption").textContent = "Remaining 2026-27 games, with every broadcast ESPN lists. Times MT.";
    if (!entry) {
      box.innerHTML = `<p class="placeholder card">Loading Nuggets schedule…</p>`;
      setUpdated("Loading…");
      return;
    }
    const games = entry.games.filter((g) => g.state !== "post" && g.day >= today);
    if (!games.length) {
      box.innerHTML = `<p class="placeholder card">${entry.missing ? "Couldn't load the Nuggets schedule." : "No upcoming Nuggets games listed."}</p>`;
    } else {
      box.innerHTML = groupByDay(games)
        .map(([d, gs]) => `<section class="day-group"><h3 class="day-group-title">${esc(shortDayLabel(d, today))}</h3>${gs.map((g) => upcomingRowHtml(g, { nuggetsView: true })).join("")}</section>`)
        .join("");
    }
    const when = formatUpdated(entry.fetchedAt);
    setUpdated(when ? `${entry.stale ? "Last updated" : "Updated"} ${when}` : "");
    setStatus(entry.stale && !entry.missing ? `Refresh failed or returned no data. Still showing the schedule from ${when}.` : "");
    return;
  }

  const up = state.upcoming || readCache("upcoming");
  if (up && !state.upcoming) state.upcoming = up;
  const days = Array.from({ length: UPCOMING_DAYS }, (_, i) => addDays(today, i));
  $("upcoming-caption").textContent = `${shortDayFmt.format(ymdAsUtcNoon(days[0]))} – ${shortDayFmt.format(ymdAsUtcNoon(days[days.length - 1]))}. All times MT. Nuggets games are highlighted.`;
  if (!up) {
    box.innerHTML = `<p class="placeholder card">Loading upcoming games…</p>`;
    setUpdated("Loading…");
    return;
  }
  box.innerHTML = days
    .map((d) => {
      const entry = up.days?.[d];
      let body;
      if (!entry) body = `<p class="placeholder card">Couldn't load this day yet.</p>`;
      else if (!entry.games.length) body = `<p class="placeholder card small">No NBA games.</p>`;
      else body = sortGames(entry.games).map((g) => upcomingRowHtml(g)).join("");
      return `<section class="day-group"><h3 class="day-group-title">${esc(shortDayLabel(d, today))}</h3>${body}</section>`;
    })
    .join("");
  const when = formatUpdated(up.fetchedAt);
  const failed = (up.failed || []).length;
  setUpdated(when ? `${failed ? "Last updated" : "Updated"} ${when}` : "");
  setStatus(failed ? `Refresh failed or returned no data${failed === days.length ? "" : ` for ${failed} of ${days.length} days`}. Still showing the last good data${when ? ` from ${when}` : ""}.` : "");
}

async function loadTransactions() {
  const prev = state.transactions || readCache("transactions");
  try {
    const items = await fetchTransactions();
    if (shouldReplace(prev ? { games: prev.items } : null, items, true)) {
      state.transactions = { items, fetchedAt: Date.now(), stale: false };
      writeCache("transactions", state.transactions);
    } else if (prev) {
      state.transactions = { ...prev, stale: true };
    }
  } catch {
    if (prev) state.transactions = { ...prev, stale: true };
    else state.transactions = { items: [], fetchedAt: 0, stale: true, missing: true };
  }
}

function renderTransactions() {
  const today = denverYmd();
  const box = $("transactions");
  const nug = state.transactionsNuggets;
  $("tx-filter-all").setAttribute("aria-pressed", nug ? "false" : "true");
  $("tx-filter-nuggets").setAttribute("aria-pressed", nug ? "true" : "false");
  $("tx-label").textContent = nug ? "Nuggets transactions · last 7 days" : "Transactions · last 7 days";
  const days = Array.from({ length: TRANSACTION_DAYS }, (_, i) => addDays(today, i - (TRANSACTION_DAYS - 1)));
  const range = `${shortDayFmt.format(ymdAsUtcNoon(days[0]))} – ${shortDayFmt.format(ymdAsUtcNoon(days[days.length - 1]))}`;
  $("tx-caption").textContent = `${range}. Trades, signings, waivers and assignments from ESPN, newest first.${nug ? "" : " Nuggets moves are highlighted."}`;

  const entry = state.transactions || readCache("transactions");
  if (entry && !state.transactions) state.transactions = entry;
  if (!entry) {
    box.innerHTML = `<p class="placeholder card">Loading transactions…</p>`;
    setUpdated("Loading…");
    return;
  }
  const week = transactionsInWindow(entry.items, today);
  const shown = nug ? week.filter((tx) => tx.nuggets) : week;
  if (!shown.length) {
    let msg;
    if (entry.missing) msg = "Couldn't load transactions.";
    else if (nug) {
      const last = entry.items.find((tx) => tx.nuggets);
      msg = `No Nuggets transactions in the last 7 days.${last ? ` Most recent Nuggets move listed by ESPN: ${shortDayLabel(last.day, today)}: ${last.description}` : ""}`;
    } else msg = "No NBA transactions listed for the last 7 days.";
    box.innerHTML = `<p class="placeholder card">${esc(msg)}</p>`;
  } else {
    box.innerHTML = transactionsHtml(shown, today);
  }
  const when = formatUpdated(entry.fetchedAt);
  setUpdated(when ? `${entry.stale ? "Last updated" : "Updated"} ${when}` : "Couldn't load transactions");
  setStatus(entry.stale && !entry.missing ? `Refresh failed or returned no data. Still showing the transactions from ${when}.` : "");
}

function renderTabs() {
  for (const b of document.querySelectorAll(".tab")) {
    const on = b.dataset.view === state.view;
    b.setAttribute("aria-selected", on ? "true" : "false");
    b.tabIndex = on ? 0 : -1;
    // On narrow phones the tab strip can scroll; keep the selected tab visible.
    if (on) {
      const strip = b.closest(".tabs");
      if (strip && strip.scrollWidth > strip.clientWidth) {
        const left = b.offsetLeft - strip.offsetLeft;
        if (left < strip.scrollLeft) strip.scrollLeft = left;
        else if (left + b.offsetWidth > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = left + b.offsetWidth - strip.clientWidth;
      }
    }
  }
  $("view-scores").hidden = state.view !== "scores";
  $("view-upcoming").hidden = state.view !== "upcoming";
  $("view-transactions").hidden = state.view !== "transactions";
}

function render() {
  renderTabs();
  if (state.view === "scores") renderScores();
  else if (state.view === "transactions") renderTransactions();
  else renderUpcoming();
}

function currentGamesForRefresh() {
  if (state.view === "scores") return getDayEntry(state.day)?.games || [];
  if (state.upcomingNuggets) return state.nuggets?.games || [];
  return Object.values(state.upcoming?.days || {}).flatMap((d) => d.games || []);
}

function scheduleNext() {
  clearTimeout(state.timer);
  const openGame = modalState.open ? findGameById(modalState.id) || modalState.game : null;
  const live = hasLive(currentGamesForRefresh()) || openGame?.state === "in" || (modalState.open && currentSummaryEntry()?.summary?.state === "in");
  const ms = live ? LIVE_REFRESH_MS : IDLE_REFRESH_MS;
  state.timer = setTimeout(() => refresh(), ms);
}

async function refresh() {
  if (state.busy) return;
  state.busy = true;
  const btn = $("refresh");
  btn?.classList.add("busy");
  btn?.setAttribute("disabled", "");
  try {
    const today = denverYmd();
    if (state.followToday && state.view === "scores") state.day = today;
    if (state.view === "scores") {
      await loadDay(state.day);
    } else if (state.view === "transactions") {
      await loadTransactions();
    } else if (state.upcomingNuggets) {
      await loadNuggets();
    } else {
      await loadUpcoming();
    }
    render();
    if (modalState.open && modalState.id) {
      await loadSummary(modalState.id);
      renderGameModal();
    }
  } finally {
    state.busy = false;
    btn?.classList.remove("busy");
    btn?.removeAttribute("disabled");
    scheduleNext();
  }
}

function setView(view) {
  if (state.view === view) return;
  state.view = view;
  writeHash();
  render();
  refresh();
}

function setDay(ymd, { follow = false } = {}) {
  state.day = ymd;
  state.followToday = follow || ymd === denverYmd();
  writeHash();
  render();
  refresh();
}

function boot() {
  state.day = denverYmd();
  readHash();
  pruneCache();

  $("refresh").addEventListener("click", () => refresh());
  $("prev-day").addEventListener("click", () => setDay(addDays(state.day, -1)));
  $("next-day").addEventListener("click", () => setDay(addDays(state.day, 1)));
  $("today-btn").addEventListener("click", () => setDay(denverYmd(), { follow: true }));
  for (const b of document.querySelectorAll(".tab")) b.addEventListener("click", () => setView(b.dataset.view));
  $("filter-all").addEventListener("click", () => {
    if (!state.upcomingNuggets) return;
    state.upcomingNuggets = false;
    writeHash();
    render();
    refresh();
  });
  $("filter-nuggets").addEventListener("click", () => {
    if (state.upcomingNuggets) return;
    state.upcomingNuggets = true;
    writeHash();
    render();
    refresh();
  });
  $("tx-filter-all").addEventListener("click", () => {
    if (!state.transactionsNuggets) return;
    state.transactionsNuggets = false;
    writeHash();
    render();
  });
  $("tx-filter-nuggets").addEventListener("click", () => {
    if (state.transactionsNuggets) return;
    state.transactionsNuggets = true;
    writeHash();
    render();
  });
  $("games").addEventListener("click", (e) => {
    const btn = e.target.closest(".game-main");
    if (!btn) return;
    openGameModal(btn.closest(".game").dataset.id, btn);
  });
  $("upcoming").addEventListener("click", (e) => {
    const btn = e.target.closest(".up-open");
    if (!btn) return;
    openGameModal(btn.closest(".up-row").dataset.id, btn);
  });
  const modal = $("game-modal");
  $("gm-close").addEventListener("click", () => closeGameModal());
  modal.addEventListener("click", (e) => {
    // Click on the backdrop (outside the panel) closes.
    if (e.target === modal) closeGameModal();
  });
  modal.addEventListener("cancel", (e) => {
    // Esc key: let the dialog close, then clean up our state.
    e.preventDefault();
    closeGameModal();
  });
  modal.addEventListener("close", () => {
    if (modalState.open) closeGameModal();
  });
  window.addEventListener("hashchange", () => {
    readHash();
    render();
    refresh();
  });
  window.addEventListener("popstate", () => {
    // Back button closes the game panel instead of leaving the page.
    if (modalState.open) closeGameModal({ fromPop: true });
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") refresh();
  });

  render(); // show cached data immediately
  refresh();
}

if (isBrowser) {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
}
