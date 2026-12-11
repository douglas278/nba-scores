// NBA Scores: static page that reads ESPN's public scoreboard and team schedule JSON
// directly in the browser (both send Access-Control-Allow-Origin: *).

export const TZ = "America/Denver";
export const NUGGETS_ID = "7";
export const SCOREBOARD_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard";
export const NUGGETS_SCHEDULE_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/7/schedule";
export const SUMMARY_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary";
export const TRANSACTIONS_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/transactions";
export const NEWS_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/news";
export const ROSTER_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams";
export const STANDINGS_URL = "https://site.web.api.espn.com/apis/v2/sports/basketball/nba/standings";
export const ATHLETE_URL = "https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes";
// Transactions: one request with a big limit returns the whole feed (454 entries, back to January).
const TRANSACTION_PAGE_SIZE = 1000;
const TRANSACTION_MAX_PAGES = 10;
// Upcoming: ESPN's scoreboard accepts a whole month (dates=YYYYMM); limit=1000 lifts its
// default 100-event cap so a full month comes back in one request.
const UPCOMING_MAX_MONTHS = 10; // safety stop; the NBA season spans about 7 months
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
      .map((l) => ({ id: String(l?.athlete?.id ?? ""), name: l?.athlete?.shortName || l?.athlete?.displayName || "", value: str(l?.displayValue) }))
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
    id: String(a?.athlete?.id ?? ""),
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
// ---------------------------------------------------------------- odds
// ESPN's game summary carries the sportsbook line in `pickcenter` (one entry, DraftKings).
// Its top-level details / overUnder / moneyLine equal the `close` (pregame closing) values;
// `open` holds the opening line, and `live` appears only while a game is in progress
// (and can be "OFF" when the book has suspended betting).

function oddsStr(v) {
  if (v == null) return "";
  const t = String(v).trim();
  return !t || /^(off|n\/a|-)$/i.test(t) ? "" : t;
}

function fmtMoneyline(v) {
  const t = oddsStr(v);
  if (!t) return "";
  if (/^even$/i.test(t)) return "EVEN";
  const n = Number(t);
  if (!Number.isFinite(n)) return "";
  return n > 0 ? `+${n}` : String(n);
}

// Signed spread line for one team, like "-4.5", "+4.5", "PK".
function fmtSpreadLine(v) {
  const t = oddsStr(v).replace(/^[ou]/i, "");
  if (!t) return "";
  if (/^(pk|even)$/i.test(t) || Number(t) === 0) return "PK";
  const n = Number(t);
  if (!Number.isFinite(n)) return "";
  return n > 0 && !t.startsWith("+") ? `+${t}` : t;
}

function fmtTotalLine(v) {
  if (v == null || v === "") return "";
  const t = oddsStr(v).replace(/^[ou]\s*/i, "");
  return t && Number.isFinite(Number(t)) ? t : "";
}

// One set of lines (open, close or live) from a pickcenter entry.
function oddsSet(pc, when, awayAbbr, homeAbbr) {
  const ps = pc?.pointSpread || {};
  const ml = pc?.moneyline || {};
  const tot = pc?.total || {};
  const awayLine = fmtSpreadLine(ps.away?.[when]?.line);
  const homeLine = fmtSpreadLine(ps.home?.[when]?.line);
  // Prefer the signed home line to decide the favorite; fall back to the away line.
  let spread = "";
  if (homeLine === "PK" || awayLine === "PK") spread = "PK";
  else if (homeLine) spread = homeLine.startsWith("-") ? `${homeAbbr} ${homeLine}` : `${awayAbbr} -${homeLine.replace(/^\+/, "")}`;
  else if (awayLine) spread = awayLine.startsWith("-") ? `${awayAbbr} ${awayLine}` : `${homeAbbr} -${awayLine.replace(/^\+/, "")}`;
  const total = fmtTotalLine(tot.over?.[when]?.line) || fmtTotalLine(tot.under?.[when]?.line);
  const mlAway = fmtMoneyline(ml.away?.[when]?.odds);
  const mlHome = fmtMoneyline(ml.home?.[when]?.odds);
  if (!spread && !total && !mlAway && !mlHome) return null;
  return { spread, total, mlAway, mlHome };
}

export function parseOdds(json, away, home) {
  const list = Array.isArray(json?.pickcenter) ? json.pickcenter : [];
  const awayAbbr = away?.abbr || away?.short || "Away";
  const homeAbbr = home?.abbr || home?.short || "Home";
  for (const pc of list) {
    if (!pc || typeof pc !== "object") continue;
    let main = oddsSet(pc, "close", awayAbbr, homeAbbr);
    if (!main) {
      // Older shape without open/close: top-level fields.
      const details = oddsStr(pc.details);
      const total = fmtTotalLine(pc.overUnder);
      const mlAway = fmtMoneyline(pc.awayTeamOdds?.moneyLine);
      const mlHome = fmtMoneyline(pc.homeTeamOdds?.moneyLine);
      if (details || total || mlAway || mlHome) main = { spread: details.toUpperCase() === "EVEN" ? "PK" : details, total, mlAway, mlHome };
    } else if (!main.spread && oddsStr(pc.details)) {
      main.spread = oddsStr(pc.details);
    }
    if (!main) continue;
    return {
      provider: oddsStr(pc.provider?.name),
      main,
      open: oddsSet(pc, "open", awayAbbr, homeAbbr),
      live: oddsSet(pc, "live", awayAbbr, homeAbbr),
    };
  }
  return null;
}

function sameOdds(a, b) {
  if (!a || !b) return false;
  return ["spread", "total", "mlAway", "mlHome"].every((k) => (a[k] || "") === (b[k] || ""));
}

export function oddsHtml(odds, away, home, state) {
  if (!odds?.main) return "";
  const awayAbbr = away?.abbr || away?.short || "Away";
  const homeAbbr = home?.abbr || home?.short || "Home";
  const ml = (set) => {
    const parts = [];
    if (set.mlAway) parts.push(`${awayAbbr} ${set.mlAway}`);
    if (set.mlHome) parts.push(`${homeAbbr} ${set.mlHome}`);
    return parts.map((p) => `<span>${esc(p)}</span>`).join("");
  };
  const hasOpen = odds.open && !sameOdds(odds.open, odds.main);
  const hasLive = state === "in" && odds.live;
  const rowLabel = state === "pre" ? "Current" : state === "in" ? "Pregame" : "Closing";
  const rows = [];
  if (hasOpen) rows.push(["Open", odds.open]);
  rows.push([rowLabel, odds.main]);
  if (hasLive) rows.push(["Live", odds.live]);
  const multi = rows.length > 1;
  const cell = (v) => `<td>${v ? esc(v) : ""}</td>`;
  const mlCell = (set) => `<td class="odds-ml">${ml(set)}</td>`;
  const body = rows
    .map(([label, set]) => `<tr class="odds-${label.toLowerCase()}"><th scope="row" class="odds-when">${multi ? esc(label) : ""}</th>${cell(set.spread)}${cell(set.total)}${mlCell(set)}</tr>`)
    .join("");
  const provider = odds.provider ? ` <small>${esc(odds.provider)}</small>` : "";
  return `<section class="odds card">
    <h3 class="gm-h3 plain">Las Vegas odds${provider}</h3>
    <table class="odds-table${multi ? " odds-multi" : ""}">
      <thead><tr><th scope="col" class="odds-when"></th><th scope="col">Spread</th><th scope="col">Over/Under</th><th scope="col">Moneyline</th></tr></thead>
      <tbody>${body}</tbody>
    </table>
  </section>`;
}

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
    odds: parseOdds(json, away, home),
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


// Fetches every page of the transactions feed (normally one page with limit=1000).
export async function fetchTransactions() {
  const first = parseTransactions(await fetchJson(`${TRANSACTIONS_URL}?limit=${TRANSACTION_PAGE_SIZE}`));
  if (!first.ok) throw new Error("Unexpected data");
  const lists = [first.items];
  const pages = Math.min(first.pageCount, TRANSACTION_MAX_PAGES);
  if (pages > 1) {
    const rest = await Promise.allSettled(
      Array.from({ length: pages - 1 }, (_, i) => fetchJson(`${TRANSACTIONS_URL}?limit=${TRANSACTION_PAGE_SIZE}&page=${i + 2}`).then(parseTransactions)),
    );
    for (const r of rest) if (r.status === "fulfilled" && r.value.ok) lists.push(r.value.items);
  }
  return { items: mergeTransactions(lists), complete: lists.length >= first.pageCount || lists.length >= TRANSACTION_MAX_PAGES };
}

// "YYYY-MM" month arithmetic.
export function addMonths(ym, n) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export async function fetchMonth(ym) {
  const json = await fetchJson(`${SCOREBOARD_URL}?dates=${ym.replace("-", "")}&limit=1000`, { timeoutMs: 20000 });
  const parsed = parseScoreboard(json);
  if (!parsed.ok) throw new Error("Unexpected data");
  return parsed.games;
}

// ---------------------------------------------------------------- news

const NEWS_LIMIT = 50;
// ESPN's team news feed also tags league-wide roundups (power rankings, mock drafts) with
// every team. Keep those in Nuggets only only if they actually mention the Nuggets.
const NUGGETS_WORDS = /\b(Nuggets|Denver)\b/i;

function newsTeams(a) {
  const ids = new Set();
  for (const c of a?.categories || []) {
    if (c?.type !== "team") continue;
    const id = c.team && typeof c.team === "object" ? c.team.id : c.teamId;
    if (id != null) ids.add(String(id));
  }
  return [...ids];
}

// NBA teams tagged on a news story (ids 1-30), with abbreviation for a clickable logo.
function newsTeamInfos(a) {
  const out = [];
  const seen = new Set();
  for (const c of a?.categories || []) {
    if (c?.type !== "team" || !c.team || typeof c.team !== "object") continue;
    const id = String(c.team.id ?? "");
    if (!/^\d+$/.test(id) || Number(id) > 30 || seen.has(id)) continue;
    seen.add(id);
    const abbr = c.team.abbreviation || "";
    out.push({ id, abbr, name: c.team.description || abbr, logo: logoFor({ abbreviation: abbr }, false), logoDark: logoFor({ abbreviation: abbr }, true) });
  }
  return out;
}

// Athletes ESPN tags on a story (category type "athlete" with an athleteId).
function newsAthletes(a) {
  const out = [];
  const seen = new Set();
  for (const c of a?.categories || []) {
    if (c?.type !== "athlete") continue;
    // Only NBA players (uid "s:40~l:46~a:<id>"). ESPN also tags college prospects, football
    // and media personalities, whose ids don't open in the NBA player panel.
    if (!/^s:40~l:46~a:\d+$/.test(String(c.uid || ""))) continue;
    const id = String(c.athleteId ?? c.athlete?.id ?? "");
    const name = String(c.description || c.athlete?.description || "").trim();
    if (!/^\d+$/.test(id) || !name || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name });
  }
  return out;
}

function newsImage(a) {
  const imgs = Array.isArray(a?.images) ? a.images.filter((i) => typeof i?.url === "string" && /^https:\/\//.test(i.url)) : [];
  if (!imgs.length) return "";
  const pick = imgs.find((i) => i.type === "header") || imgs[0];
  return pick.url;
}

function newsLink(a) {
  const href = a?.links?.web?.href || a?.links?.mobile?.href || "";
  return typeof href === "string" && /^https?:\/\//.test(href) ? href.replace(/^http:\/\//, "https://") : "";
}

export function parseNews(json) {
  if (!json || !Array.isArray(json.articles)) return { ok: false, items: [] };
  const items = [];
  for (const a of json.articles) {
    const headline = typeof a?.headline === "string" ? a.headline.trim() : "";
    const d = new Date(a?.published || a?.lastModified);
    if (!headline || Number.isNaN(d.getTime())) continue;
    // ESPN recaps start with a dash ("— Nikola Jokic had..."), and video clips repeat the headline.
    let description = typeof a?.description === "string" ? a.description.replace(/^\s*[—–-]+\s*/, "").trim() : "";
    if (description === headline) description = "";
    const teams = newsTeams(a);
    const item = {
      id: String(a?.id ?? a?.dataSourceIdentifier ?? headline),
      headline,
      description,
      published: d.toISOString(),
      image: newsImage(a),
      link: newsLink(a),
      video: a?.type === "Media",
      byline: typeof a?.byline === "string" ? a.byline.trim() : "",
      teams,
      teamInfos: newsTeamInfos(a),
      athletes: newsAthletes(a),
    };
    // Tagged with the Nuggets and no more than a couple of other NBA teams, or it says
    // "Nuggets"/"Denver". A passing mention of Jokic in a league-wide story doesn't count.
    const nbaTeams = teams.filter((id) => /^\d+$/.test(id) && Number(id) <= 30);
    item.nuggets = NUGGETS_WORDS.test(`${headline} ${description}`) || (teams.includes(NUGGETS_ID) && nbaTeams.length <= 2);
    items.push(item);
  }
  return { ok: true, items };
}

// Newest first; exact duplicate stories (same id) dropped.
export function sortNews(lists) {
  const seen = new Set();
  const out = [];
  for (const it of lists.flat()) {
    if (seen.has(it.id)) continue;
    seen.add(it.id);
    out.push(it);
  }
  return out.sort((a, b) => (a.published < b.published ? 1 : a.published > b.published ? -1 : 0));
}

export async function fetchNews(nuggets = false) {
  const url = `${NEWS_URL}?limit=${NEWS_LIMIT}${nuggets ? `&team=${NUGGETS_ID}` : ""}`;
  const parsed = parseNews(await fetchJson(url));
  if (!parsed.ok) throw new Error("Unexpected data");
  return sortNews([parsed.items]);
}

const dateTimeFmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

// "Just now", "5m ago", "2h ago", "3d ago"
export function relativeTime(iso, nowMs = Date.now()) {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const diff = nowMs - t;
  if (diff < 60 * 1000) return "Just now";
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export function publishedMT(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${dateTimeFmt.format(d)} MT`;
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
    return data && (Array.isArray(data.games) || data.summary || Array.isArray(data.items) || data.data || data.months || Array.isArray(data.conferences)) ? data : null;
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

// Marks an element as a team link (opens the team panel). Spans with role=link are used
// because team names often sit inside the game-card <button>, where a nested button or
// <a> would be invalid HTML.
function teamAttrs(team) {
  const id = String(team?.id ?? "");
  if (!/^\d+$/.test(id) || !team?.abbr || team.abbr === "TBD") return "";
  return ` data-team-id="${esc(id)}" role="link" tabindex="0" title="${esc(team.name || team.abbr)}: roster and standings"`;
}

function playerAttrs(id, name) {
  const pid = String(id ?? "");
  if (!/^\d+$/.test(pid)) return "";
  return ` data-player-id="${esc(pid)}" role="link" tabindex="0" title="${esc(name || "Player")}: player stats"`;
}

function teamRowHtml(team, g, { showScore, side }) {
  const lost = g.state === "post" && !team.winner && (g.away.winner || g.home.winner);
  const nug = team.id === NUGGETS_ID ? " nuggets-team" : "";
  const label = g.neutral ? "" : side === "away" ? "Away" : "Home";
  const meta = [label, team.record].filter(Boolean).join(" · ");
  return `<div class="team${lost ? " lost" : ""}${nug}"${teamAttrs(team)}>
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
  const v = entries?.length ? entries.map((e) => `<span class="entity-link"${playerAttrs(e.id, e.name)}>${esc(e.name)}</span> <b>${esc(e.value)}</b>`).join(", ") : "—";
  return `<div class="ld-line"><dt>${label}</dt><dd>${v}</dd></div>`;
}

export function leadersHtml(g) {
  const cols = [g.away, g.home]
    .filter((t) => t.leaders)
    .map((t) => `<div class="ld-team"><p class="ld-team-name"><span class="entity-link"${teamAttrs(t)}>${esc(t.short || t.abbr)}</span></p><dl class="ld-list">${leaderLine("PTS", t.leaders.points)}${leaderLine("REB", t.leaders.rebounds)}${leaderLine("AST", t.leaders.assists)}</dl></div>`)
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
    matchup = `<div class="up-match"${teamAttrs(opp)}>
      ${logoHtml(opp)}
      <div class="team-name"><span class="up-opp"><span class="at">${esc(at)}</span> ${esc(opp.name)}</span><span class="team-meta">${esc(where)}${opp.record ? ` · ${esc(opp.record)}` : ""}</span></div>
    </div>`;
  } else {
    const sep = g.neutral ? "vs" : "@";
    matchup = `<div class="up-match two">
      <div class="up-team"${teamAttrs(g.away)}>${logoHtml(g.away)}<span class="up-names"><span>${esc(g.away.short)}</span>${g.neutral ? "" : `<small>Away</small>`}</span></div>
      <span class="sep">${sep}</span>
      <div class="up-team"${teamAttrs(g.home)}>${logoHtml(g.home)}<span class="up-names"><span>${esc(g.home.short)}</span>${g.neutral ? "" : `<small>Home</small>`}</span></div>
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
  const name = `<span class="entity-link"${playerAttrs(p.id, p.fullName || p.name)}>${esc(p.name)}</span>`;
  if (p.dnp) {
    return `<tr class="dnp"><th scope="row" class="pl">${name}${pos}</th><td class="dnp-reason" colspan="${BOX_COLS.length}">${esc(reasonText(p.reason))}</td></tr>`;
  }
  const cells = BOX_COLS.map(([key, label]) => `<td${label === "PTS" ? ' class="pts"' : ""}>${esc(p.stats[key] || "–")}</td>`).join("");
  return `<tr><th scope="row" class="pl">${name}${pos}</th>${cells}</tr>`;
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
    <h3 class="gm-h3"><span class="entity-link team-entity"${teamAttrs(team)}>${logoHtml(team)}<span>${esc(team.name)}</span></span>${sideLabel ? `<small>${esc(sideLabel)}</small>` : ""}</h3>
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
    return `<tr><th scope="row" class="pl"><span class="entity-link"${teamAttrs(t)}>${esc(t.abbr || t.short)}</span>${label}</th>${cells}<td class="tot-col">${esc(t.score || "–")}</td></tr>`;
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
      <thead><tr><th scope="col" class="ts-away"><span class="entity-link"${teamAttrs(away)}>${esc(away.abbr || away.short)}</span></th><th scope="col"></th><th scope="col" class="ts-home"><span class="entity-link"${teamAttrs(home)}>${esc(home.abbr || home.short)}</span></th></tr></thead>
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
    return `<div class="gm-team"${teamAttrs(t)}>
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


// ---------------------------------------------------------------- player links in Transactions and News
//
// Player name -> athlete id directory, built from the 30 team rosters plus athlete tags on
// news stories, plus ESPN player search for transaction names not found there. Names are
// matched only when they resolve to exactly one athlete id.
export const PLAYER_SEARCH_URL = "https://site.web.api.espn.com/apis/common/v3/search";
const NBA_TEAM_IDS = Array.from({ length: 30 }, (_, i) => String(i + 1));

export function foldName(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’`]/g, "'")
    .toLowerCase()
    .replace(/\./g, "")
    .replace(/\s+/g, " ")
    .trim();
}
const NAME_SUFFIX = /\s+(jr|sr|ii|iii|iv|v)$/;
export function nameKeys(name) {
  const f = foldName(name);
  if (!f) return [];
  const bare = f.replace(NAME_SUFFIX, "");
  return bare && bare !== f ? [f, bare] : [f];
}

// key -> Set(ids). Entries with more than one id are ambiguous and never linked.
const playerDir = new Map();
const searchedNames = new Map(); // folded candidate -> id or "" (searched, no confident match)
let playerDirLoaded = false;
let playerDirPromise = null;

function addPlayerName(name, id) {
  const pid = String(id ?? "");
  if (!/^\d+$/.test(pid) || !name) return;
  for (const k of nameKeys(name)) {
    if (!playerDir.has(k)) playerDir.set(k, new Set());
    playerDir.get(k).add(pid);
  }
}

function lookupPlayer(name) {
  for (const k of nameKeys(name)) {
    const ids = playerDir.get(k);
    if (ids && ids.size === 1) return [...ids][0];
    if (ids && ids.size > 1) return "";
  }
  const s = searchedNames.get(foldName(name));
  return s || "";
}

function restorePlayerDir() {
  if (playerDirLoaded) return;
  playerDirLoaded = true;
  const cached = readCache("playerDir");
  if (cached?.data) {
    for (const [name, id] of Object.entries(cached.data.names || {})) addPlayerName(name, id);
    for (const [k, id] of Object.entries(cached.data.searched || {})) searchedNames.set(k, id);
  }
}

function savePlayerDir() {
  const names = {};
  for (const [k, ids] of playerDir) if (ids.size === 1) names[k] = [...ids][0];
  writeCache("playerDir", { data: { names, searched: Object.fromEntries(searchedNames) }, fetchedAt: Date.now() });
}

// Rosters of all 30 teams (about 7-8 KB gzipped each). Once per page load.
function loadPlayerDirectory() {
  restorePlayerDir();
  if (playerDirPromise) return playerDirPromise;
  playerDirPromise = Promise.all(
    NBA_TEAM_IDS.map(async (id) => {
      try {
        const json = await fetchJson(`${ROSTER_URL}/${id}/roster`);
        for (const a of json?.athletes || []) addPlayerName(a?.displayName || a?.fullName, a?.id);
      } catch {
        /* keep what we have */
      }
    }),
  ).then(() => savePlayerDir());
  return playerDirPromise;
}

const POS_RE = "(?:PG|SG|SF|PF|G|F|C|G-F|F-G|F-C|C-F)";
const NAME_WORD = "(?:[A-ZÀ-Ž][\\wÀ-ž'’.\\-]*|[A-Z]\\.)";
const TX_NAME_RE = new RegExp(`\\b${POS_RE}s?\\.?\\s+(${NAME_WORD}(?:\\s+${NAME_WORD}){1,3})`, "g");
const SUFFIX_TOKEN = /^(jr|sr|ii|iii|iv|v)\.?$/i;

// Player names in a transaction description: words after a position (G, F, C, SG...).
export function transactionNameCandidates(desc) {
  const out = [];
  for (const m of String(desc || "").matchAll(TX_NAME_RE)) {
    const toks = m[1].split(/\s+/);
    const name = [];
    for (const tk of toks) {
      if (SUFFIX_TOKEN.test(tk)) {
        if (name.length) name.push(tk.replace(/\.$/, ""));
        break;
      }
      if (tk.endsWith(".") && !/^([A-Z]\.)+$/.test(tk)) {
        name.push(tk.slice(0, -1));
        break;
      }
      if (/['’]s$/.test(tk)) {
        name.push(tk.slice(0, -2));
        break;
      }
      name.push(tk);
    }
    if (name.length >= 2) out.push(name.join(" "));
  }
  return out;
}

async function searchPlayerId(name) {
  const json = await fetchJson(`${PLAYER_SEARCH_URL}?limit=5&type=player&query=${encodeURIComponent(name)}`);
  const items = (json?.items || []).filter((i) => i?.league === "nba" && i?.id);
  const keys = new Set(nameKeys(name));
  const ids = new Set();
  for (const i of items) if (nameKeys(i.displayName).some((k) => keys.has(k))) ids.add(String(i.id));
  return ids.size === 1 ? [...ids][0] : "";
}

// Looks up transaction names that the roster/news directory doesn't know. Results are cached
// (including "no confident match") so each name is searched at most once per browser.
async function resolveTransactionPlayers(items) {
  restorePlayerDir();
  const todo = new Set();
  for (const tx of items || []) {
    for (const n of transactionNameCandidates(tx.description)) {
      if (lookupPlayer(n)) continue;
      const k = foldName(n);
      if (searchedNames.has(k)) continue;
      todo.add(n);
    }
  }
  const queue = [...todo];
  if (!queue.length) return false;
  let changed = false;
  const worker = async () => {
    while (queue.length) {
      const n = queue.shift();
      try {
        const id = await searchPlayerId(n);
        searchedNames.set(foldName(n), id);
        if (id) {
          addPlayerName(n, id);
          changed = true;
        }
      } catch {
        /* try again next time the tab is opened */
      }
    }
  };
  await Promise.all(Array.from({ length: 5 }, worker));
  savePlayerDir();
  return changed;
}

const isNameChar = (ch) => Boolean(ch) && /[\p{L}\p{N}'’.\-]/u.test(ch);

// Finds known player names in free text. Longest match wins; returns [{start, end, id}] in
// original-string offsets (folding keeps the length for accents? no) -- see below.
export function findPlayerMentions(text, players) {
  const src = String(text || "");
  // Fold per character so offsets line up with the source.
  let folded = "";
  const map = []; // map[k] = source index of folded[k]
  const mapEnd = []; // mapEnd[k] = source index just after folded[k]
  for (let i = 0; i < src.length; i++) {
    // Keep spaces (foldName trims them); drop periods and accents.
    const f = /\s/.test(src[i]) ? " " : foldName(src[i]);
    for (const ch of f) {
      folded += ch;
      map.push(i);
      mapEnd.push(i + 1);
    }
  }
  const keys = [];
  for (const p of players) {
    for (const k of p.keys) keys.push({ k, id: p.id });
  }
  keys.sort((a, b) => b.k.length - a.k.length);
  const hits = [];
  let i = 0;
  while (i < folded.length) {
    if (isNameChar(folded[i - 1]) || !/\p{L}/u.test(folded[i])) {
      i++;
      continue;
    }
    let found = null;
    for (const { k, id } of keys) {
      if (!folded.startsWith(k, i)) continue;
      let end = i + k.length;
      // Allow a possessive "'s" right after the name.
      const after = folded.slice(end, end + 2);
      if (isNameChar(folded[end]) && after !== "'s") continue;
      if (after === "'s" && isNameChar(folded[end + 2])) continue;
      found = { start: map[i], end: mapEnd[end - 1], id };
      break;
    }
    if (found) {
      hits.push(found);
      i += 1;
      while (i < folded.length && map[i] < found.end) i++;
    } else {
      i++;
    }
  }
  return hits;
}

function playerSpan(text, id, name) {
  return `<span class="entity-link player-link"${playerAttrs(id, name)}>${esc(text)}</span>`;
}

// Escapes text and wraps known player mentions in clickable spans.
export function linkPlayersInText(text, players) {
  const src = String(text || "");
  const hits = findPlayerMentions(src, players);
  let out = "";
  let pos = 0;
  for (const h of hits) {
    out += esc(src.slice(pos, h.start));
    out += playerSpan(src.slice(h.start, h.end), h.id, src.slice(h.start, h.end));
    pos = h.end;
  }
  return out + esc(src.slice(pos));
}

function directoryPlayers() {
  restorePlayerDir();
  const byId = new Map();
  for (const [k, ids] of playerDir) {
    if (ids.size !== 1) continue;
    const id = [...ids][0];
    if (!byId.has(id)) byId.set(id, { id, keys: new Set() });
    byId.get(id).keys.add(k);
  }
  for (const [k, id] of searchedNames) {
    if (!id) continue;
    if (!byId.has(id)) byId.set(id, { id, keys: new Set() });
    byId.get(id).keys.add(k);
  }
  return [...byId.values()].map((p) => ({ id: p.id, keys: [...p.keys] }));
}

// ---------------------------------------------------------------- game modal state

function txTeamHtml(team) {
  if (!team) return `<div class="tx-team"><span class="logo logo-empty" aria-hidden="true">?</span></div>`;
  return `<div class="tx-team entity-link"${teamAttrs(team)}><span role="img" aria-label="${esc(team.name)}">${logoHtml(team)}</span><span class="tx-abbr" aria-hidden="true">${esc(team.abbr)}</span></div>`;
}

export function transactionRowHtml(tx) {
  return `<li class="tx-row card${tx.nuggets ? " nuggets" : ""}">
    ${txTeamHtml(tx.team)}
    <p class="tx-desc">${linkPlayersInText(tx.description, directoryPlayers())}</p>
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

function newsTimeHtml(a, nowMs) {
  const rel = relativeTime(a.published, nowMs);
  const abs = publishedMT(a.published);
  return `<time class="news-time" datetime="${esc(a.published)}">${rel ? `<span class="news-rel">${esc(rel)}</span>` : ""}<span>${esc(abs)}</span></time>`;
}

export function newsItemHtml(a, nowMs = Date.now(), { showBadge = true } = {}) {
  const tag = a.link ? "a" : "div";
  const attrs = a.link ? ` href="${esc(a.link)}" target="_blank" rel="noopener noreferrer"` : "";
  const thumb = a.image
    ? `<span class="news-thumb"><img src="${esc(a.image)}" alt="" width="160" height="90" loading="lazy" decoding="async" onerror="this.parentNode.hidden=true">${a.video ? `<span class="news-play" aria-hidden="true">▶</span>` : ""}</span>`
    : "";
  const meta = [a.video ? "Video" : "", a.byline].filter(Boolean).map((m) => `<span>${esc(m)}</span>`).join("");
  const infos = Array.isArray(a.teamInfos) ? a.teamInfos : [];
  const teamChips = infos.length && infos.length <= 3
    ? infos.map((t) => `<span class="news-team entity-link"${teamAttrs(t)}>${logoHtml(t)}<span>${esc(t.abbr)}</span></span>`).join("")
    : "";
  // Players ESPN tags on the story: link their names in the headline/description, and list the
  // ones not named there as clickable chips.
  const athletes = Array.isArray(a.athletes) ? a.athletes : [];
  const players = athletes.map((p) => ({ id: p.id, keys: nameKeys(p.name) }));
  const text = `${a.headline} ${a.description || ""}`;
  const mentioned = new Set(findPlayerMentions(text, players).map((h) => h.id));
  const chipAthletes = athletes.filter((p) => !mentioned.has(p.id));
  const playerChips = chipAthletes.length
    ? `<span class="news-players" aria-label="Players in this story">${chipAthletes.map((p) => `<span class="news-player entity-link"${playerAttrs(p.id, p.name)}>${esc(p.name)}</span>`).join("")}</span>`
    : "";
  return `<article class="news-item card${a.nuggets ? " nuggets" : ""}">
    <${tag} class="news-link"${attrs}>
      <span class="news-text">
        <span class="news-headline">${linkPlayersInText(a.headline, players)}${a.link ? `&nbsp;<span class="news-ext" aria-hidden="true">↗</span>` : ""}</span>
        ${a.description ? `<span class="news-desc">${linkPlayersInText(a.description, players)}</span>` : ""}
        <span class="news-meta">${newsTimeHtml(a, nowMs)}${meta}${teamChips}${a.nuggets && showBadge ? ` <span class="badge">Nuggets</span>` : ""}</span>
        ${playerChips}
      </span>
      ${thumb}
    </${tag}>
  </article>`;
}

// ---------------------------------------------------------------- team and player panels

const ROSTER_POS_ORDER = { G: 0, PG: 0, SG: 0, F: 1, SF: 1, PF: 1, C: 2 };

function experienceLabel(years) {
  if (years == null || years === "") return "";
  const n = Number(years);
  if (Number.isNaN(n)) return "";
  return n === 0 ? "R" : String(n);
}

export function parseRoster(json) {
  if (!json || !Array.isArray(json.athletes)) return { ok: false };
  const t = json.team || {};
  const players = json.athletes.map((a) => ({
    id: String(a?.id ?? ""),
    name: a?.displayName || a?.fullName || "",
    jersey: a?.jersey || "",
    pos: a?.position?.abbreviation || "",
    age: a?.age != null ? String(a.age) : "",
    height: (a?.displayHeight || "").replace(/'\s+/, "'"),
    weight: a?.displayWeight || "",
    exp: experienceLabel(a?.experience?.years),
    college: a?.college?.name || "",
    headshot: a?.headshot?.href || "",
    injury: (a?.injuries || []).map((i) => i?.status).filter(Boolean)[0] || "",
  }));
  players.sort((a, b) => (ROSTER_POS_ORDER[a.pos] ?? 3) - (ROSTER_POS_ORDER[b.pos] ?? 3) || a.name.localeCompare(b.name));
  const coach = (json.coach || [])[0];
  return {
    ok: true,
    team: {
      id: String(t.id ?? ""),
      abbr: t.abbreviation || "",
      name: t.displayName || "",
      nickname: t.name || "",
      record: t.recordSummary || "",
      standing: t.standingSummary || "",
      logo: logoFor(t, false) || (t.abbreviation ? `${LOGO_BASE}/500/scoreboard/${t.abbreviation.toLowerCase()}.png` : ""),
      logoDark: logoFor(t, true),
      color: t.color || "",
    },
    coach: coach ? `${coach.firstName || ""} ${coach.lastName || ""}`.trim() : "",
    season: json.season?.displayName || "",
    players,
  };
}

function standingStat(entry, name) {
  const st = (entry?.stats || []).find((x) => x?.name === name);
  return st?.displayValue ?? "";
}

export function parseStandings(json) {
  if (!json || !Array.isArray(json.children)) return { ok: false, teams: {} };
  const teams = {};
  for (const conf of json.children) {
    const confEntries = conf?.standings?.entries || [];
    for (const e of confEntries) {
      const id = String(e?.team?.id ?? "");
      if (!id) continue;
      teams[id] = {
        ...(teams[id] || {}),
        conf: conf.abbreviation || conf.name || "",
        confName: conf.name || "",
        confRank: standingStat(e, "playoffSeed"),
        wins: standingStat(e, "wins"),
        losses: standingStat(e, "losses"),
        pct: standingStat(e, "winPercent"),
        gb: standingStat(e, "gamesBehind"),
        streak: standingStat(e, "streak"),
        home: standingStat(e, "Home"),
        road: standingStat(e, "Road"),
        l10: standingStat(e, "Last Ten Games"),
      };
    }
    for (const div of conf?.children || []) {
      const entries = [...(div?.standings?.entries || [])];
      // With level=3 the team records sit on the division entries, not the conference.
      for (const e of entries) {
        const id = String(e?.team?.id ?? "");
        if (!id || teams[id]?.wins) continue;
        teams[id] = {
          ...(teams[id] || {}),
          conf: conf.abbreviation || conf.name || "",
          confName: conf.name || "",
          confRank: standingStat(e, "playoffSeed"),
          wins: standingStat(e, "wins"),
          losses: standingStat(e, "losses"),
          pct: standingStat(e, "winPercent"),
          gb: standingStat(e, "gamesBehind"),
          streak: standingStat(e, "streak"),
          home: standingStat(e, "Home"),
          road: standingStat(e, "Road"),
          l10: standingStat(e, "Last Ten Games"),
        };
      }
      entries.sort((a, b) => Number(standingStat(b, "wins") || 0) - Number(standingStat(a, "wins") || 0) || Number(standingStat(a, "losses") || 0) - Number(standingStat(b, "losses") || 0));
      entries.forEach((e, i) => {
        const id = String(e?.team?.id ?? "");
        if (!id) return;
        teams[id] = { ...(teams[id] || {}), division: div.name || "", divRank: i + 1, divSize: entries.length };
      });
    }
  }
  return { ok: true, teams };
}

// Conference standings for the Standings tab: ESPN's default standings response groups
// teams by conference (Eastern, Western) with no divisions. Teams are sorted by conference seed.
export function parseConferenceStandings(json) {
  if (!json || !Array.isArray(json.children)) return { ok: false, conferences: [] };
  const conferences = [];
  for (const conf of json.children) {
    const entries = conf?.standings?.entries || [];
    const teams = [];
    for (const e of entries) {
      const t = e?.team || {};
      const id = String(t.id ?? "");
      if (!id) continue;
      teams.push({
        id,
        abbr: t.abbreviation || "",
        name: t.displayName || t.shortDisplayName || "",
        short: t.shortDisplayName || t.name || "",
        logo: logoFor(t, false),
        logoDark: logoFor(t, true),
        seed: standingStat(e, "playoffSeed"),
        wins: standingStat(e, "wins"),
        losses: standingStat(e, "losses"),
        pct: standingStat(e, "winPercent"),
        gb: standingStat(e, "gamesBehind"),
        home: standingStat(e, "Home"),
        road: standingStat(e, "Road"),
        l10: standingStat(e, "Last Ten Games"),
        streak: standingStat(e, "streak"),
      });
    }
    teams.sort((a, b) => (Number(a.seed) || 99) - (Number(b.seed) || 99));
    if (teams.length) conferences.push({ name: conf.name || conf.abbreviation || "", abbr: conf.abbreviation || "", teams });
  }
  return { ok: conferences.length > 0, conferences, season: json.season?.displayName || "" };
}

export async function fetchConferenceStandings() {
  const parsed = parseConferenceStandings(await fetchJson(STANDINGS_URL));
  if (!parsed.ok) throw new Error("Unexpected data");
  return parsed;
}

function standingsTableHtml(conf) {
  const rows = conf.teams
    .map((t) => {
      const nug = t.id === NUGGETS_ID ? " nuggets" : "";
      return `<tr class="st-row${nug}">
        <td class="st-seed">${esc(t.seed || "–")}</td>
        <th scope="row" class="st-team"><span class="st-team-link entity-link"${teamAttrs(t)}>${logoHtml(t)}<span class="st-name-full">${esc(t.name)}</span><span class="st-name-short">${esc(t.short)}</span></span></th>
        <td>${esc(t.wins)}</td>
        <td>${esc(t.losses)}</td>
        <td>${esc(t.pct)}</td>
        <td>${esc(t.gb === "-" ? "–" : t.gb)}</td>
        <td class="st-extra">${esc(t.home)}</td>
        <td class="st-extra">${esc(t.road)}</td>
        <td class="st-extra">${esc(t.l10)}</td>
        <td class="st-extra">${esc(t.streak)}</td>
      </tr>`;
    })
    .join("");
  return `<section class="st-conf card">
    <h3 class="st-conf-title">${esc(conf.name)}</h3>
    <div class="scroll" tabindex="0" role="region" aria-label="${esc(conf.name)} standings">
      <table class="st-table">
        <thead><tr>
          <th scope="col" class="st-seed" title="Conference seed">#</th>
          <th scope="col" class="st-team">Team</th>
          <th scope="col">W</th><th scope="col">L</th><th scope="col">PCT</th><th scope="col">GB</th>
          <th scope="col" class="st-extra">Home</th><th scope="col" class="st-extra">Away</th><th scope="col" class="st-extra">L10</th><th scope="col" class="st-extra">Strk</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  </section>`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// ESPN's displayDOB is day/month/year ("19/2/1995").
function formatDob(display) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(display || "").trim());
  if (!m) return display || "";
  const month = MONTHS[Number(m[2]) - 1];
  return month ? `${month} ${Number(m[1])}, ${m[3]}` : display;
}

export function parseAthlete(json) {
  const a = json?.athlete;
  if (!a || !a.id) return { ok: false };
  const team = a.team || {};
  return {
    ok: true,
    player: {
      id: String(a.id),
      name: a.displayName || a.fullName || "",
      jersey: a.displayJersey || (a.jersey ? `#${a.jersey}` : ""),
      pos: a.position?.abbreviation || "",
      posName: a.position?.displayName || "",
      height: (a.displayHeight || "").replace(/'\s+/, "'"),
      weight: a.displayWeight || "",
      age: a.age != null ? String(a.age) : "",
      dob: formatDob(a.displayDOB),
      birthPlace: a.displayBirthPlace || "",
      college: a.college?.name || "",
      draft: a.displayDraft || "",
      experience: a.displayExperience || "",
      headshot: a.headshot?.href || `https://a.espncdn.com/i/headshots/nba/players/full/${a.id}.png`,
      status: a.status?.name || "",
      team: team.id
        ? { id: String(team.id), abbr: team.abbreviation || "", name: team.displayName || "", logo: logoFor(team, false), logoDark: logoFor(team, true) }
        : null,
    },
  };
}

const SEASON_AVG_COLUMNS = [
  ["gamesPlayed", "GP"],
  ["avgMinutes", "MIN"],
  ["avgPoints", "PTS"],
  ["avgRebounds", "REB"],
  ["avgAssists", "AST"],
  ["avgSteals", "STL"],
  ["avgBlocks", "BLK"],
  ["fieldGoalPct", "FG%"],
  ["threePointPct", "3P%"],
  ["freeThrowPct", "FT%"],
];
const GAME_LOG_COLUMNS = [
  ["MIN", "MIN"],
  ["PTS", "PTS"],
  ["REB", "REB"],
  ["AST", "AST"],
  ["STL", "STL"],
  ["BLK", "BLK"],
  ["FG%", "FG%"],
  ["3P%", "3P%"],
  ["FT%", "FT%"],
];

export function parseAthleteOverview(json) {
  if (!json || typeof json !== "object") return { ok: false };
  const st = json.statistics || {};
  const names = Array.isArray(st.names) ? st.names : [];
  const splits = (Array.isArray(st.splits) ? st.splits : []).map((sp) => {
    const stats = {};
    for (const [key] of SEASON_AVG_COLUMNS) {
      const i = names.indexOf(key);
      stats[key] = i >= 0 && Array.isArray(sp?.stats) && sp.stats[i] != null ? String(sp.stats[i]) : "";
    }
    return { label: sp?.displayName || "", stats };
  });
  const gl = json.gameLog || {};
  const events = gl.events && typeof gl.events === "object" ? gl.events : {};
  const statBlocks = Array.isArray(gl.statistics) ? gl.statistics : [];
  const labels = statBlocks[0]?.labels || [];
  const statByEvent = new Map();
  for (const row of statBlocks[0]?.events || []) if (row?.eventId) statByEvent.set(String(row.eventId), row.stats || []);
  const games = Object.values(events)
    .map((ev) => {
      const d = new Date(ev?.gameDate);
      const teamId = String(ev?.team?.id ?? "");
      const isHome = teamId && String(ev?.homeTeamId ?? "") === teamId;
      const teamScore = isHome ? ev?.homeTeamScore : ev?.awayTeamScore;
      const oppScore = isHome ? ev?.awayTeamScore : ev?.homeTeamScore;
      const stats = {};
      const arr = statByEvent.get(String(ev?.id)) || [];
      for (const [label] of GAME_LOG_COLUMNS) {
        const i = labels.indexOf(label);
        stats[label] = i >= 0 && arr[i] != null ? String(arr[i]) : "";
      }
      return {
        id: String(ev?.id ?? ""),
        startMs: Number.isNaN(d.getTime()) ? 0 : d.getTime(),
        day: Number.isNaN(d.getTime()) ? "" : denverYmd(d),
        atVs: ev?.atVs || (isHome ? "vs" : "@"),
        opp: ev?.opponent?.abbreviation || "",
        oppName: ev?.opponent?.displayName || "",
        result: ev?.gameResult || "",
        score: teamScore != null && oppScore != null ? `${teamScore}-${oppScore}` : ev?.score || "",
        stats,
      };
    })
    .sort((a, b) => b.startMs - a.startMs);
  return { ok: true, splits, games };
}

export async function fetchRoster(teamId) {
  const parsed = parseRoster(await fetchJson(`${ROSTER_URL}/${encodeURIComponent(teamId)}/roster`));
  if (!parsed.ok) throw new Error("Unexpected data");
  return parsed;
}

export async function fetchStandings() {
  const parsed = parseStandings(await fetchJson(`${STANDINGS_URL}?level=3`));
  if (!parsed.ok) throw new Error("Unexpected data");
  return parsed;
}

export async function fetchAthlete(playerId) {
  const parsed = parseAthlete(await fetchJson(`${ATHLETE_URL}/${encodeURIComponent(playerId)}`));
  if (!parsed.ok) throw new Error("Unexpected data");
  return parsed;
}

export async function fetchAthleteOverview(playerId) {
  const parsed = parseAthleteOverview(await fetchJson(`${ATHLETE_URL}/${encodeURIComponent(playerId)}/overview`));
  if (!parsed.ok) throw new Error("Unexpected data");
  return parsed;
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
  for (const m of Object.values(state.upcoming?.months || {})) pools.push(m.games || []);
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

  if (entry?.stale) parts.push(`<p class="gm-updated stale">Couldn't load the latest stats. Still showing the last good stats.</p>`);

  // Leaders (existing view) at the top.
  if (g) parts.push(`<section class="gm-leaders card">${leadersHtml(g)}</section>`);

  if (!sum) {
    if (summaryInflight.has(modalState.id)) parts.push(`<p class="placeholder card">Loading box score…</p>`);
    else parts.push(`<p class="placeholder card">Couldn't load the box score.</p>`);
  } else {
    const away = sum.away?.abbr || sum.away?.id ? sum.away : g?.away || sum.away;
    const home = sum.home?.abbr || sum.home?.id ? sum.home : g?.home || sum.home;
    // Prefer scoreboard scores for the line-score total when available.
    const lineAway = { ...away, score: g?.away?.score && g.state !== "pre" ? g.away.score : away.score };
    const lineHome = { ...home, score: g?.home?.score && g.state !== "pre" ? g.home.score : home.score };
    parts.push(lineScoreHtml(lineAway, lineHome, g ? g.neutral : sum.neutral));
    parts.push(oddsHtml(sum.odds, away, home, g?.state || sum.state));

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

// Stack of open team/player panels, top last. Each entry is one history entry, so Back and
// Esc close the top panel only (player over team over game panel over the page).
const entityStack = [];

function entityKey(e) {
  return `${e.kind}:${e.id}`;
}

function readEntityCache(key) {
  const c = readCache(key);
  return c && c.data ? c : null;
}

async function loadEntityData(e, slot, key, fetcher) {
  const prev = e[slot] || readEntityCache(key);
  if (prev && !e[slot]) e[slot] = { ...prev, fromCache: true };
  try {
    const data = await fetcher();
    e[slot] = { data, fetchedAt: Date.now(), stale: false };
    writeCache(key, { data, fetchedAt: e[slot].fetchedAt });
  } catch {
    if (e[slot]) e[slot] = { ...e[slot], stale: true };
    else e[slot] = { data: null, fetchedAt: 0, stale: true, missing: true };
  }
}

function loadTeamPanel(e) {
  return Promise.all([
    loadEntityData(e, "roster", `roster:${e.id}`, () => fetchRoster(e.id)),
    loadEntityData(e, "standings", "standings", () => fetchStandings()),
  ]);
}

function loadPlayerPanel(e) {
  return Promise.all([
    loadEntityData(e, "bio", `athlete:${e.id}`, () => fetchAthlete(e.id)),
    loadEntityData(e, "overview", `athleteOverview:${e.id}`, () => fetchAthleteOverview(e.id)),
  ]);
}

function statTile(label, value) {
  return `<div class="stat-tile"><span class="stat-label">${esc(label)}</span><span class="stat-value">${esc(value || "–")}</span></div>`;
}

function headshotHtml(src, name) {
  if (!src) return `<span class="headshot headshot-empty" aria-hidden="true"></span>`;
  return `<img class="headshot" src="${esc(src)}" alt="${esc(name)}" width="96" height="70" loading="lazy" decoding="async" onerror="this.style.visibility='hidden'">`;
}

function entityStatusHtml(entries) {
  const stale = entries.some((x) => x?.stale && x?.data);
  return stale ? `<p class="gm-updated stale">Couldn't load the latest data. Still showing the last good data.</p>` : "";
}

function teamPanelHtml(e) {
  const r = e.roster?.data;
  const st = e.standings?.data?.teams?.[e.id];
  const team = r?.team || e.fallback || { id: e.id, name: "Team", abbr: "" };
  const record = (st?.wins && st?.losses ? `${st.wins}-${st.losses}` : "") || team.record || "";
  const standingBits = [];
  if (st?.confRank) standingBits.push(`${ordinal(Number(st.confRank))} in the ${st.confName || st.conf}`);
  if (st?.divRank && st?.division) standingBits.push(`${ordinal(st.divRank)} in the ${st.division}${/division/i.test(st.division) ? "" : " Division"}`);
  if (!standingBits.length && team.standing) standingBits.push(team.standing);
  const head = `<div class="entity-head${e.id === NUGGETS_ID ? " nuggets" : ""}">
    ${logoHtml({ logo: team.logo, logoDark: team.logoDark })}
    <div class="entity-head-text">
      <p class="entity-name">${esc(team.name || "Team")}</p>
      <p class="entity-sub">${esc([record, ...standingBits].filter(Boolean).join(" · ") || (e.roster ? "" : "Loading…"))}</p>
      ${r?.coach ? `<p class="entity-sub">Head coach: ${esc(r.coach)}</p>` : ""}
    </div>
  </div>`;
  let standing = "";
  if (st) {
    const tiles = [
      ["Win %", st.pct],
      ["Conf. GB", st.gb],
      ["Streak", st.streak],
      ["Home", st.home],
      ["Road", st.road],
      ["Last 10", st.l10],
    ].filter(([, v]) => v !== "" && v != null);
    if (tiles.length) standing = `<section class="entity-section"><h3 class="gm-h3 plain">Record and standing</h3><div class="stat-tiles">${tiles.map(([l, v]) => statTile(l, v)).join("")}</div></section>`;
  } else if (e.standings?.missing) {
    standing = `<p class="placeholder card small">Standings aren't available right now.</p>`;
  }
  let roster = "";
  if (r && r.players.length) {
    const rows = r.players
      .map((p) => `<tr>
        <td class="num">${esc(p.jersey || "–")}</td>
        <th scope="row" class="pl"><span class="roster-player"><span class="entity-link"${playerAttrs(p.id, p.name)}>${esc(p.name)}</span>${p.injury ? `<small class="inj">${esc(p.injury)}</small>` : ""}</span></th>
        <td>${esc(p.pos || "–")}</td>
        <td>${esc(p.age || "–")}</td>
        <td>${esc(p.height || "–")}</td>
        <td>${esc(p.weight ? p.weight.replace(/\s*lbs/, "") : "–")}</td>
        <td>${esc(p.exp || "–")}</td>
      </tr>`)
      .join("");
    roster = `<section class="entity-section"><h3 class="gm-h3 plain">Roster <small>${r.players.length} players${r.season ? ` · ${esc(r.season)}` : ""}</small></h3>
      <div class="scroll" tabindex="0" role="region" aria-label="Roster, scroll sideways for more">
        <table class="roster-table">
          <thead><tr><th scope="col" class="num">#</th><th scope="col" class="pl">Player</th><th scope="col">Pos</th><th scope="col">Age</th><th scope="col">Ht</th><th scope="col">Wt</th><th scope="col" title="Years of NBA experience (R = rookie)">Exp</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <p class="fine-print">Wt in lbs. Exp = years of NBA experience (R = rookie). Tap a player for stats.</p>
    </section>`;
  } else if (!e.roster) {
    roster = `<p class="placeholder card">Loading roster…</p>`;
  } else {
    roster = `<p class="placeholder card">Couldn't load the roster.</p>`;
  }
  return head + entityStatusHtml([e.roster, e.standings]) + standing + roster;
}

function playerPanelHtml(e) {
  const bio = e.bio?.data?.player;
  const ov = e.overview?.data;
  const name = bio?.name || e.fallback?.name || "Player";
  const team = bio?.team;
  const bioBits = [bio?.jersey, bio?.posName || bio?.pos].filter(Boolean).join(" · ");
  const head = `<div class="entity-head player-head${team?.id === NUGGETS_ID ? " nuggets" : ""}">
    ${headshotHtml(bio?.headshot || (e.bio ? "" : `https://a.espncdn.com/i/headshots/nba/players/full/${e.id}.png`), name)}
    <div class="entity-head-text">
      <p class="entity-name">${esc(name)}</p>
      ${bioBits ? `<p class="entity-sub">${esc(bioBits)}</p>` : ""}
      ${team ? `<p class="entity-sub entity-team"><span class="entity-link team-entity"${teamAttrs(team)}>${logoHtml(team)}<span>${esc(team.name)}</span></span></p>` : ""}
    </div>
  </div>`;
  let info = "";
  if (bio) {
    const rows = [
      ["Height", bio.height],
      ["Weight", bio.weight],
      ["Age", bio.age ? `${bio.age}${bio.dob ? ` (${bio.dob})` : ""}` : bio.dob],
      ["Birthplace", bio.birthPlace],
      ["College", bio.college],
      ["Draft", bio.draft],
      ["Experience", bio.experience],
    ].filter(([, v]) => v);
    info = `<section class="entity-section"><h3 class="gm-h3 plain">Bio</h3><dl class="bio-list">${rows.map(([l, v]) => `<div><dt>${esc(l)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl></section>`;
  } else if (!e.bio) {
    info = `<p class="placeholder card">Loading player…</p>`;
  } else {
    info = `<p class="placeholder card">Couldn't load player info.</p>`;
  }
  let averages = "";
  if (ov && ov.splits.length) {
    const head2 = SEASON_AVG_COLUMNS.map(([, l]) => `<th scope="col">${l}</th>`).join("");
    const rows = ov.splits
      .map((sp) => `<tr><th scope="row" class="pl">${esc(sp.label)}</th>${SEASON_AVG_COLUMNS.map(([k]) => `<td>${esc(sp.stats[k] || "–")}</td>`).join("")}</tr>`)
      .join("");
    averages = `<section class="entity-section"><h3 class="gm-h3 plain">Season averages</h3>
      <div class="scroll" tabindex="0" role="region" aria-label="Season averages, scroll sideways for more">
        <table class="stats-table"><thead><tr><th scope="col" class="pl"></th>${head2}</tr></thead><tbody>${rows}</tbody></table>
      </div></section>`;
  } else if (ov) {
    averages = `<p class="placeholder card small">No season averages listed.</p>`;
  } else if (e.overview?.missing) {
    averages = `<p class="placeholder card small">Season averages aren't available right now.</p>`;
  }
  let log = "";
  if (ov && ov.games.length) {
    const head2 = GAME_LOG_COLUMNS.map(([, l]) => `<th scope="col">${l}</th>`).join("");
    const rows = ov.games
      .map((g) => `<tr>
        <th scope="row" class="pl"><span class="gl-date">${esc(g.day ? shortDayFmt.format(ymdAsUtcNoon(g.day)) : "")}</span> <span class="gl-opp">${esc(g.atVs)} ${esc(g.opp)}</span>${g.result ? ` <span class="gl-res gl-${g.result === "W" ? "w" : "l"}">${esc(g.result)}</span>` : ""}${g.score ? ` <small>${esc(g.score)}</small>` : ""}</th>
        ${GAME_LOG_COLUMNS.map(([k]) => `<td>${esc(g.stats[k] || "–")}</td>`).join("")}
      </tr>`)
      .join("");
    log = `<section class="entity-section"><h3 class="gm-h3 plain">Recent games</h3>
      <div class="scroll" tabindex="0" role="region" aria-label="Recent games, scroll sideways for more">
        <table class="stats-table gamelog"><thead><tr><th scope="col" class="pl">Game</th>${head2}</tr></thead><tbody>${rows}</tbody></table>
      </div></section>`;
  }
  return head + entityStatusHtml([e.bio, e.overview]) + info + averages + log;
}

function renderEntityPanel() {
  const modal = $("entity-modal");
  const e = entityStack[entityStack.length - 1];
  if (!modal || !e) return;
  const title = e.kind === "team"
    ? e.roster?.data?.team?.name || e.fallback?.name || "Team"
    : e.bio?.data?.player?.name || e.fallback?.name || "Player";
  $("em-title").textContent = title;
  $("em-close").setAttribute("aria-label", entityStack.length > 1 || modalState.open ? "Close and go back" : "Close");
  const body = $("em-body");
  const same = body.dataset.key === entityKey(e);
  const top = same ? body.scrollTop : 0;
  const scrolls = same ? [...body.querySelectorAll(".scroll")].map((el) => el.scrollLeft) : [];
  body.innerHTML = e.kind === "team" ? teamPanelHtml(e) : playerPanelHtml(e);
  body.dataset.key = entityKey(e);
  body.scrollTop = top;
  body.querySelectorAll(".scroll").forEach((el, i) => { if (scrolls[i]) el.scrollLeft = scrolls[i]; });
}

function showEntityDialog() {
  const modal = $("entity-modal");
  if (!modal.open) {
    if (typeof modal.showModal === "function") modal.showModal();
    else modal.setAttribute("open", "");
  }
  document.documentElement.classList.add("modal-open");
}

function openEntityPanel(kind, id, opener, fallback = null) {
  if (!/^\d+$/.test(String(id))) return;
  const top = entityStack[entityStack.length - 1];
  if (top && top.kind === kind && top.id === String(id)) return;
  const e = { kind, id: String(id), opener: opener || document.activeElement, fallback };
  entityStack.push(e);
  try {
    history.pushState({ nbaEntity: entityStack.length }, "");
  } catch {
    // ignore
  }
  renderEntityPanel();
  showEntityDialog();
  $("em-close").focus({ preventScroll: true });
  const loader = kind === "team" ? loadTeamPanel(e) : loadPlayerPanel(e);
  loader.then(() => {
    if (entityStack.includes(e)) renderEntityPanel();
  });
}

// Removes the top team/player panel. With a dialog swap when a panel remains underneath.
function popEntityPanel() {
  const e = entityStack.pop();
  if (!e) return;
  const modal = $("entity-modal");
  if (entityStack.length) {
    renderEntityPanel();
  } else {
    if (modal.open) modal.close();
    if (!modalState.open) document.documentElement.classList.remove("modal-open");
  }
  const opener = e.opener;
  if (opener && document.contains(opener) && opener.offsetParent !== null) opener.focus({ preventScroll: true });
}

function requestCloseEntityPanel() {
  if (!entityStack.length) return;
  history.back(); // popstate removes the panel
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
  newsNuggets: false,
  news: null, // { items, fetchedAt, stale }
  newsTeam: null, // same shape, ESPN's Nuggets news feed
  standings: null, // { conferences, season, fetchedAt, stale }
  busy: false,
  reloadPending: false,
};

function $(id) {
  return document.getElementById(id);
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
  } else if (view === "news" || view === "news-nuggets") {
    state.view = "news";
    state.newsNuggets = view === "news-nuggets";
  } else if (view === "standings") {
    state.view = "standings";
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
  else if (state.view === "news") h = state.newsNuggets ? "#news-nuggets" : "#news";
  else if (state.view === "standings") h = "#standings";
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
    return;
  }
  if (!entry.games.length) {
    box.innerHTML = `<p class="placeholder card">No NBA games ${ymd === today ? "today" : `on ${shortDayFmt.format(ymdAsUtcNoon(ymd))}`}.</p>`;
  } else {
    box.innerHTML = entry.games.map((g) => scoreCardHtml(g)).join("");
  }
  if (entry.stale) {
    setStatus(`Couldn't load the latest scores. Still showing the last good data.`);
  } else {
    setStatus("");
  }
}

// Upcoming is loaded one calendar month at a time: the current month first, then the next
// month when the user scrolls near the bottom or taps "Load more". state.upcoming:
// { months: { "YYYY-MM": { games, fetchedAt } }, failed: ["YYYY-MM"], loaded: ["YYYY-MM"],
//   end: "YYYY-MM" | null (first month after the last scheduled games), fetchedAt }
const monthFmt = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" });
function monthLabel(ym) {
  const [y, m] = ym.split("-").map(Number);
  return monthFmt.format(new Date(Date.UTC(y, m - 1, 1)));
}

let upcomingObserver = null;
function watchUpcomingSentinel() {
  if (upcomingObserver) {
    upcomingObserver.disconnect();
    upcomingObserver = null;
  }
  const el = $("upcoming-more-sentinel");
  if (!el || typeof IntersectionObserver === "undefined") return;
  upcomingObserver = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting) && state.view === "upcoming" && !state.upcomingNuggets) loadMoreUpcoming();
  }, { rootMargin: "400px 0px" });
  upcomingObserver.observe(el);
}

function upcomingState() {
  if (!state.upcoming) {
    const cached = readCache("upcomingMonths");
    state.upcoming = cached && cached.months ? cached : { months: {}, failed: [], loaded: [], end: null, fetchedAt: 0 };
  }
  return state.upcoming;
}

async function loadUpcomingMonth(ym) {
  const up = upcomingState();
  const prev = up.months[ym];
  try {
    const games = await fetchMonth(ym);
    if (shouldReplace(prev, games, true)) {
      up.months[ym] = { games, fetchedAt: Date.now(), stale: false };
      up.fetchedAt = Date.now();
    } else if (prev) {
      prev.stale = true;
    }
    up.failed = up.failed.filter((m) => m !== ym);
    if (!up.loaded.includes(ym)) up.loaded.push(ym);
    up.loaded.sort();
    // End of the schedule: an empty month after months that had games.
    const today = denverYmd();
    const anyLater = games.some((g) => g.day >= today);
    if (!anyLater && ym > today.slice(0, 7)) up.end = ym;
    writeCache("upcomingMonths", up);
    return true;
  } catch {
    if (!up.failed.includes(ym)) up.failed.push(ym);
    if (prev) prev.stale = true;
    return false;
  }
}

function nextUpcomingMonth() {
  const up = upcomingState();
  const todayMonth = denverYmd().slice(0, 7);
  const loaded = up.loaded.filter((m) => m >= todayMonth);
  if (!loaded.length) return todayMonth;
  const next = addMonths(loaded[loaded.length - 1], 1);
  if (up.end && next >= up.end) return null;
  if (next > addMonths(todayMonth, UPCOMING_MAX_MONTHS)) return null;
  return next;
}

let upcomingMoreBusy = false;
async function loadMoreUpcoming() {
  if (upcomingMoreBusy) return;
  const ym = nextUpcomingMonth();
  if (!ym) return;
  upcomingMoreBusy = true;
  renderUpcoming();
  try {
    await loadUpcomingMonth(ym);
  } finally {
    upcomingMoreBusy = false;
    renderUpcoming();
  }
}

async function loadUpcoming() {
  const up = upcomingState();
  const todayMonth = denverYmd().slice(0, 7);
  // Drop months that are entirely in the past.
  for (const m of Object.keys(up.months)) if (m < todayMonth) delete up.months[m];
  up.loaded = up.loaded.filter((m) => m >= todayMonth);
  if (up.end && up.end <= todayMonth) up.end = null;
  // Only the current month is refreshed on the timer; later months are fetched once when
  // loaded (their schedules rarely change) to keep auto-refresh light.
  await loadUpcomingMonth(todayMonth);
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
  const box = $("upcoming-list");
  const nug = state.upcomingNuggets;
  $("filter-all").setAttribute("aria-pressed", nug ? "false" : "true");
  $("filter-nuggets").setAttribute("aria-pressed", nug ? "true" : "false");
  $("upcoming-label").textContent = nug ? "Nuggets schedule" : "Upcoming games";

  if (nug) {
    const entry = state.nuggets || readCache("nuggets");
    if (entry && !state.nuggets) state.nuggets = entry;
    $("upcoming-caption").textContent = "Remaining 2026-27 games, with every broadcast ESPN lists. Times MT.";
    if (!entry) {
      box.innerHTML = `<p class="placeholder card">Loading Nuggets schedule…</p>`;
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
    setStatus(entry.stale && !entry.missing ? `Couldn't load the latest schedule. Still showing the last good data.` : "");
    return;
  }

  const up = upcomingState();
  const todayMonth = today.slice(0, 7);
  const loaded = up.loaded.filter((m) => m >= todayMonth && up.months[m]);
  const lastLoaded = loaded[loaded.length - 1];
  const shownDays = [];
  const byDay = new Map();
  for (const m of loaded) {
    for (const g of up.months[m].games) {
      if (!g.day || g.day < today) continue;
      if (!byDay.has(g.day)) byDay.set(g.day, []);
      if (!byDay.get(g.day).some((x) => x.id === g.id)) byDay.get(g.day).push(g);
    }
  }
  shownDays.push(...[...byDay.keys()].sort());
  const lastDay = shownDays[shownDays.length - 1];
  $("upcoming-caption").textContent = lastDay
    ? `${shortDayFmt.format(ymdAsUtcNoon(today))} – ${shortDayFmt.format(ymdAsUtcNoon(lastDay))}${nextUpcomingMonth() ? " so far" : ""}. All remaining scheduled games, grouped by day. All times MT. Nuggets games are highlighted.`
    : "All remaining scheduled games, grouped by day. All times MT.";
  if (!loaded.length) {
    box.innerHTML = `<p class="placeholder card">${up.failed.length ? "Couldn't load upcoming games." : "Loading upcoming games…"}</p>`;
    setStatus("");
    return;
  }
  let html = shownDays
    .map((d) => `<section class="day-group"><h3 class="day-group-title">${esc(shortDayLabel(d, today))}</h3>${sortGames(byDay.get(d)).map((g) => upcomingRowHtml(g)).join("")}</section>`)
    .join("");
  if (!shownDays.length) html = `<p class="placeholder card">No more NBA games scheduled.</p>`;
  const next = nextUpcomingMonth();
  if (next) {
    const failedNext = up.failed.includes(next);
    html += `<div class="load-more" id="upcoming-more-sentinel">
      <button type="button" class="btn load-more-btn" id="upcoming-more"${upcomingMoreBusy ? " disabled" : ""}>${upcomingMoreBusy ? "Loading…" : failedNext ? `Try again: ${monthLabel(next)}` : `Load more: ${monthLabel(next)}`}</button>
    </div>`;
  } else {
    html += `<p class="end-note">End of the scheduled season.</p>`;
  }
  box.innerHTML = html;
  watchUpcomingSentinel();
  const staleMonths = loaded.filter((m) => up.months[m].stale).length;
  setStatus(staleMonths ? `Couldn't load the latest schedule. Still showing the last good data.` : "");
}

async function loadTransactions() {
  const prev = state.transactions || readCache("transactions");
  try {
    const { items, complete } = await fetchTransactions();
    if (shouldReplace(prev ? { games: prev.items } : null, items, true)) {
      state.transactions = { items, complete, fetchedAt: Date.now(), stale: false };
      writeCache("transactions", state.transactions);
    } else if (prev) {
      state.transactions = { ...prev, stale: true };
    }
  } catch {
    if (prev) state.transactions = { ...prev, stale: true };
    else state.transactions = { items: [], fetchedAt: 0, stale: true, missing: true };
  }
  // Player links: rosters first, then ESPN player search for names not on a roster.
  const items = state.transactions?.items || [];
  loadPlayerDirectory()
    .then(() => resolveTransactionPlayers(items))
    .then((changed) => {
    if ((changed || !state.txPlayersLinked) && state.view === "transactions") {
      state.txPlayersLinked = true;
      renderTransactions();
    }
  });
}

function renderTransactions() {
  const today = denverYmd();
  const box = $("transactions-list");
  const nug = state.transactionsNuggets;
  $("tx-filter-all").setAttribute("aria-pressed", nug ? "false" : "true");
  $("tx-filter-nuggets").setAttribute("aria-pressed", nug ? "true" : "false");
  $("tx-label").textContent = nug ? "Nuggets transactions" : "Transactions";

  const entry = state.transactions || readCache("transactions");
  if (entry && !state.transactions) state.transactions = entry;
  if (!entry) {
    $("tx-caption").textContent = "Trades, signings, waivers and assignments from ESPN, newest first.";
    box.innerHTML = `<p class="placeholder card">Loading transactions…</p>`;
    return;
  }
  const all = entry.items;
  const shown = nug ? all.filter((tx) => tx.nuggets) : all;
  const oldest = all.length ? all[all.length - 1].day : "";
  const since = oldest ? ` since ${shortDayFmt.format(ymdAsUtcNoon(oldest))}${oldest.slice(0, 4) !== today.slice(0, 4) ? "" : `, ${today.slice(0, 4)}`}` : "";
  $("tx-caption").textContent = `${shown.length} ${nug ? "Nuggets " : ""}move${shown.length === 1 ? "" : "s"}${since}. Trades, signings, waivers and assignments from ESPN, newest first.${nug ? "" : " Nuggets moves are highlighted."}`;
  if (!shown.length) {
    let msg;
    if (entry.missing) msg = "Couldn't load transactions.";
    else if (nug) msg = "No Nuggets transactions listed.";
    else msg = "No NBA transactions listed.";
    box.innerHTML = `<p class="placeholder card">${esc(msg)}</p>`;
  } else {
    box.innerHTML = transactionsHtml(shown, today);
  }
  setStatus(entry.stale && !entry.missing ? `Couldn't load the latest transactions. Still showing the last good data.` : "");
}

// Each news list (league-wide, Nuggets feed) is cached separately under "news" / "news:nuggets".
async function loadNewsList(nuggets) {
  const key = nuggets ? "news:nuggets" : "news";
  const slot = nuggets ? "newsTeam" : "news";
  const prev = state[slot] || readCache(key);
  try {
    const items = await fetchNews(nuggets);
    if (shouldReplace(prev ? { games: prev.items } : null, items, true)) {
      state[slot] = { items, fetchedAt: Date.now(), stale: false };
      writeCache(key, state[slot]);
    } else if (prev) {
      state[slot] = { ...prev, stale: true };
    }
  } catch {
    if (prev) state[slot] = { ...prev, stale: true };
    else state[slot] = { items: [], fetchedAt: 0, stale: true, missing: true };
  }
  // Remember tagged athletes so Transactions can link those names too.
  let added = false;
  restorePlayerDir();
  for (const a of state[slot]?.items || []) {
    for (const p of a.athletes || []) {
      addPlayerName(p.name, p.id);
      added = true;
    }
  }
  if (added) savePlayerDir();
}

function loadNews() {
  return loadNewsList(state.newsNuggets);
}

function renderNews() {
  const box = $("news-list");
  const nug = state.newsNuggets;
  $("news-filter-all").setAttribute("aria-pressed", nug ? "false" : "true");
  $("news-filter-nuggets").setAttribute("aria-pressed", nug ? "true" : "false");
  $("news-label").textContent = nug ? "Nuggets news" : "NBA news";
  $("news-caption").textContent = nug
    ? "Recent ESPN stories about the Nuggets, newest first. Times MT."
    : "Recent ESPN stories, newest first. Times MT. Stories about the Nuggets are highlighted.";

  const key = nug ? "news:nuggets" : "news";
  const slot = nug ? "newsTeam" : "news";
  const entry = state[slot] || readCache(key);
  if (entry && !state[slot]) state[slot] = entry;
  if (!entry) {
    box.innerHTML = `<p class="placeholder card">Loading news…</p>`;
    return;
  }
  const items = nug ? entry.items.filter((a) => a.nuggets) : entry.items;
  if (!items.length) {
    box.innerHTML = `<p class="placeholder card">${entry.missing ? "Couldn't load news." : nug ? "No Nuggets news listed right now." : "No NBA news listed right now."}</p>`;
  } else {
    const now = Date.now();
    box.innerHTML = `<div class="news-list">${items.map((a) => newsItemHtml(a, now, { showBadge: !nug })).join("")}</div>`;
  }
  setStatus(entry.stale && !entry.missing ? `Couldn't load the latest news. Still showing the last good data.` : "");
}

async function loadStandings() {
  const prev = state.standings || readCache("confStandings");
  try {
    const data = await fetchConferenceStandings();
    state.standings = { conferences: data.conferences, season: data.season, fetchedAt: Date.now(), stale: false };
    writeCache("confStandings", state.standings);
  } catch {
    if (prev) state.standings = { ...prev, stale: true };
    else state.standings = { conferences: [], fetchedAt: 0, stale: true, missing: true };
  }
}

function renderStandings() {
  const box = $("standings-list");
  const entry = state.standings || readCache("confStandings");
  if (entry && !state.standings) state.standings = entry;
  $("standings-caption").textContent = `${entry?.season ? `${entry.season} ` : ""}Eastern and Western Conference standings from ESPN. Tap a team for its roster.`;
  if (!entry) {
    box.innerHTML = `<p class="placeholder card">Loading standings…</p>`;
    setStatus("");
    return;
  }
  if (!entry.conferences.length) {
    box.innerHTML = `<p class="placeholder card">Couldn't load the standings.</p>`;
    setStatus("");
    return;
  }
  box.innerHTML = `<div class="st-grid">${entry.conferences.map(standingsTableHtml).join("")}</div>`;
  setStatus(entry.stale ? "Couldn't load the latest standings. Still showing the last good data." : "");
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
  $("view-news").hidden = state.view !== "news";
  $("view-standings").hidden = state.view !== "standings";
}

function render() {
  renderTabs();
  if (state.view === "scores") renderScores();
  else if (state.view === "transactions") renderTransactions();
  else if (state.view === "news") renderNews();
  else if (state.view === "standings") renderStandings();
  else renderUpcoming();
}

// Loads the data for the current tab once (on page open, tab change, day change or
// filter change). There is no timer: nothing re-polls on its own.
async function loadCurrentView() {
  if (state.busy) {
    state.reloadPending = true;
    return;
  }
  state.busy = true;
  try {
    do {
      state.reloadPending = false;
      const today = denverYmd();
      if (state.followToday && state.view === "scores") state.day = today;
      if (state.view === "scores") {
        await loadDay(state.day);
      } else if (state.view === "transactions") {
        await loadTransactions();
      } else if (state.view === "news") {
        await loadNews();
      } else if (state.view === "standings") {
        await loadStandings();
      } else if (state.upcomingNuggets) {
        await loadNuggets();
      } else {
        await loadUpcoming();
      }
      render();
    } while (state.reloadPending);
  } finally {
    state.busy = false;
  }
}

function setView(view) {
  if (state.view === view) return;
  state.view = view;
  writeHash();
  render();
  loadCurrentView();
}

function setDay(ymd, { follow = false } = {}) {
  state.day = ymd;
  state.followToday = follow || ymd === denverYmd();
  writeHash();
  render();
  loadCurrentView();
}

function boot() {
  state.day = denverYmd();
  readHash();
  pruneCache();

  $("prev-day").addEventListener("click", () => setDay(addDays(state.day, -1)));
  $("next-day").addEventListener("click", () => setDay(addDays(state.day, 1)));
  $("today-btn").addEventListener("click", () => setDay(denverYmd(), { follow: true }));
  for (const b of document.querySelectorAll(".tab")) b.addEventListener("click", () => setView(b.dataset.view));
  $("filter-all").addEventListener("click", () => {
    if (!state.upcomingNuggets) return;
    state.upcomingNuggets = false;
    writeHash();
    render();
    loadCurrentView();
  });
  $("filter-nuggets").addEventListener("click", () => {
    if (state.upcomingNuggets) return;
    state.upcomingNuggets = true;
    writeHash();
    render();
    loadCurrentView();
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
  $("news-filter-all").addEventListener("click", () => {
    if (!state.newsNuggets) return;
    state.newsNuggets = false;
    writeHash();
    render();
    loadCurrentView();
  });
  $("news-filter-nuggets").addEventListener("click", () => {
    if (state.newsNuggets) return;
    state.newsNuggets = true;
    writeHash();
    render();
    loadCurrentView();
  });
  $("games").addEventListener("click", (e) => {
    const btn = e.target.closest(".game-main");
    if (!btn) return;
    openGameModal(btn.closest(".game").dataset.id, btn);
  });
  $("upcoming-list").addEventListener("click", (e) => {
    if (e.target.closest("#upcoming-more")) {
      loadMoreUpcoming();
      return;
    }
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
    loadCurrentView();
  });
  window.addEventListener("popstate", () => {
    // Back button closes the top panel (player over team over game) instead of leaving the page.
    if (entityStack.length) popEntityPanel();
    else if (modalState.open) closeGameModal({ fromPop: true });
  });
  const entityModal = $("entity-modal");
  $("em-close").addEventListener("click", () => requestCloseEntityPanel());
  entityModal.addEventListener("click", (e) => {
    if (e.target === entityModal) requestCloseEntityPanel();
  });
  entityModal.addEventListener("cancel", (e) => {
    // Esc: close only this panel through history so the stack stays in sync.
    e.preventDefault();
    requestCloseEntityPanel();
  });
  entityModal.addEventListener("close", () => {
    if (entityStack.length) requestCloseEntityPanel();
  });

  // Team and player links anywhere on the page (including inside game cards, which are buttons).
  const entityFromEvent = (target) => {
    const el = target.closest?.("[data-player-id], [data-team-id]");
    if (!el) return null;
    if (el.dataset.playerId) return { kind: "player", id: el.dataset.playerId, el };
    return { kind: "team", id: el.dataset.teamId, el };
  };
  document.addEventListener("click", (e) => {
    const hit = entityFromEvent(e.target);
    if (!hit) return;
    e.preventDefault();
    e.stopPropagation();
    openEntityPanel(hit.kind, hit.id, hit.el);
  }, true);
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const hit = entityFromEvent(e.target);
    if (!hit || e.target !== hit.el) return;
    e.preventDefault();
    e.stopPropagation();
    openEntityPanel(hit.kind, hit.id, hit.el);
  }, true);

  render(); // show cached data immediately
  loadCurrentView();
}

if (isBrowser) {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
}
