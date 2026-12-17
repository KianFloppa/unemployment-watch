// Unemployment Watch - data updater
// Pulls the newest official unemployment rates for 20 major economies from
// public statistics APIs and writes public/data/unemployment.json.
// Runs on a schedule in GitHub Actions (see .github/workflows/update-data.yml).
// Full documentation: docs/DATA.md

import { readFile, writeFile, mkdir } from "node:fs/promises";

const OUT_DIR = new URL("../public/data/", import.meta.url);
const OUT_FILE = new URL("unemployment.json", OUT_DIR);
const UPDATES_FILE = new URL("updates.json", OUT_DIR);

// The 19 G20 member countries plus Spain (permanent G20 guest).
export const COUNTRIES = [
  { iso3: "USA", iso2: "US", name: "United States", region: "Americas" },
  { iso3: "CHN", iso2: "CN", name: "China", region: "Asia" },
  { iso3: "DEU", iso2: "DE", name: "Germany", region: "Europe" },
  { iso3: "JPN", iso2: "JP", name: "Japan", region: "Asia" },
  { iso3: "IND", iso2: "IN", name: "India", region: "Asia" },
  { iso3: "GBR", iso2: "GB", name: "United Kingdom", region: "Europe" },
  { iso3: "FRA", iso2: "FR", name: "France", region: "Europe" },
  { iso3: "ITA", iso2: "IT", name: "Italy", region: "Europe" },
  { iso3: "CAN", iso2: "CA", name: "Canada", region: "Americas" },
  { iso3: "BRA", iso2: "BR", name: "Brazil", region: "Americas" },
  { iso3: "RUS", iso2: "RU", name: "Russia", region: "Europe" },
  { iso3: "KOR", iso2: "KR", name: "South Korea", region: "Asia" },
  { iso3: "AUS", iso2: "AU", name: "Australia", region: "Oceania" },
  { iso3: "MEX", iso2: "MX", name: "Mexico", region: "Americas" },
  { iso3: "ESP", iso2: "ES", name: "Spain", region: "Europe" },
  { iso3: "IDN", iso2: "ID", name: "Indonesia", region: "Asia" },
  { iso3: "TUR", iso2: "TR", name: "Turkey", region: "Europe" },
  { iso3: "SAU", iso2: "SA", name: "Saudi Arabia", region: "Middle East" },
  { iso3: "ARG", iso2: "AR", name: "Argentina", region: "Americas" },
  { iso3: "ZAF", iso2: "ZA", name: "South Africa", region: "Africa" },
];

const OECD_MEMBERS = ["USA", "DEU", "JPN", "GBR", "FRA", "ITA", "CAN", "KOR", "AUS", "MEX", "ESP", "TUR"];
const ILO_QUARTERLY = ["ZAF", "SAU", "IND", "IDN", "RUS", "BRA", "ARG"];
const ILO_MONTHLY = ["RUS"];

export const SOURCES = {
  oecd: {
    name: "OECD Infra-annual labour statistics",
    url: "https://data-explorer.oecd.org/",
    note: "Seasonally adjusted, harmonised ILO definition, age 15+",
  },
  ibge: {
    name: "IBGE (Brazil) PNAD Continua",
    url: "https://sidra.ibge.gov.br/tabela/6381",
    note: "Rolling three-month average, age 14+",
  },
  indec: {
    name: "INDEC (Argentina) EPH via datos.gob.ar",
    url: "https://datos.gob.ar/series/api/series/?ids=45.2_ECTDT_0_T_33",
    note: "Quarterly, 31 urban areas",
  },
  ilo: {
    name: "ILOSTAT (International Labour Organization)",
    url: "https://ilostat.ilo.org/data/",
    note: "National labour force surveys, age 15+",
  },
  imf: {
    name: "IMF World Economic Outlook",
    url: "https://www.imf.org/external/datamapper/LUR@WEO",
    note: "Annual average; the latest year can be an IMF estimate",
  },
};

// Typical delay between the end of a period and its publication, in days.
// Only used to guess the next release before the first real release was observed.
const TYPICAL_LAG = { oecd: 40, ibge: 30, indec: 80, ilo: 120, imf: 105 };
const STEP_DAYS = { M: 30.4, Q: 91.3, A: 365.25 };

const UA = { "User-Agent": "unemployment-watch-bot (+https://github.com/KianFloppa/unemployment-watch)" };

async function get(url, { type = "text", tries = 5 } = {}) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(90_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return type === "json" ? await res.json() : await res.text();
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 5000 * (i + 1)));
    }
  }
  throw lastErr;
}

function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  const split = (l) => {
    const out = []; let cur = ""; let q = false;
    for (const ch of l) {
      if (ch === '"') q = !q;
      else if (ch === "," && !q) { out.push(cur); cur = ""; }
      else cur += ch;
    }
    out.push(cur);
    return out;
  };
  const head = split(lines[0]);
  return lines.slice(1).map((l) => Object.fromEntries(split(l).map((v, i) => [head[i], v])));
}

const round = (v) => Math.round(v * 100) / 100;

// Period helpers. Periods are "YYYY-MM" (M), "YYYY-Qn" (Q) or "YYYY" (A).
export function periodEnd(p) {
  if (/^\d{4}-\d{2}$/.test(p)) { const [y, m] = p.split("-").map(Number); return new Date(Date.UTC(y, m, 0)); }
  if (/^\d{4}-Q\d$/.test(p)) { const y = +p.slice(0, 4), q = +p.slice(6); return new Date(Date.UTC(y, q * 3, 0)); }
  return new Date(Date.UTC(+p, 12, 0));
}

function series(source, freq, points, extra = {}) {
  points = points
    .filter((x) => Number.isFinite(x.v))
    .sort((a, b) => periodEnd(a.p) - periodEnd(b.p));
  // de-duplicate periods
  const seen = new Map();
  for (const x of points) seen.set(x.p, round(x.v));
  return { source, freq, points: [...seen].map(([p, v]) => ({ p, v })), ...extra };
}

// ---------- sources ----------

async function fromOecd() {
  const areas = [...OECD_MEMBERS, "EU", "OECD", "G7"].join("+");
  const url = `https://sdmx.oecd.org/public/rest/data/OECD.SDD.TPS,DSD_LFS@DF_IALFS_UNE_M,1.0/${areas}.UNE_LF_M...Y._T.Y_GE15..M?startPeriod=2015-01&format=csvfile`;
  const rows = parseCsv(await get(url));
  const by = {};
  for (const r of rows) (by[r.REF_AREA] ??= []).push({ p: r.TIME_PERIOD, v: parseFloat(r.OBS_VALUE) });
  const out = {};
  for (const [k, pts] of Object.entries(by)) out[k] = series("oecd", "M", pts, { label: "Monthly, seasonally adjusted" });
  return out;
}

async function fromIbge() {
  const j = await get("https://apisidra.ibge.gov.br/values/t/6381/n1/all/v/4099/p/last%20150", { type: "json" });
  const pts = j.slice(1).map((r) => ({ p: `${r.D3C.slice(0, 4)}-${r.D3C.slice(4)}`, v: parseFloat(r.V) }));
  return { BRA: series("ibge", "M", pts, { label: "Monthly, rolling 3-month average" }) };
}

async function fromIndec() {
  const j = await get("https://apis.datos.gob.ar/series/api/series/?ids=45.2_ECTDT_0_T_33&limit=200&format=json", { type: "json" });
  const pts = j.data.map(([d, v]) => {
    const y = d.slice(0, 4), m = +d.slice(5, 7);
    return { p: `${y}-Q${Math.floor((m - 1) / 3) + 1}`, v: v * 100 };
  });
  return { ARG: series("indec", "Q", pts, { label: "Quarterly" }) };
}

function iloPeriod(t) {
  if (/M\d\d$/.test(t)) return `${t.slice(0, 4)}-${t.slice(5)}`;
  if (/Q\d$/.test(t)) return `${t.slice(0, 4)}-Q${t.slice(5)}`;
  return t;
}

async function fromIlo(freq, areas) {
  const url = `https://rplumber.ilo.org/data/indicator/?id=UNE_DEAP_SEX_AGE_RT_${freq}&ref_area=${areas.join("+")}&sex=SEX_T&classif1=AGE_YTHADULT_YGE15&timefrom=2012&type=code&format=.csv`;
  const rows = parseCsv(await get(url));
  // A country can have several survey sources; keep the one with the newest data.
  const by = {};
  for (const r of rows) ((by[r.ref_area] ??= {})[r.source] ??= []).push({ p: iloPeriod(r.time), v: parseFloat(r.obs_value) });
  const out = {};
  for (const [c, srcs] of Object.entries(by)) {
    const cands = Object.values(srcs).map((pts) => series("ilo", freq, pts, { label: freq === "M" ? "Monthly" : "Quarterly" }));
    cands.sort((a, b) => periodEnd(b.points.at(-1).p) - periodEnd(a.points.at(-1).p) || b.points.length - a.points.length);
    out[c] = cands[0];
  }
  return out;
}

async function fromImf() {
  const codes = COUNTRIES.map((c) => c.iso3).join("/");
  const j = await get(`https://www.imf.org/external/datamapper/api/v1/LUR/${codes}`, { type: "json" });
  const lastActual = new Date().getUTCFullYear() - 1; // later years are projections
  const out = {};
  for (const c of COUNTRIES) {
    const vals = j.values?.LUR?.[c.iso3] ?? {};
    const pts = Object.entries(vals).filter(([y]) => +y >= 2000 && +y <= lastActual).map(([p, v]) => ({ p, v }));
    const proj = Object.entries(vals).filter(([y]) => +y > lastActual && +y <= lastActual + 6).map(([p, v]) => ({ p, v: round(v) }));
    out[c.iso3] = series("imf", "A", pts, { label: "Annual", projections: proj });
  }
  return out;
}

// Labour force size (people working or looking for work, ILO modelled estimates incl. projections),
// used to turn rates into numbers of people.
async function fromIloLabourForce() {
  const codes = COUNTRIES.map((c) => c.iso3).join("+");
  const url = `https://rplumber.ilo.org/data/indicator/?id=EAP_2EAP_SEX_AGE_NB_A&ref_area=${codes}&sex=SEX_T&classif1=AGE_YTHADULT_YGE15&timefrom=2024&type=code&format=.csv`;
  const rows = parseCsv(await get(url));
  const out = {};
  for (const r of rows) {
    const v = parseFloat(r.obs_value);
    if (Number.isFinite(v)) (out[r.ref_area] ??= {})[r.time] = Math.round(v); // thousands of people
  }
  return out;
}

// ---------- assemble ----------

function addDays(d, n) { return new Date(d.getTime() + n * 86400000); }
const iso = (d) => d.toISOString().slice(0, 10);

function valueAgo(points, latest, months) {
  const target = periodEnd(latest.p);
  target.setUTCMonth(target.getUTCMonth() - months);
  let best = null;
  for (const x of points) {
    const diff = Math.abs(periodEnd(x.p) - target) / 86400000;
    if (diff < 20 && (!best || diff < best.diff)) best = { ...x, diff };
  }
  return best ? best.v : null;
}

async function main() {
  const now = new Date();
  const jobs = {
    oecd: fromOecd(),
    ibge: fromIbge(),
    indec: fromIndec(),
    iloQ: fromIlo("Q", ILO_QUARTERLY),
    iloM: fromIlo("M", ILO_MONTHLY),
    imf: fromImf(),
    lf: fromIloLabourForce(),
  };
  const results = {};
  const errors = [];
  for (const [k, p] of Object.entries(jobs)) {
    try { results[k] = await p; console.log(`ok   ${k}: ${Object.keys(results[k]).length} series`); }
    catch (e) { results[k] = {}; errors.push(`${k}: ${e.message}`); console.error(`FAIL ${k}: ${e.message}`); }
  }

  let previous = null;
  try { previous = JSON.parse(await readFile(OUT_FILE, "utf8")); } catch {}
  let updates = [];
  try { updates = JSON.parse(await readFile(UPDATES_FILE, "utf8")); } catch {}
  const prevBy = Object.fromEntries((previous?.countries ?? []).map((c) => [c.iso3, c]));

  // Source priority when two series end in the same period.
  const priority = { oecd: 0, ibge: 1, indec: 1, ilo: 2, imf: 3 };
  const countries = [];
  for (const c of COUNTRIES) {
    const cands = [results.oecd[c.iso3], results.ibge[c.iso3], results.indec[c.iso3], results.iloM[c.iso3], results.iloQ[c.iso3], results.imf[c.iso3]]
      .filter((s) => s && s.points.length);
    const prev = prevBy[c.iso3];
    if (!cands.length) {
      if (prev) countries.push({ ...prev, stale: true });
      continue;
    }
    cands.sort((a, b) => periodEnd(b.points.at(-1).p) - periodEnd(a.points.at(-1).p) || priority[a.source] - priority[b.source]);
    const main = cands[0];
    const latest = main.points.at(-1);
    // A source being down must never make the site worse: keep the last good entry.
    if (prev && periodEnd(prev.latest.p) > periodEnd(latest.p)) {
      countries.push({ ...prev, stale: true });
      continue;
    }
    const prevPoint = main.points.at(-2) ?? null;

    // Release tracking: when did we first see this latest period?
    let firstSeen = iso(now);
    let isNew = true;
    if (prev && prev.latest.p === latest.p && prev.source === main.source) {
      firstSeen = prev.firstSeen ?? firstSeen;
      isNew = false;
    } else if (!prev) {
      // First run: estimate the publication date instead of claiming "today".
      firstSeen = iso(addDays(periodEnd(latest.p), TYPICAL_LAG[main.source]));
      if (firstSeen > iso(now)) firstSeen = iso(now);
      isNew = false;
    }
    let nextExpected = addDays(new Date(firstSeen), STEP_DAYS[main.freq]);
    while (nextExpected < now) nextExpected = addDays(nextExpected, main.freq === "A" ? 30 : 7);

    if (isNew && prev) {
      updates.unshift({
        date: now.toISOString(), iso3: c.iso3, name: c.name, period: latest.p, value: latest.v,
        before: prev.latest.p === latest.p ? prev.latest.v : (prevPoint?.v ?? null), source: main.source,
      });
    }

    const imf = results.imf[c.iso3] ?? prev?.annual ?? null;
    countries.push({
      ...c,
      source: main.source,
      freq: main.freq,
      label: main.label,
      latest,
      previous: prevPoint,
      yearAgo: valueAgo(main.points, latest, 12),
      firstSeen,
      nextExpected: iso(nextExpected),
      history: main.points.slice(main.freq === "M" ? -132 : main.freq === "Q" ? -48 : -27),
      annual: imf ? { points: imf.points, projections: imf.projections ?? [] } : null,
      labourForce: results.lf[c.iso3] ?? prev?.labourForce ?? null,
      sourcesTried: cands.map((s) => ({ source: s.source, freq: s.freq, latest: s.points.at(-1).p })),
    });
  }

  const ref = {};
  for (const k of ["EU", "OECD", "G7"]) if (results.oecd[k]) ref[k] = { latest: results.oecd[k].points.at(-1), history: results.oecd[k].points.slice(-132) };

  const data = {
    generated: now.toISOString(),
    lastChange: previous?.lastChange ?? now.toISOString(),
    countries,
    reference: Object.keys(ref).length ? ref : previous?.reference ?? {},
    sources: SOURCES,
    errors,
  };

  // Only bump lastChange when actual figures changed (keeps git history clean).
  const fingerprint = (d) => JSON.stringify(d?.countries?.map((c) => [c.iso3, c.history, c.annual, c.labourForce]) ?? null);
  const changed = fingerprint(previous) !== fingerprint(data);
  if (changed) data.lastChange = now.toISOString();

  await mkdir(OUT_DIR, { recursive: true });
  if (changed || !previous) {
    await writeFile(OUT_FILE, JSON.stringify(data));
    await writeFile(UPDATES_FILE, JSON.stringify(updates.slice(0, 60)));
    console.log(`written: ${countries.length} countries, ${updates.length} update events`);
  } else {
    console.log("no new figures, nothing written");
  }
  if (errors.length && countries.length < COUNTRIES.length) process.exitCode = 1;
}

main();
