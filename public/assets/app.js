/* Unemployment Watch - front end. Reads /data/unemployment.json (built by scripts/fetch-data.mjs). */
(() => {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const SVGNS = "http://www.w3.org/2000/svg";
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const FREQ = { M: "Monthly", Q: "Quarterly", A: "Annual" };
  const REFRESH_MS = 10 * 60 * 1000;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const state = { data: null, mode: "now", sort: "high", year: 2025, playing: false, rows: new Map(), openIso: null };

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (v, d = 1) => (v == null || !isFinite(v) ? "n/a" : v.toFixed(d));
  const flag = (c) => `/flags/${c.iso2.toLowerCase()}.svg`;

  function periodLabel(p, c) {
    if (/^\d{4}-\d{2}$/.test(p)) {
      const [y, m] = p.split("-").map(Number);
      if (c && c.source === "ibge") return `${MONTHS[(m + 9) % 12]}-${MONTHS[m - 1]} ${y}`;
      return `${MONTHS[m - 1]} ${y}`;
    }
    if (/^\d{4}-Q\d$/.test(p)) return `Q${p.slice(6)} ${p.slice(0, 4)}`;
    return p;
  }
  function periodEnd(p) {
    if (/^\d{4}-\d{2}$/.test(p)) { const [y, m] = p.split("-").map(Number); return Date.UTC(y, m, 0); }
    if (/^\d{4}-Q\d$/.test(p)) return Date.UTC(+p.slice(0, 4), +p.slice(6) * 3, 0);
    return Date.UTC(+p, 12, 0);
  }
  function periodX(p) { // fractional year, used for charts
    if (/^\d{4}-\d{2}$/.test(p)) { const [y, m] = p.split("-").map(Number); return y + (m - 0.5) / 12; }
    if (/^\d{4}-Q\d$/.test(p)) return +p.slice(0, 4) + (+p.slice(6) - 0.5) / 4;
    return +p + 0.5;
  }
  function ago(ms) {
    const m = Math.round(ms / 60000);
    if (m < 2) return "just now";
    if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60);
    if (h < 36) return `${h} h ago`;
    const d = Math.round(h / 24);
    return d < 60 ? `${d} days ago` : `${Math.round(d / 30)} months ago`;
  }
  function dayDiff(dateStr) { return Math.round((Date.parse(dateStr) - Date.now()) / 86400000); }
  function whenAgo(dateStr) {
    const d = -dayDiff(dateStr);
    if (d <= 0) return "today";
    if (d === 1) return "yesterday";
    if (d < 45) return `${d} days ago`;
    return `${Math.round(d / 30)} months ago`;
  }
  function whenAhead(dateStr) {
    const d = dayDiff(dateStr);
    if (d <= 0) return "any day now";
    if (d === 1) return "tomorrow";
    if (d < 45) return `in ${d} days`;
    return `in ${Math.round(d / 30)} months`;
  }

  // green (low) -> amber -> red (high)
  function colors(v) {
    const t = Math.max(0, Math.min(1, (v - 2) / 10));
    const h = 152 - 150 * Math.pow(t, 0.85);
    return [`hsl(${h + 12} 75% 48%)`, `hsl(${h} 85% 62%)`];
  }

  function animateNumber(el, to, { dur = 1100, dec = 1, suffix = "" } = {}) {
    const from = parseFloat(el.dataset.v ?? "0") || 0;
    el.dataset.v = to;
    if (reduced) { el.textContent = to.toFixed(dec) + suffix; return; }
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - k, 4);
      el.textContent = (from + (to - from) * e).toFixed(dec) + suffix;
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // ---------- value accessors ----------
  function annualAt(c, year) {
    const pts = c.annual?.points ?? [];
    if (!pts.length) return null;
    const y0 = Math.floor(year), f = year - y0;
    const a = pts.find((p) => +p.p === y0), b = pts.find((p) => +p.p === y0 + 1);
    if (a && b) return a.v + (b.v - a.v) * f;
    if (a && f < 0.001) return a.v;
    if (a && !b && y0 === +pts.at(-1).p) return a.v;
    return null;
  }
  const valueOf = (c) => (state.mode === "now" ? c.latest.v : annualAt(c, state.year));
  const changeOf = (c) => (c.yearAgo == null ? null : c.latest.v - c.yearAgo);

  // ---------- stats ----------
  function renderStats() {
    const cs = state.data.countries;
    const vals = cs.map((c) => c.latest.v);
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    const sorted = [...cs].sort((a, b) => a.latest.v - b.latest.v);
    const lo = sorted[0], hi = sorted.at(-1);
    const better = cs.filter((c) => changeOf(c) != null && changeOf(c) < -0.05).length;
    const withChange = cs.filter((c) => changeOf(c) != null).length;
    const box = $("#stats");
    const tiles = [
      { k: "Average of the 20", v: avg, s: "simple average, latest figures", glow: "rgba(124,156,255,.16)" },
      { k: "Lowest", v: lo.latest.v, s: lo.name, img: lo, glow: "rgba(61,220,151,.16)" },
      { k: "Highest", v: hi.latest.v, s: hi.name, img: hi, glow: "rgba(255,107,107,.16)" },
      { k: "Falling vs a year ago", v: better, dec: 0, suffix: ` / ${withChange}`, s: "countries with lower unemployment", glow: "rgba(177,140,255,.16)" },
    ];
    if (!box.children.length) {
      box.innerHTML = tiles.map((t) => `<div class="stat" style="--glow:${t.glow}"><div class="k">${esc(t.k)}</div><div class="v">0</div><div class="s"></div></div>`).join("");
    }
    tiles.forEach((t, i) => {
      const el = box.children[i];
      animateNumber($(".v", el), t.v, { dec: t.dec ?? 1, suffix: t.suffix ?? "%" });
      $(".s", el).innerHTML = (t.img ? `<img src="${flag(t.img)}" alt="">` : "") + esc(t.s);
    });
  }

  // ---------- board ----------
  const SPARK_UP = '<svg viewBox="0 0 12 12"><path d="M6 2.5l4 5.5H2z"/></svg>';
  const SPARK_DOWN = '<svg viewBox="0 0 12 12"><path d="M6 9.5L2 4h8z"/></svg>';

  function sparkPath(c) {
    const pts = c.history.slice(c.freq === "M" ? -36 : c.freq === "Q" ? -12 : -10);
    if (pts.length < 2) return "";
    const vs = pts.map((p) => p.v);
    const mn = Math.min(...vs), mx = Math.max(...vs), r = mx - mn || 1;
    return pts.map((p, i) => `${i ? "L" : "M"}${(i / (pts.length - 1)) * 80 + 2},${26 - ((p.v - mn) / r) * 22}`).join("");
  }

  function makeRow(c) {
    const el = document.createElement("div");
    el.className = "row";
    el.setAttribute("role", "listitem");
    el.tabIndex = 0;
    const [c1, c2] = colors(c.latest.v);
    const spCol = changeOf(c) != null && changeOf(c) > 0.05 ? "var(--bad)" : changeOf(c) != null && changeOf(c) < -0.05 ? "var(--good)" : "var(--muted)";
    el.innerHTML = `
      <div class="rank"></div>
      <img class="flag" src="${flag(c)}" alt="" loading="lazy">
      <div class="name"><b>${esc(c.name)}</b><small></small></div>
      <div class="track"><div class="bar" style="--c1:${c1};--c2:${c2}"></div><div class="val"></div></div>
      <div class="chg"></div>
      <svg class="spark" viewBox="0 0 84 30"><path d="${sparkPath(c)}" stroke="${spCol}"/></svg>
      <svg class="ring" viewBox="0 0 30 30"><title></title><circle class="rbg" cx="15" cy="15" r="11"/><circle class="rfg" cx="15" cy="15" r="11" stroke-dasharray="69.1" stroke-dashoffset="69.1"/></svg>`;
    el.addEventListener("click", () => openDetail(c.iso3));
    el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openDetail(c.iso3); } });
    return el;
  }

  function scaleMax(vals) {
    const s = vals.filter((v) => v != null).sort((a, b) => b - a);
    if (!s.length) return 10;
    // Keep the others readable: if the top value is an outlier, cut its bar.
    const second = s[1] ?? s[0];
    return s[0] > second * 1.8 ? Math.max(12, second * 1.25) : Math.max(8, s[0] * 1.08);
  }

  function renderBoard({ first = false } = {}) {
    const board = $("#board");
    const cs = state.data.countries;
    for (const c of cs) {
      if (!state.rows.has(c.iso3)) { const r = makeRow(c); state.rows.set(c.iso3, r); board.appendChild(r); }
    }
    const items = cs.map((c) => ({ c, v: valueOf(c) }));
    const cmp = {
      high: (a, b) => (b.v ?? -1) - (a.v ?? -1),
      low: (a, b) => (a.v ?? 999) - (b.v ?? 999),
      change: (a, b) => Math.abs(changeOf(b.c) ?? 0) - Math.abs(changeOf(a.c) ?? 0),
      fresh: (a, b) => periodEnd(b.c.latest.p) - periodEnd(a.c.latest.p) || (b.c.firstSeen > a.c.firstSeen ? 1 : -1),
      name: (a, b) => a.c.name.localeCompare(b.c.name),
    };
    const sortKey = state.mode === "time" ? (state.sort === "low" ? "low" : state.sort === "name" ? "name" : "high") : state.sort;
    items.sort(cmp[sortKey]);
    const max = scaleMax(items.map((i) => i.v));
    const rowH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--row")) || 64;
    board.style.height = `${items.length * rowH}px`;
    const now = Date.now();

    items.forEach(({ c, v }, i) => {
      const el = state.rows.get(c.iso3);
      el.style.transform = `translateY(${i * rowH}px)`;
      if (first && !reduced) setTimeout(() => el.classList.add("in"), 40 + i * 35);
      else el.classList.add("in");
      $(".rank", el).textContent = i + 1;
      const pct = v == null ? 0 : Math.min(1, v / max);
      const bar = $(".bar", el), val = $(".val", el);
      const setBar = () => {
        bar.style.width = `${pct * 100}%`;
        bar.style.maskImage = v != null && v > max ? "linear-gradient(90deg,#000 calc(100% - 22px),transparent calc(100% - 22px),transparent calc(100% - 16px),#000 calc(100% - 16px),#000 calc(100% - 10px),transparent calc(100% - 10px))" : "";
        const [c1, c2] = colors(v ?? 0);
        bar.style.setProperty("--c1", c1); bar.style.setProperty("--c2", c2);
        val.textContent = v == null ? "no data" : `${fmt(v, state.mode === "time" ? 1 : v < 10 ? 1 : 1)}%`;
        const inside = pct > 0.62;
        val.classList.toggle("inside", inside);
        val.style.left = inside ? `calc(${pct * 100}% - ${v > max ? 84 : 64}px)` : `calc(${pct * 100}%)`;
      };
      if (first && !reduced) setTimeout(setBar, 120 + i * 35); else setBar();

      const small = $(".name small", el);
      const chg = $(".chg", el);
      const ring = $(".ring", el);
      if (state.mode === "now") {
        small.textContent = `${periodLabel(c.latest.p, c)}, ${FREQ[c.freq].toLowerCase()}`;
        const d = changeOf(c);
        if (d == null) { chg.className = "chg flat"; chg.textContent = "new"; }
        else {
          const cls = d > 0.05 ? "up" : d < -0.05 ? "down" : "flat";
          chg.className = `chg ${cls}`;
          chg.innerHTML = (cls === "up" ? SPARK_UP : cls === "down" ? SPARK_DOWN : "") + `${d > 0 ? "+" : ""}${d.toFixed(1)} pt`;
          chg.title = `Change vs a year earlier (${fmt(c.yearAgo)}%)`;
        }
        const a = Date.parse(c.firstSeen), b = Date.parse(c.nextExpected);
        const prog = Math.max(0.03, Math.min(1, (now - a) / Math.max(1, b - a)));
        $(".rfg", ring).style.strokeDashoffset = `${69.1 * (1 - prog)}`;
        ring.classList.toggle("due", prog >= 1);
        $("title", ring).textContent = `Next figure expected ${whenAhead(c.nextExpected)}`;
        ring.style.visibility = "";
      } else {
        small.textContent = v == null ? "no annual data yet" : `${Math.floor(state.year)} annual`;
        chg.className = "chg flat"; chg.textContent = "";
        ring.style.visibility = "hidden";
      }
    });

    // reference line: average of the shown values
    let ref = $(".ref", board);
    const shown = items.filter((i) => i.v != null);
    if (shown.length) {
      if (!ref) { ref = document.createElement("div"); ref.className = "ref"; ref.innerHTML = "<span></span>"; board.appendChild(ref); }
      const avg = shown.reduce((a, i) => a + i.v, 0) / shown.length;
      const track = $(".track", state.rows.get(items[0].c.iso3));
      const tb = track.getBoundingClientRect(), bb = board.getBoundingClientRect();
      ref.style.left = `${tb.left - bb.left + (avg / max) * tb.width}px`;
      $("span", ref).textContent = `average ${avg.toFixed(1)}%`;
    }

    const over = items.find((i) => i.v != null && i.v > max);
    $("#boardFoot").textContent = state.mode === "now"
      ? `Tap a country for its full history. The ring shows how close the next official figure is.${over ? ` ${over.c.name}'s bar is cut so the others stay readable.` : ""}`
      : `Each row slides into its rank as the years pass.${over ? ` ${over.c.name}'s bar is cut so the others stay readable.` : ""}`;
  }

  // ---------- feeds ----------
  function renderFeeds() {
    const cs = state.data.countries;
    const recent = [...cs].sort((a, b) => (b.firstSeen > a.firstSeen ? 1 : b.firstSeen < a.firstSeen ? -1 : periodEnd(b.latest.p) - periodEnd(a.latest.p))).slice(0, 7);
    $("#feed").innerHTML = recent.map((c) => {
      const d = c.previous ? c.latest.v - c.previous.v : null;
      const dTxt = d == null ? "" : `${d > 0 ? "+" : ""}${d.toFixed(1)} pt`;
      return `<li data-iso="${c.iso3}"><img src="${flag(c)}" alt=""><div class="t"><b>${esc(c.name)}</b><small>${esc(periodLabel(c.latest.p, c))}, published ${whenAgo(c.firstSeen)}</small></div><div class="r">${fmt(c.latest.v)}%<small>${dTxt}</small></div></li>`;
    }).join("");
    const next = [...cs].filter((c) => c.freq !== "A" || dayDiff(c.nextExpected) < 120).sort((a, b) => (a.nextExpected > b.nextExpected ? 1 : -1)).slice(0, 7);
    $("#upcoming").innerHTML = next.map((c) => `<li data-iso="${c.iso3}"><img src="${flag(c)}" alt=""><div class="t"><b>${esc(c.name)}</b><small>${FREQ[c.freq]} figure after ${esc(periodLabel(c.latest.p, c))}</small></div><div class="r">${whenAhead(c.nextExpected)}<small>${new Date(c.nextExpected).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</small></div></li>`).join("");
    for (const li of document.querySelectorAll(".feed li")) li.addEventListener("click", () => openDetail(li.dataset.iso));

    const srcs = state.data.sources;
    $("#srcs").innerHTML = Object.values(srcs).map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener" title="${esc(s.note)}">${esc(s.name)}</a></li>`).join("");
  }

  function renderLive() {
    const d = state.data;
    const gen = Date.parse(d.generated);
    const stale = Date.now() - gen > 9 * 3600 * 1000;
    $("#live").classList.toggle("stale", stale);
    const newest = [...d.countries].sort((a, b) => (b.firstSeen > a.firstSeen ? 1 : -1))[0];
    $("#liveText").innerHTML = `Checked ${ago(Date.now() - gen)}<span class="long">, newest: ${esc(newest.name)} ${esc(periodLabel(newest.latest.p, newest))}</span>`;
  }

  // ---------- detail ----------
  function openDetail(iso3, push = true) {
    const c = state.data.countries.find((x) => x.iso3 === iso3);
    if (!c) return;
    state.openIso = iso3;
    const sheet = $("#sheet");
    sheet.hidden = false; sheet.classList.remove("closing");
    document.body.style.overflow = "hidden";
    if (push) history.replaceState(null, "", `#${iso3.toLowerCase()}`);
    const src = state.data.sources[c.source];
    const d = changeOf(c);
    const hist = c.history.map((p) => p.v);
    const lo = Math.min(...hist), hi = Math.max(...hist);
    const loP = c.history.find((p) => p.v === lo), hiP = c.history.find((p) => p.v === hi);
    const yrs = Math.max(1, Math.round(periodX(c.history.at(-1).p) - periodX(c.history[0].p)));
    $("#detail").innerHTML = `
      <div class="d-head"><img src="${flag(c)}" alt=""><div><h3 id="dTitle">${esc(c.name)}</h3><small>${esc(c.label)}, ${esc(periodLabel(c.latest.p, c))}</small></div></div>
      <div class="d-big"><div class="num"><span id="dNum">0.0</span><i>%</i></div>
        ${d == null ? "" : `<span class="chg ${d > 0.05 ? "up" : d < -0.05 ? "down" : "flat"}">${d > 0.05 ? SPARK_UP : d < -0.05 ? SPARK_DOWN : ""}${d > 0 ? "+" : ""}${d.toFixed(1)} pt in a year</span>`}</div>
      <div class="d-grid">
        <div><span>Previous figure</span><b>${c.previous ? fmt(c.previous.v) + "%" : "n/a"}</b></div>
        <div><span>A year earlier</span><b>${c.yearAgo != null ? fmt(c.yearAgo) + "%" : "n/a"}</b></div>
        <div><span>Low, last ${yrs} yrs</span><b>${fmt(lo)}%</b><span>${esc(periodLabel(loP.p, c))}</span></div>
        <div><span>High, last ${yrs} yrs</span><b>${fmt(hi)}%</b><span>${esc(periodLabel(hiP.p, c))}</span></div>
      </div>
      <div class="chips" id="dChips">
        <button class="chip" data-view="recent" aria-pressed="true">${FREQ[c.freq]} history</button>
        ${c.annual?.points?.length && c.freq !== "A" ? `<button class="chip" data-view="long" aria-pressed="false">Since 2000 (annual)</button>` : ""}
        ${c.source === "oecd" && state.data.reference.OECD ? `<button class="chip" data-ref="OECD" aria-pressed="false">Compare OECD average</button>` : ""}
      </div>
      <div class="chart" id="dChart"></div>
      <p class="d-src">Source: <a href="${esc(src.url)}" target="_blank" rel="noopener">${esc(src.name)}</a>. ${esc(src.note)}. Next figure expected ${whenAhead(c.nextExpected)}.</p>`;
    animateNumber($("#dNum"), c.latest.v, { dec: c.latest.v < 10 ? 1 : 1, dur: 900 });
    let view = c.freq === "A" ? "long" : "recent", ref = null;
    const draw = () => drawChart($("#dChart"), c, view, ref);
    draw();
    for (const b of document.querySelectorAll("#dChips .chip")) {
      b.addEventListener("click", () => {
        if (b.dataset.view) { view = b.dataset.view; for (const x of document.querySelectorAll("#dChips [data-view]")) x.setAttribute("aria-pressed", x === b); }
        if (b.dataset.ref) { ref = ref ? null : b.dataset.ref; b.setAttribute("aria-pressed", !!ref); }
        draw();
      });
    }
    $(".x", sheet).focus({ preventScroll: true });
  }

  function closeDetail() {
    const sheet = $("#sheet");
    if (sheet.hidden) return;
    sheet.classList.add("closing");
    setTimeout(() => { sheet.hidden = true; document.body.style.overflow = ""; }, reduced ? 0 : 230);
    state.openIso = null;
    history.replaceState(null, "", location.pathname);
  }

  function drawChart(box, c, view, refKey) {
    let pts, proj = [];
    if (view === "long") {
      pts = c.annual.points.map((p) => ({ x: +p.p + 0.5, v: p.v, label: p.p }));
      proj = (c.annual.projections ?? []).map((p) => ({ x: +p.p + 0.5, v: p.v, label: `${p.p} (IMF forecast)` }));
    } else {
      pts = c.history.map((p) => ({ x: periodX(p.p), v: p.v, label: periodLabel(p.p, c) }));
    }
    let refPts = [];
    if (refKey && view === "recent") {
      const x0 = pts[0].x;
      refPts = state.data.reference[refKey].history.map((p) => ({ x: periodX(p.p), v: p.v })).filter((p) => p.x >= x0);
    }
    const W = 700, H = 260, L = 34, R = 10, T = 14, B = 26;
    const all = [...pts, ...proj, ...refPts];
    const xmin = Math.min(...all.map((p) => p.x)), xmax = Math.max(...all.map((p) => p.x));
    let vmin = Math.min(...all.map((p) => p.v)), vmax = Math.max(...all.map((p) => p.v));
    const pad = (vmax - vmin) * 0.15 || 1;
    vmin = Math.max(0, Math.floor(vmin - pad)); vmax = Math.ceil(vmax + pad);
    const X = (x) => L + ((x - xmin) / (xmax - xmin || 1)) * (W - L - R);
    const Y = (v) => T + (1 - (v - vmin) / (vmax - vmin || 1)) * (H - T - B);
    const line = (ps) => ps.map((p, i) => `${i ? "L" : "M"}${X(p.x).toFixed(1)},${Y(p.v).toFixed(1)}`).join("");
    const [c1, c2] = colors(c.latest.v);
    const ticks = []; const stepV = Math.max(1, Math.ceil((vmax - vmin) / 5));
    for (let v = vmin; v <= vmax; v += stepV) ticks.push(v);
    const years = []; const span = xmax - xmin; const stepY = span > 16 ? 5 : span > 7 ? 2 : 1;
    for (let y = Math.ceil(xmin); y <= Math.floor(xmax); y++) if (y % stepY === 0) years.push(y);
    const gid = `g${Math.random().toString(36).slice(2)}`;
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Unemployment rate history of ${esc(c.name)}">
      <defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c2}" stop-opacity=".35"/><stop offset="1" stop-color="${c2}" stop-opacity="0"/></linearGradient></defs>
      <g class="grid">${ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${v}%</text>`).join("")}</g>
      <g class="xl">${years.map((y) => `<text x="${X(y)}" y="${H - 6}" text-anchor="middle">${y}</text>`).join("")}</g>
      <path class="area" fill="url(#${gid})" d="${line(pts)}L${X(pts.at(-1).x)},${H - B}L${X(pts[0].x)},${H - B}Z"/>
      ${refPts.length ? `<path class="refl" d="${line(refPts)}"/><text x="${X(refPts.at(-1).x) - 4}" y="${Y(refPts.at(-1).v) - 8}" text-anchor="end" fill="#97a0b5" font-size="11">${refKey} average</text>` : ""}
      ${proj.length ? `<path class="proj" stroke="${c2}" d="${line([pts.at(-1), ...proj])}"/>` : ""}
      <path class="line" stroke="${c2}" d="${line(pts)}"/>
      <line class="cross" y1="${T}" y2="${H - B}" x1="-10" x2="-10"/>
      <circle class="knob" r="6" fill="${c2}" cx="${X(pts.at(-1).x)}" cy="${Y(pts.at(-1).v)}"/>
    </svg><div class="tip"></div>`;
    const svg = $("svg", box), path = $(".line", box), area = $(".area", box);
    if (!reduced) {
      const len = path.getTotalLength();
      path.style.strokeDasharray = len; path.style.strokeDashoffset = len;
      path.getBoundingClientRect();
      path.style.transition = "stroke-dashoffset 1.3s cubic-bezier(.22,1,.36,1)";
      path.style.strokeDashoffset = 0;
      area.style.opacity = 0; area.style.transition = "opacity .9s .5s"; requestAnimationFrame(() => (area.style.opacity = 0.9));
    }
    const tip = $(".tip", box), knob = $(".knob", box), cross = $(".cross", box);
    const hov = [...pts, ...proj];
    const move = (e) => {
      const r = svg.getBoundingClientRect();
      const cx = ((e.touches ? e.touches[0].clientX : e.clientX) - r.left) * (W / r.width);
      let best = hov[0];
      for (const p of hov) if (Math.abs(X(p.x) - cx) < Math.abs(X(best.x) - cx)) best = p;
      knob.setAttribute("cx", X(best.x)); knob.setAttribute("cy", Y(best.v));
      cross.setAttribute("x1", X(best.x)); cross.setAttribute("x2", X(best.x));
      tip.innerHTML = `<b>${best.v.toFixed(1)}%</b> ${esc(best.label)}`;
      tip.style.left = `${(X(best.x) / W) * r.width}px`; tip.style.top = `${(Y(best.v) / H) * r.height}px`;
      tip.style.opacity = 1;
    };
    svg.addEventListener("pointermove", move);
    svg.addEventListener("touchmove", move, { passive: true });
    svg.addEventListener("pointerleave", () => {
      tip.style.opacity = 0;
      knob.setAttribute("cx", X(pts.at(-1).x)); knob.setAttribute("cy", Y(pts.at(-1).v));
      cross.setAttribute("x1", -10); cross.setAttribute("x2", -10);
    });
  }

  // ---------- modes / time machine ----------
  function setMode(mode) {
    if (state.mode === mode) return;
    state.mode = mode;
    for (const b of document.querySelectorAll("#modeTabs button")) b.setAttribute("aria-selected", b.dataset.mode === mode);
    movePill();
    $("#tm").hidden = mode !== "time";
    $("#board").classList.toggle("time", mode === "time");
    if (mode !== "time") stopPlay();
    const sel = $("#sortSel");
    for (const o of sel.options) o.disabled = mode === "time" && (o.value === "change" || o.value === "fresh");
    if (mode === "time" && sel.disabled !== true && (state.sort === "change" || state.sort === "fresh")) { state.sort = "high"; sel.value = "high"; }
    renderBoard();
  }
  function movePill() {
    const btn = $(`#modeTabs button[aria-selected=true]`), pill = $(".tab-pill");
    pill.style.width = `${btn.offsetWidth}px`;
    pill.style.transform = `translateX(${btn.offsetLeft - 4}px)`;
  }
  function setYear(y) {
    state.year = y;
    const r = $("#tmRange");
    r.value = y;
    r.style.setProperty("--p", `${((y - r.min) / (r.max - r.min)) * 100}%`);
    $("#tmYear").textContent = Math.floor(y + 0.001);
    renderBoard();
  }
  let raf = 0;
  function startPlay() {
    const r = $("#tmRange");
    if (state.year >= +r.max - 0.01) setYear(+r.min);
    state.playing = true; $("#play").classList.add("on"); $("#play").setAttribute("aria-label", "Pause");
    $("#board").classList.add("playing");
    let last = performance.now();
    const yearsPerSec = 1.25;
    const tick = (t) => {
      const dt = (t - last) / 1000; last = t;
      const y = Math.min(+r.max, state.year + dt * yearsPerSec);
      setYear(y);
      if (y >= +r.max) return stopPlay();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  function stopPlay() {
    cancelAnimationFrame(raf);
    state.playing = false; $("#play").classList.remove("on"); $("#play").setAttribute("aria-label", "Play");
    $("#board").classList.remove("playing");
  }

  // ---------- data loading / live refresh ----------
  async function load(bust = false) {
    const res = await fetch(`/data/unemployment.json${bust ? `?t=${Date.now()}` : ""}`, { cache: bust ? "no-store" : "default" });
    if (!res.ok) throw new Error(res.status);
    return res.json();
  }

  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg; t.classList.add("show");
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("show"), 6000);
  }

  async function refresh() {
    try {
      const fresh = await load(true);
      const old = state.data;
      if (fresh.generated === old.generated) return;
      const oldBy = Object.fromEntries(old.countries.map((c) => [c.iso3, c]));
      const changed = fresh.countries.filter((c) => !oldBy[c.iso3] || oldBy[c.iso3].latest.p !== c.latest.p || oldBy[c.iso3].latest.v !== c.latest.v);
      state.data = fresh;
      if (changed.length) {
        for (const c of changed) { const el = state.rows.get(c.iso3); el?.remove(); state.rows.delete(c.iso3); }
        renderAll();
        for (const c of changed) { const el = state.rows.get(c.iso3); if (el) { el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); } }
        const c = changed[0];
        toast(changed.length === 1 ? `New figure: ${c.name} ${fmt(c.latest.v)}% for ${periodLabel(c.latest.p, c)}` : `${changed.length} new figures just came in`);
      } else renderLive();
    } catch {}
  }

  function renderAll(first = false) {
    renderLive();
    renderStats();
    renderBoard({ first });
    renderFeeds();
    if (state.openIso) openDetail(state.openIso, false);
  }

  async function init() {
    try { state.data = await load(); }
    catch { $("#liveText").textContent = "Could not load data, retrying"; setTimeout(init, 8000); return; }
    const years = state.data.countries.flatMap((c) => (c.annual?.points ?? []).map((p) => +p.p));
    const r = $("#tmRange");
    r.min = Math.max(2000, Math.min(...years)); r.max = Math.max(...years);
    setYearSilently(+r.max);
    renderAll(true);
    movePill();
    const h = location.hash.slice(1).toUpperCase();
    if (h && state.data.countries.some((c) => c.iso3 === h)) openDetail(h, false);
    setInterval(refresh, REFRESH_MS);
    setInterval(renderLive, 60000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
  }
  function setYearSilently(y) {
    state.year = y; const r = $("#tmRange"); r.value = y; r.style.setProperty("--p", "100%"); $("#tmYear").textContent = y;
  }

  // ---------- events ----------
  for (const b of document.querySelectorAll("#modeTabs button")) b.addEventListener("click", () => setMode(b.dataset.mode));
  $("#sortSel").addEventListener("change", (e) => { state.sort = e.target.value; renderBoard(); });
  $("#tmRange").addEventListener("input", (e) => { stopPlay(); setYear(+e.target.value); });
  $("#tmRange").addEventListener("change", (e) => setYear(Math.round(+e.target.value)));
  $("#play").addEventListener("click", () => (state.playing ? stopPlay() : startPlay()));
  for (const el of document.querySelectorAll("[data-close]")) el.addEventListener("click", closeDetail);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDetail(); });
  addEventListener("resize", () => { movePill(); if (state.data) renderBoard(); });
  addEventListener("hashchange", () => { const h = location.hash.slice(1).toUpperCase(); if (h) openDetail(h, false); else closeDetail(); });

  init();
})();
