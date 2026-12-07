// NBA Scores: static page that reads ESPN's public scoreboard and team schedule JSON
// directly in the browser (both send Access-Control-Allow-Origin: *).

export const TZ = "America/Denver";
export const NUGGETS_ID = "7";
export const SCOREBOARD_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard";
export const NUGGETS_SCHEDULE_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/7/schedule";
export const UPCOMING_DAYS = 7;
export const LIVE_REFRESH_MS = 30 * 1000;
export const IDLE_REFRESH_MS = 5 * 60 * 1000;
export const CACHE_PREFIX = "nba-scores:v1:";

const LOGO_BASE = "https://a.espncdn.com/i/teamlogos/nba/500";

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
  return `${LOGO_BASE}/${dark ? "500-dark/" : ""}scoreboard/${abbr}.png`;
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
    return data && Array.isArray(data.games) ? data : null;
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

export function scoreCardHtml(g, expanded) {
  const s = statusInfo(g);
  const showScore = g.state !== "pre";
  return `<article class="game card${g.nuggets ? " nuggets" : ""}${expanded ? " open" : ""}" data-id="${esc(g.id)}">
    <button type="button" class="game-main" aria-expanded="${expanded ? "true" : "false"}" aria-controls="d-${esc(g.id)}">
      <div class="game-head">
        <span class="st st-${s.kind}">${s.kind === "live" ? `<span class="live-dot" aria-hidden="true"></span>` : ""}${esc(s.text)}</span>
        ${g.nuggets ? `<span class="badge">Nuggets</span>` : ""}
        <span class="more" aria-hidden="true">${expanded ? "Hide leaders" : "Leaders"} <svg viewBox="0 0 24 24" width="14" height="14"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M6 9l6 6 6-6"/></svg></span>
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
    <div class="details" id="d-${esc(g.id)}"${expanded ? "" : " hidden"}>${expanded ? leadersHtml(g) : ""}</div>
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
  return `<article class="up-row card${g.nuggets ? " nuggets" : ""}">
    <div class="up-time"><span class="st st-${s.kind}">${s.kind === "live" ? `<span class="live-dot" aria-hidden="true"></span>` : ""}${esc(s.text)}</span>${result}</div>
    ${matchup}
    <div class="up-tv">${broadcastsHtml(g)}${g.note ? `<p class="note">${esc(g.note)}</p>` : ""}</div>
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

// ---------------------------------------------------------------- app

const isBrowser = typeof document !== "undefined" && typeof window !== "undefined";

const state = {
  view: "scores",
  day: null,
  followToday: true,
  upcomingNuggets: false,
  expanded: new Set(),
  days: new Map(), // ymd -> { games, fetchedAt, stale }
  upcoming: null, // { days: { ymd: {games, fetchedAt} }, failed: [ymd] }
  nuggets: null, // { games, fetchedAt }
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
    box.innerHTML = entry.games.map((g) => scoreCardHtml(g, state.expanded.has(g.id))).join("");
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

function renderTabs() {
  for (const b of document.querySelectorAll(".tab")) {
    const on = b.dataset.view === state.view;
    b.setAttribute("aria-selected", on ? "true" : "false");
    b.tabIndex = on ? 0 : -1;
  }
  $("view-scores").hidden = state.view !== "scores";
  $("view-upcoming").hidden = state.view !== "upcoming";
}

function render() {
  renderTabs();
  if (state.view === "scores") renderScores();
  else renderUpcoming();
}

function currentGamesForRefresh() {
  if (state.view === "scores") return getDayEntry(state.day)?.games || [];
  if (state.upcomingNuggets) return state.nuggets?.games || [];
  return Object.values(state.upcoming?.days || {}).flatMap((d) => d.games || []);
}

function scheduleNext() {
  clearTimeout(state.timer);
  const ms = hasLive(currentGamesForRefresh()) ? LIVE_REFRESH_MS : IDLE_REFRESH_MS;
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
    } else if (state.upcomingNuggets) {
      await loadNuggets();
    } else {
      await loadUpcoming();
    }
    render();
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
  $("games").addEventListener("click", (e) => {
    const btn = e.target.closest(".game-main");
    if (!btn) return;
    const id = btn.closest(".game").dataset.id;
    if (state.expanded.has(id)) state.expanded.delete(id);
    else state.expanded.add(id);
    renderScores();
  });
  window.addEventListener("hashchange", () => {
    readHash();
    render();
    refresh();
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
