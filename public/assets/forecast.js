/* Unemployment Watch - forecast and scenario explorer.
 * Method (also in docs/FORECAST.md):
 *   rate(c, y) = latest(c) + [IMF(c, y) - IMF(c, now)]                 official path, anchored to today's figure
 *              + phase(y) * highRiskShare(c) * aiLoss                   AI and robots
 *              + yearsFromNow(y) * (heat2030 - heat1995) / 35 * heatX   extra work hours lost to heat, counted as unemployment
 *   phase(y) runs linearly from 0 now to 1 in the end year.
 */
(() => {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const NOW = new Date().getUTCFullYear();
  const END = 2031;
  const st = { data: null, inp: null, ai: 0, heat: 0, preset: "official", rows: new Map(), shown: { avg: null, people: null } };

  function colors(v) {
    const t = Math.max(0, Math.min(1, (v - 2) / 10));
    const h = 152 - 150 * Math.pow(t, 0.85);
    return [`hsl(${h + 12} 75% 48%)`, `hsl(${h} 85% 62%)`];
  }

  function imfAt(c, y) {
    const all = [...(c.annual?.points ?? []), ...(c.annual?.projections ?? [])];
    let best = null;
    for (const p of all) if (+p.p <= y && (!best || +p.p > +best.p)) best = p;
    return best ? best.v : null;
  }
  function lfAt(c, y) {
    const lf = c.labourForce ?? {};
    const ys = Object.keys(lf).map(Number).sort((a, b) => a - b);
    if (!ys.length) return null;
    const pick = ys.filter((k) => k <= y).pop() ?? ys[0];
    return lf[pick] * 1000;
  }

  function rateAt(c, y) {
    const inp = st.inp.countries[c.iso3];
    const imfNow = imfAt(c, NOW), imfY = imfAt(c, y);
    const base = c.latest.v + (imfNow != null && imfY != null ? imfY - imfNow : 0);
    const phase = Math.max(0, Math.min(1, (y - NOW) / (END - NOW)));
    const ai = phase * inp.aiHighRisk * (st.ai / 100);
    const heat = Math.max(0, y - NOW) * ((inp.heat2030 - inp.heat1995) / 35) * st.heat;
    return { base, ai, heat, total: Math.max(0, base + ai + heat) };
  }

  function animateText(el, from, to, fmt, dur = 700) {
    if (reduced || from == null) { el.textContent = fmt(to); return; }
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmt(from + (to - from) * e);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  const millions = (n) => (Math.abs(n) >= 1e9 ? `${(n / 1e9).toFixed(2)} bn` : `${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)} million`);

  // ---------- render ----------
  function renderPresets() {
    $("#presets").innerHTML = st.inp.presets.map((p) => `<button role="radio" data-id="${p.id}" aria-checked="${p.id === st.preset}">${esc(p.name)}</button>`).join("");
    for (const b of document.querySelectorAll("#presets button")) b.addEventListener("click", () => applyPreset(b.dataset.id));
    const p = st.inp.presets.find((x) => x.id === st.preset);
    $("#presetText").textContent = p ? p.text : "Your own scenario.";
  }

  function applyPreset(id) {
    const p = st.inp.presets.find((x) => x.id === id);
    st.preset = id;
    const from = { ai: st.ai, heat: st.heat };
    if (reduced) { st.ai = p.ai; st.heat = p.heat; syncKnobs(); renderPresets(); return render(); }
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / 650), e = 1 - Math.pow(1 - k, 3);
      st.ai = from.ai + (p.ai - from.ai) * e; st.heat = from.heat + (p.heat - from.heat) * e;
      syncKnobs(); render(k === 1);
      if (k < 1) requestAnimationFrame(step);
    };
    renderPresets();
    requestAnimationFrame(step);
  }

  function syncKnobs() {
    const a = $("#aiR"), h = $("#heatR");
    a.value = st.ai; h.value = st.heat;
    a.style.setProperty("--p", `${(st.ai / 50) * 100}%`);
    h.style.setProperty("--p", `${(st.heat / 5) * 100}%`);
    $("#aiV").textContent = `${st.ai.toFixed(st.ai < 10 ? 1 : 0)}%`;
    $("#heatV").textContent = st.heat < 0.05 ? "off" : `${st.heat.toFixed(1)}x`;
  }

  function render(final = true) {
    const cs = st.data.countries;
    let lfNow = 0, unNow = 0, lfEnd = 0, unEnd = 0, unBase = 0;
    const res = cs.map((c) => {
      const r = rateAt(c, END);
      const lfN = lfAt(c, NOW), lfE = lfAt(c, END);
      if (lfN && lfE) {
        lfNow += lfN; unNow += lfN * c.latest.v / 100;
        lfEnd += lfE; unEnd += lfE * r.total / 100; unBase += lfE * r.base / 100;
      }
      return { c, r, extraPeople: lfE ? (lfE * (r.total - c.latest.v)) / 100 : null };
    });
    const rateNow = (unNow / lfNow) * 100, rateEnd = (unEnd / lfEnd) * 100;

    // summary
    const sum = $("#fcSum");
    if (!sum.children.length) {
      sum.innerHTML = `
        <div class="fc-big"><span>All 20 combined, ${END}</span><b id="fcRate">0%</b><small id="fcRateSub"></small></div>
        <div class="fc-big"><span>People out of work, ${END}</span><b id="fcPeople">0</b><small id="fcPeopleSub"></small></div>
        <div class="fc-big"><span>Of that, caused by the scenario</span><b id="fcExtra">0</b><small id="fcExtraSub"></small></div>`;
    }
    const prev = st.shown;
    animateText($("#fcRate"), prev.rate, rateEnd, (v) => `${v.toFixed(1)}%`);
    $("#fcRateSub").textContent = `today ${rateNow.toFixed(1)}% (weighted by workforce)`;
    animateText($("#fcPeople"), prev.people, unEnd, millions);
    $("#fcPeopleSub").textContent = `today ${millions(unNow)}`;
    const extra = unEnd - unBase;
    animateText($("#fcExtra"), prev.extra, extra, (v) => (v < 5e4 ? "none" : `+${millions(v)}`));
    $("#fcExtraSub").textContent = extra < 5e4 ? "official forecast only" : "on top of the official forecast";
    st.shown = { rate: rateEnd, people: unEnd, extra };
    $("#fcRate").style.color = colors(rateEnd)[1];

    renderList(res);
    renderChart();
  }

  function renderList(res) {
    const box = $("#fcList");
    const sorted = [...res].sort((a, b) => b.r.total - a.r.total);
    const max = Math.max(14, ...sorted.slice(1).map((x) => x.r.total)) * 1.1;
    const rowH = innerWidth < 560 ? 46 : 42;
    box.style.height = `${sorted.length * rowH}px`;
    sorted.forEach(({ c, r, extraPeople }, i) => {
      let el = st.rows.get(c.iso3);
      if (!el) {
        el = document.createElement("div");
        el.className = "fc-row"; el.setAttribute("role", "listitem");
        el.innerHTML = `<img src="/flags/${c.iso2.toLowerCase()}.svg" alt=""><span class="n">${esc(c.name)}</span>
          <div class="fc-track"><div class="fc-base"></div><div class="fc-add ai"></div><div class="fc-add heat"></div><i class="fc-now" title="today"></i></div>
          <b class="v"></b><span class="d"></span>`;
        el.addEventListener("click", () => { location.hash = c.iso3.toLowerCase(); });
        box.appendChild(el); st.rows.set(c.iso3, el);
      }
      el.style.transform = `translateY(${i * rowH}px)`;
      const w = (v) => `${Math.min(100, (Math.max(0, v) / max) * 100)}%`;
      const baseW = Math.min(r.base, max);
      $(".fc-base", el).style.width = w(baseW);
      const [c1, c2] = colors(r.base);
      $(".fc-base", el).style.background = `linear-gradient(90deg,${c1},${c2})`;
      $(".fc-add.ai", el).style.left = w(baseW); $(".fc-add.ai", el).style.width = w(Math.min(r.ai, max - baseW));
      $(".fc-add.heat", el).style.left = w(baseW + r.ai); $(".fc-add.heat", el).style.width = w(Math.min(r.heat, Math.max(0, max - baseW - r.ai)));
      $(".fc-now", el).style.left = w(Math.min(c.latest.v, max));
      $(".v", el).textContent = `${r.total.toFixed(1)}%`;
      const d = r.total - c.latest.v;
      const dEl = $(".d", el);
      dEl.className = `d ${d > 0.05 ? "up" : d < -0.05 ? "down" : ""}`;
      dEl.textContent = `${d > 0 ? "+" : ""}${d.toFixed(1)} pt` + (extraPeople != null && Math.abs(extraPeople) >= 5e4 ? `, ${extraPeople > 0 ? "+" : "-"}${millions(Math.abs(extraPeople))}` : "");
      el.title = `${c.name} ${END}: official path ${r.base.toFixed(1)}%, AI and robots +${r.ai.toFixed(1)}, heat +${r.heat.toFixed(2)}`;
    });
  }

  // average of the 20 (same countries every year), actual from 2018, then official vs scenario path
  function renderChart() {
    const cs = st.data.countries;
    const years = []; for (let y = 2018; y <= END; y++) years.push(y);
    const actual = [], base = [], scen = [];
    for (const y of years) {
      if (y < NOW) {
        const vals = cs.map((c) => (c.annual?.points ?? []).find((p) => +p.p === y)?.v).filter((v) => v != null);
        if (vals.length === cs.length) actual.push({ y, v: vals.reduce((a, b) => a + b, 0) / vals.length });
      } else {
        const rs = cs.map((c) => rateAt(c, y));
        base.push({ y, v: rs.reduce((a, r) => a + r.base, 0) / rs.length });
        scen.push({ y, v: rs.reduce((a, r) => a + r.total, 0) / rs.length });
      }
    }
    const nowAvg = cs.reduce((a, c) => a + c.latest.v, 0) / cs.length;
    const bridge = { y: NOW, v: nowAvg };
    if (actual.length) actual.push({ y: NOW, v: nowAvg });
    const all = [...actual, ...base, ...scen];
    const box = $("#fcChart"); const W = Math.max(320, Math.min(900, box.clientWidth || 700)), H = W < 500 ? 220 : 240, L = 34, R = W < 500 ? 52 : 64, T = 16, B = 26;
    let vmin = Math.min(...all.map((p) => p.v)), vmax = Math.max(...all.map((p) => p.v));
    vmin = Math.max(0, Math.floor(vmin - 1)); vmax = Math.ceil(vmax + 1);
    const X = (y) => L + ((y - years[0]) / (END - years[0])) * (W - L - R);
    const Y = (v) => T + (1 - (v - vmin) / (vmax - vmin)) * (H - T - B);
    const line = (ps) => ps.map((p, i) => `${i ? "L" : "M"}${X(p.y).toFixed(1)},${Y(p.v).toFixed(1)}`).join("");
    const sc = [bridge, ...scen.filter((p) => p.y > NOW)], bs = [bridge, ...base.filter((p) => p.y > NOW)];
    const band = `${line(sc)}L${[...bs].reverse().map((p) => `${X(p.y).toFixed(1)},${Y(p.v).toFixed(1)}`).join("L")}Z`;
    const ticks = []; const step = Math.max(1, Math.ceil((vmax - vmin) / 4)); for (let v = vmin; v <= vmax; v += step) ticks.push(v);
    const last = sc.at(-1), lastB = bs.at(-1);
    const col = colors(last.v)[1];
    $("#fcChart").innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Average unemployment rate of the 20 countries, actual and forecast">
      <g class="grid">${ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${v}%</text>`).join("")}</g>
      <g class="xl">${years.filter((y) => ((W < 500 ? y % 4 === 2 : y % 2 === 0) && y !== END - 1) || y === END).map((y) => `<text x="${X(y)}" y="${H - 6}" text-anchor="middle">${y}</text>`).join("")}</g>
      <rect x="${X(NOW)}" y="${T}" width="${W - R - X(NOW)}" height="${H - T - B}" fill="rgba(124,156,255,.05)"/>
      <text x="${X(NOW) + 6}" y="${T + 12}" fill="#5f687d" font-size="11">forecast</text>
      <path d="${band}" fill="${col}" opacity=".18"/>
      <path class="line" stroke="#eef1f7" d="${line(actual)}"/>
      <path class="proj" stroke="#97a0b5" d="${line(bs)}"/>
      <path class="line fc-scen" stroke="${col}" d="${line(sc)}"/>
      <circle r="5" fill="${col}" cx="${X(last.y)}" cy="${Y(last.v)}"/>
      <text x="${X(last.y) + 9}" y="${Y(last.v) + 4}" fill="${col}" font-size="13" font-weight="700">${last.v.toFixed(1)}%</text>
      ${Math.abs(last.v - lastB.v) > 0.25 ? `<text x="${X(lastB.y) + 9}" y="${Y(lastB.v) + 4}" fill="#97a0b5" font-size="11">IMF ${lastB.v.toFixed(1)}%</text>` : ""}
    </svg>
    <div class="fc-legend"><span><i style="background:#eef1f7"></i>Actual (simple average of the 20)</span><span><i class="dash"></i>Official IMF forecast</span><span><i style="background:${col}"></i>Your scenario</span></div>`;
  }

  async function init() {
    const [d, inp] = await Promise.all([
      fetch("/data/unemployment.json").then((r) => r.json()),
      fetch("/data/scenario-inputs.json").then((r) => r.json()),
    ]);
    st.data = d; st.inp = inp;
    $("#fcYearT").textContent = END;
    $("#evidence").innerHTML = inp.evidence.map((e) => `<li>${esc(e.text)} <a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.source)}</a></li>`).join("");
    renderPresets(); syncKnobs(); render();
    const custom = () => { st.preset = "custom"; renderPresets(); };
    $("#aiR").addEventListener("input", (e) => { st.ai = +e.target.value; custom(); syncKnobs(); render(false); });
    $("#heatR").addEventListener("input", (e) => { st.heat = +e.target.value; custom(); syncKnobs(); render(false); });
    for (const id of ["#aiR", "#heatR"]) $(id).addEventListener("change", () => render(true));
    addEventListener("resize", () => render(true));
  }
  init().catch(() => { $("#fcSum").textContent = "Forecast data could not be loaded."; });
})();
