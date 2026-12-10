/* AI Adoption Monitor - front end. Plain SVG charts, no external libraries (runs offline). */
"use strict";
const $ = s => document.querySelector(s);
const NS = "http://www.w3.org/2000/svg";
const MON = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const SLOT = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)"];
const ENTITY_COLOR = {OpenAI: "var(--s1)", Google: "var(--s2)", Meta: "var(--s3)", Anthropic: "var(--s4)"};
const api = u => fetch(u).then(r => { if (!r.ok) throw new Error(u + " " + r.status); return r.json(); });

const T = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, s.length > 7 ? +s.slice(8, 10) : 15);
const fmtDate = ms => { const d = new Date(ms); return d.getUTCDate() + " " + MON[d.getUTCMonth()] + " " + d.getUTCFullYear(); };
/* Ramp weeks are stored by their Monday start; Ramp itself names a week by its Sunday end */
const wkEnd = ms => fmtDate(ms + 6 * 864e5), wkEndIso = s => new Date(T(s) + 6 * 864e5).toISOString().slice(0, 10);
const fmtMonth = ms => { const d = new Date(ms); return MON[d.getUTCMonth()] + " " + d.getUTCFullYear(); };
const pct = (v, d = 1) => v == null ? "–" : (v * 100).toFixed(d) + "%";
const pp = v => v == null ? "–" : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(1) + "pp";
const usersM = v => v == null ? "–" : v >= 1000 ? (v / 1000).toFixed(v % 1000 ? 1 : 0) + "B" : (v >= 10 ? Math.round(v) : v) + "M";
const perDay = v => v == null ? "–" : v >= 1e6 ? (+(v / 1e6).toFixed(2)) + "M" : v >= 1e3 ? Math.round(v / 1e3) + "K" : String(Math.round(v));

function el(tag, attrs, parent, text) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
  if (text != null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}
function h(tag, attrs, parent, text) {
  const e = document.createElement(tag);
  for (const k in (attrs || {})) { if (k === "class") e.className = attrs[k]; else if (attrs[k] != null) e.setAttribute(k, attrs[k]); }
  if (text != null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}
function niceTicks(lo, hi, n) {
  const span = hi - lo || 1, raw = span / n, mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => span / s <= n) || mag * 10;
  const out = []; for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}

/* ---------------------------------------------------------------- tooltip */
const TIP = $("#tip");
function tipShow(nodes, cx, cy) {
  TIP.replaceChildren(...nodes); TIP.hidden = false;
  const w = TIP.offsetWidth, hgt = TIP.offsetHeight, vw = innerWidth;
  let x = cx + 14, y = cy - hgt - 12;
  if (x + w > vw - 8) x = cx - w - 14;
  if (y < 8) y = cy + 16;
  TIP.style.left = Math.max(8, x) + "px"; TIP.style.top = y + "px";
}
function tipHide() { TIP.hidden = true; }
function tipTitle(t) { return h("div", {class: "tt"}, null, t); }
function tipRow(color, value, label, dash) {
  const r = h("div", {class: "row"});
  if (color) { const k = h("i", {class: "k" + (dash ? " dash" : "")}, r); k.style.borderTopColor = color; }
  h("b", null, r, value); h("span", null, r, label);
  return r;
}

/* ---------------------------------------------------------------- legend + table */
function legend(id, items) {
  const L = document.getElementById(id); if (!L) return;
  L.replaceChildren();
  if (items.length < 2) return;
  items.forEach(it => {
    const s = h("span", null, L);
    const i = h("i", {class: it.kind || (it.dash ? "dash" : "")}, s);
    if (it.kind === "dot") i.style.background = it.color; else i.style.borderTopColor = it.color;
    s.appendChild(document.createTextNode(it.name));
  });
}
function table(host, cols, rows) {
  const wrap = h("div", {class: "tbl-view"});
  const t = h("table", null, wrap), th = h("tr", null, h("thead", null, t)), tb = h("tbody", null, t);
  cols.forEach(c => h("th", {class: c.n ? "n" : ""}, th, c.label));
  rows.forEach(r => {
    const tr = h("tr", null, tb);
    cols.forEach(c => {
      const td = h("td", {class: c.n ? "n" : ""}, tr);
      const v = c.get ? c.get(r) : r[c.key];
      if (v instanceof Node) td.appendChild(v); else td.textContent = c.fmt ? c.fmt(v, r) : (v == null ? "–" : v);
    });
  });
  host.replaceChildren(wrap);
}

/* chart cards keep a draw function + table function so the Table button can toggle */
const VIEWS = {};
function view(id, draw, tbl) {
  VIEWS[id] = {draw, tbl, mode: VIEWS[id] ? VIEWS[id].mode : "chart"};
  render(id);
}
function render(id) {
  const v = VIEWS[id], host = document.getElementById(id);
  if (!v || !host) return;
  host.classList.remove("loading");
  if (v.mode === "table") v.tbl(host); else v.draw(host);
  const b = document.querySelector(`.tbl-toggle[data-for="${id}"]`);
  if (b) { b.textContent = v.mode === "table" ? "Chart" : "Table"; b.setAttribute("aria-pressed", v.mode === "table"); }
}
document.addEventListener("click", e => {
  const b = e.target.closest(".tbl-toggle"); if (!b) return;
  const v = VIEWS[b.dataset.for]; if (!v) return;
  v.mode = v.mode === "table" ? "chart" : "table"; render(b.dataset.for);
});
let rz; addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => Object.keys(VIEWS).forEach(id => { if (VIEWS[id].mode === "chart" && document.getElementById(id).offsetParent) render(id); }), 150); });

/* ---------------------------------------------------------------- line chart
   series: [{name, color, dash, points:[{x, y, lo, hi, hollow, note, corner}], endLabel}]  (corner: step-line vertex, no marker or hover)
   opt: {height, xType:'time'|'num', yFmt, xFmt, log, yMin, yMax, mode:'cross'|'near', marks:[{x0,x1,label}|{x,label}], band:true} */
function lineChart(host, series, opt) {
  host.replaceChildren();
  const W = Math.max(300, host.clientWidth || 900), H = opt.height || 320;
  const narrow = W < 480;
  const M = {l: 50, r: opt.right ? 56 : opt.endLabels === false ? 16 : (narrow ? 16 : W < 700 ? 140 : 178), t: 14, b: 30};
  const svg = el("svg", {viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": opt.aria || "line chart"}, host);
  const pts = series.flatMap(s => s.points.filter(p => p.y != null));
  if (!pts.length) { el("text", {x: W / 2, y: H / 2, "text-anchor": "middle"}, svg, "No data for this selection"); return; }
  let x0 = opt.x0 ?? Math.min(...pts.map(p => p.x)), x1 = opt.x1 ?? Math.max(...pts.map(p => p.x));
  if (x0 === x1) { x0 -= 1; x1 += 1; }
  const L = opt.right ? series.filter(s => s.axis !== 2).flatMap(s => s.points.filter(p => p.y != null)) : pts;
  const ys = L.flatMap(p => [p.y, opt.band ? p.lo : null, opt.band ? p.hi : null]).filter(v => v != null);
  let y0 = opt.yMin ?? (opt.log ? Math.min(...ys) / 1.4 : 0), y1 = opt.yMax ?? Math.max(...ys) * 1.08;
  const log = !!opt.log;
  const X = v => M.l + (v - x0) / (x1 - x0) * (W - M.l - M.r);
  const Y = v => { const a = log ? Math.log10(Math.max(v, y0)) : v, lo = log ? Math.log10(y0) : y0, hi = log ? Math.log10(y1) : y1; return H - M.b - (a - lo) / (hi - lo) * (H - M.t - M.b); };
  // optional right axis for series with axis: 2 (different unit, own scale)
  let Y2 = null, r0 = 0, r1 = 1;
  if (opt.right) {
    const rv = series.filter(s => s.axis === 2).flatMap(s => s.points.filter(p => p.y != null).map(p => p.y));
    r0 = opt.right.yMin ?? 0; r1 = opt.right.yMax ?? Math.max(...rv) * 1.08;
    Y2 = v => H - M.b - (v - r0) / (r1 - r0) * (H - M.t - M.b);
  }
  const YS = s => s.axis === 2 && Y2 ? Y2 : Y, FS = s => s.axis === 2 && opt.right ? opt.right.yFmt : opt.yFmt;
  // marks (bands / vertical lines) first
  (opt.marks || []).forEach(m => {
    if (m.x0 != null) {
      const a = X(Math.max(m.x0, x0)), b = X(Math.min(m.x1, x1));
      if (b > a) { el("rect", {x: a, y: M.t, width: b - a, height: H - M.t - M.b, fill: "var(--band)"}, svg); if (m.label && b - a > 40) el("text", {x: a + 4, y: M.t + 12}, svg, m.label); }
    } else if (m.x != null && m.x >= x0 && m.x <= x1) {
      el("line", {x1: X(m.x), x2: X(m.x), y1: M.t, y2: H - M.b, stroke: "var(--axis)", "stroke-dasharray": "3 3"}, svg);
      if (m.label) el("text", {x: X(m.x) + 4, y: M.t + 12}, svg, m.label);
    }
  });
  // y grid
  let ticks;
  if (log) { ticks = []; for (let e = Math.floor(Math.log10(y0)); e <= Math.ceil(Math.log10(y1)); e++) [1, 2, 5].forEach(m => { const v = m * 10 ** e; if (v >= y0 && v <= y1) ticks.push(v); }); if (ticks.length > 8) ticks = ticks.filter(v => Math.abs(v / 10 ** Math.floor(Math.log10(v) + 1e-9) - 1) < 1e-6); }
  else ticks = niceTicks(y0, y1, H < 260 ? 4 : 5);
  ticks.forEach(v => {
    el("line", {x1: M.l, x2: W - M.r, y1: Y(v), y2: Y(v), stroke: "var(--grid)"}, svg);
    el("text", {x: M.l - 8, y: Y(v) + 4, "text-anchor": "end"}, svg, opt.yFmt(v, true));
  });
  if (Y2) {
    niceTicks(r0, r1, H < 260 ? 4 : 5).forEach(v => el("text", {x: W - M.r + 8, y: Y2(v) + 4, "text-anchor": "start", fill: opt.right.color}, svg, opt.right.yFmt(v, true)));
    if (opt.leftColor) svg.querySelectorAll("text[text-anchor=end]").forEach(t => t.setAttribute("fill", opt.leftColor));
  }
  el("line", {x1: M.l, x2: W - M.r, y1: H - M.b, y2: H - M.b, stroke: "var(--axis)"}, svg);
  // x ticks
  if (opt.xType === "num") {
    (opt.xTicks || niceTicks(x0, x1, 6).map(v => ({x: v, label: opt.xFmt ? opt.xFmt(v) : v}))).forEach(t => { if (t.x >= x0 && t.x <= x1) el("text", {x: X(t.x), y: H - M.b + 18, "text-anchor": "middle"}, svg, t.label); });
  } else {
    const months = (x1 - x0) / 2.63e9, every = months > 60 ? 12 : months > 30 ? 6 : months > 14 ? 3 : months > 7 ? 2 : 1;
    const step = narrow ? every * 2 : every;
    const d0 = new Date(x0);
    for (let k = 0; k < 400; k++) {
      const m = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + k, 1); if (m > x1) break; if (m < x0) continue;
      const mo = new Date(m).getUTCMonth(); if (mo % step) continue;
      if (step >= 12 && (x1 - x0) / 3.156e10 > (narrow ? 8 : 16) && new Date(m).getUTCFullYear() % 5) continue;
      el("line", {x1: X(m), x2: X(m), y1: H - M.b, y2: H - M.b + 4, stroke: "var(--axis)"}, svg);
      el("text", {x: X(m), y: H - M.b + 18, "text-anchor": "middle"}, svg, step >= 12 || mo === 0 ? (step >= 12 ? String(new Date(m).getUTCFullYear()) : MON[mo] + " '" + String(new Date(m).getUTCFullYear()).slice(2)) : MON[mo]);
    }
  }
  // bands, lines, markers
  series.forEach(s => {
    const Y = YS(s);
    if (opt.band) {
      let seg = [];
      const flush = () => { if (seg.length > 1) { const up = seg.map(p => `${X(p.x).toFixed(1)},${Y(p.hi).toFixed(1)}`), dn = seg.slice().reverse().map(p => `${X(p.x).toFixed(1)},${Y(p.lo).toFixed(1)}`); el("polygon", {points: up.concat(dn).join(" "), fill: s.color, "fill-opacity": 0.13}, svg); } seg = []; };
      s.points.forEach(p => { if (p.y != null && p.lo != null && p.hi != null) seg.push(p); else flush(); }); flush();
    }
    let d = "", pen = false;
    s.points.forEach(p => { if (p.y == null) { pen = false; return; } d += (pen ? "L" : "M") + X(p.x).toFixed(1) + "," + Y(p.y).toFixed(1); pen = true; });
    el("path", {d, fill: "none", stroke: s.color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round", "stroke-dasharray": s.dash ? (typeof s.dash === "string" ? s.dash : "5 4") : null}, svg);
    if (s.markers !== false) s.points.forEach(p => { if (p.y == null || p.corner) return;
      el("circle", {cx: X(p.x), cy: Y(p.y), r: s.points.length > 40 ? 0 : s.points.length > 15 ? 2.5 : 3.5, fill: p.hollow ? "var(--surface)" : s.color, stroke: p.hollow ? s.color : "var(--surface)", "stroke-width": p.hollow ? 2 : 1.5}, svg); });
  });
  // end labels with simple collision relaxation
  if (!narrow && opt.endLabels !== false) {
    const labs = series.filter(s => s.endLabel !== false).map(s => { const last = [...s.points].reverse().find(p => p.y != null); return last ? {s, y: YS(s)(last.y), x: X(last.x), px: last.x, v: last.y} : null; }).filter(Boolean).sort((a, b) => a.y - b.y);
    for (let i = 1; i < labs.length; i++) if (labs[i].y - labs[i - 1].y < 15) labs[i].y = labs[i - 1].y + 15;
    labs.forEach(l => {
      el("line", {x1: W - M.r + 8, x2: W - M.r + 20, y1: l.y, y2: l.y, stroke: l.s.color, "stroke-width": 2, "stroke-dasharray": l.s.dash ? "3 2" : null}, svg);
      const t = el("text", {x: W - M.r + 25, y: l.y + 4, class: "lab"}, svg);
      el("tspan", {class: "lab-strong"}, t, FS(l.s)(l.v) + " ");
      // a series that stopped well before the others says when its last value is from
      const stale = opt.xType !== "num" && x1 - l.px > 90 * 864e5 ? ` (${MON[new Date(l.px).getUTCMonth()]} '${String(new Date(l.px).getUTCFullYear()).slice(2)})` : "";
      const nm = (l.s.short || l.s.name) + stale, room = Math.floor((M.r - 25 - 36) / 5.8);
      el("tspan", null, t, nm.length > room ? nm.slice(0, room - 1) + "…" : nm);
    });
  }
  // hover layer
  const hl = el("g", {visibility: "hidden"}, svg);
  const vline = el("line", {y1: M.t, y2: H - M.b, stroke: "var(--axis)"}, hl);
  const dots = [];
  const all = series.flatMap(s => s.points.filter(p => p.y != null && !p.corner).map(p => ({s, p, px: X(p.x), py: YS(s)(p.y)})));
  const xs = [...new Set(all.map(a => a.p.x))].sort((a, b) => a - b);
  const hit = el("rect", {x: M.l, y: 0, width: W - M.l - M.r + 4, height: H, fill: "transparent"}, svg);
  function move(ev) {
    const r = svg.getBoundingClientRect(); if (!r.width) return;
    const sx = (ev.clientX - r.left) / r.width * W, sy = (ev.clientY - r.top) / r.height * H;
    dots.forEach(d => d.remove()); dots.length = 0;
    let rows = [], title, ax;
    if (opt.mode === "near") {
      let best = null, bd = 1e9; all.forEach(a => { const dd = Math.hypot(a.px - sx, (a.py - sy) * 0.6); if (dd < bd) { bd = dd; best = a; } });
      if (!best || bd > 60) { hl.setAttribute("visibility", "hidden"); tipHide(); return; }
      ax = best.px; title = opt.xFmt ? opt.xFmt(best.p.x) : fmtDate(best.p.x);
      rows = [best]; } else {
      let bx = xs[0]; xs.forEach(x => { if (Math.abs(X(x) - sx) < Math.abs(X(bx) - sx)) bx = x; });
      ax = X(bx); title = opt.xFmt ? opt.xFmt(bx) : (opt.title ? opt.title(bx) : fmtDate(bx));
      rows = all.filter(a => a.p.x === bx).sort((a, b) => a.py - b.py);
    }
    vline.setAttribute("x1", ax); vline.setAttribute("x2", ax); hl.setAttribute("visibility", "visible");
    rows.forEach(a => dots.push(el("circle", {cx: a.px, cy: a.py, r: 5, fill: a.s.color, stroke: "var(--surface)", "stroke-width": 2}, hl)));
    const nodes = [tipTitle(title)];
    rows.forEach(a => { nodes.push(tipRow(a.s.color, FS(a.s)(a.p.y), a.s.name + (a.p.lo != null && opt.band ? `  (95%: ${opt.yFmt(a.p.lo)}–${opt.yFmt(a.p.hi)})` : ""), a.s.dash)); if (a.p.note) nodes.push(h("div", {class: "extra"}, null, a.p.note)); });
    tipShow(nodes, ev.clientX, ev.clientY);
  }
  hit.addEventListener("pointermove", move);
  hit.addEventListener("pointerleave", () => { hl.setAttribute("visibility", "hidden"); dots.forEach(d => d.remove()); tipHide(); });
}

/* ---------------------------------------------------------------- horizontal bars
   rows: [{key, label, value, lo, hi, tick, color, note}]  opt: {fmt, onClick, tickLabel, max} */
function hbar(host, rows, opt) {
  host.replaceChildren();
  const W = Math.max(300, host.clientWidth || 900), narrow = W < 600, rowH = 24;
  const labW = Math.min(narrow ? 140 : 330, W * 0.42);
  const M = {l: labW + 12, r: 70, t: 22, b: 8}, H = M.t + M.b + rows.length * rowH;
  const svg = el("svg", {viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": opt.aria || "bar chart"}, host);
  const vals = rows.flatMap(r => [r.value, r.hi, r.tick]).filter(v => v != null);
  const max = opt.max ?? Math.max(...vals, 0.01) * 1.05;
  const X = v => M.l + v / max * (W - M.l - M.r);
  niceTicks(0, max, narrow ? 3 : 5).forEach(v => { el("line", {x1: X(v), x2: X(v), y1: M.t - 4, y2: H - M.b, stroke: "var(--grid)"}, svg); el("text", {x: X(v), y: 12, "text-anchor": "middle"}, svg, opt.fmt(v, true)); });
  rows.forEach((r, i) => {
    const y = M.t + i * rowH, cy = y + rowH / 2;
    const name = r.label.length > (narrow ? 20 : 48) ? r.label.slice(0, narrow ? 19 : 47) + "…" : r.label;
    el("text", {x: M.l - 8, y: cy + 4, "text-anchor": "end", class: r.bold ? "lab-strong" : "rowlab"}, svg, name);
    const g = el("g", null, svg);
    if (r.value != null) {
      const w = Math.max(X(r.value) - M.l, 1);
      el("path", {class: "bar", d: `M${M.l},${y + 4} h${Math.max(w - 3, 0)} a3,3 0 0 1 3,3 v${rowH - 14} a3,3 0 0 1 -3,3 h${-Math.max(w - 3, 0)} z`, fill: r.color || "var(--s1)"}, g);
      if (r.lo != null && r.hi != null) { el("line", {x1: X(r.lo), x2: X(r.hi), y1: cy, y2: cy, stroke: "var(--ink-2)", "stroke-width": 1.2}, g); [r.lo, r.hi].forEach(v => el("line", {x1: X(v), x2: X(v), y1: cy - 4, y2: cy + 4, stroke: "var(--ink-2)", "stroke-width": 1.2}, g)); }
      if (r.tick != null) el("line", {x1: X(r.tick), x2: X(r.tick), y1: y + 2, y2: y + rowH - 2, stroke: "var(--ink)", "stroke-width": 2}, g);
      el("text", {x: Math.max(X(r.hi ?? r.value), X(r.tick ?? 0)) + 6, y: cy + 4, class: "val"}, g, opt.fmt(r.value));
    } else el("text", {x: M.l + 4, y: cy + 4, class: "val"}, g, "suppressed");
    const hit = el("rect", {x: 0, y, width: W, height: rowH, fill: "transparent", class: opt.onClick ? "hitbar" : ""}, svg);
    hit.addEventListener("pointermove", ev => {
      g.querySelector(".bar")?.classList.add("hover");
      const nodes = [tipTitle(r.label), tipRow(r.color || "var(--s1)", opt.fmt(r.value), opt.valueLabel || "")];
      if (r.lo != null) nodes.push(h("div", {class: "extra"}, null, `95% interval ${opt.fmt(r.lo)} – ${opt.fmt(r.hi)}`));
      if (r.tick != null) nodes.push(h("div", {class: "extra"}, null, `${opt.tickLabel || "Tick"}: ${opt.fmt(r.tick)}`));
      if (r.note) nodes.push(h("div", {class: "extra"}, null, r.note));
      tipShow(nodes, ev.clientX, ev.clientY);
    });
    hit.addEventListener("pointerleave", () => { g.querySelector(".bar")?.classList.remove("hover"); tipHide(); });
    if (opt.onClick) hit.addEventListener("click", () => opt.onClick(r));
  });
}

/* ---------------------------------------------------------------- scatter */
function scatter(host, ptsIn, opt) {
  host.replaceChildren();
  const pts = ptsIn.filter(p => p.x != null && p.y != null);
  const W = Math.max(300, host.clientWidth || 900), H = Math.min(520, Math.max(340, W * 0.55)), narrow = W < 600;
  const M = {l: 54, r: 20, t: 14, b: 44};
  const svg = el("svg", {viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": opt.aria}, host);
  const xmax = Math.max(...pts.map(p => p.x)) * 1.1, ymax = Math.min(1, Math.max(...pts.map(p => p.y)) * 1.08);
  const ymin = Math.max(0, Math.min(...pts.map(p => p.y)) - 0.08);
  const X = v => M.l + v / xmax * (W - M.l - M.r), Y = v => H - M.b - (v - ymin) / (ymax - ymin) * (H - M.t - M.b);
  niceTicks(ymin, ymax, 5).forEach(v => { el("line", {x1: M.l, x2: W - M.r, y1: Y(v), y2: Y(v), stroke: "var(--grid)"}, svg); el("text", {x: M.l - 8, y: Y(v) + 4, "text-anchor": "end"}, svg, pct(v, 0)); });
  niceTicks(0, xmax, 6).forEach(v => { el("line", {x1: X(v), x2: X(v), y1: M.t, y2: H - M.b, stroke: "var(--grid)"}, svg); el("text", {x: X(v), y: H - M.b + 16, "text-anchor": "middle"}, svg, pct(v, 0)); });
  el("text", {x: (M.l + W - M.r) / 2, y: H - 6, "text-anchor": "middle", class: "lab"}, svg, opt.xLabel);
  el("text", {x: 14, y: (M.t + H - M.b) / 2, "text-anchor": "middle", class: "lab", transform: `rotate(-90 14 ${(M.t + H - M.b) / 2})`}, svg, opt.yLabel);
  const placed = [];
  pts.forEach(p => {
    el("circle", {cx: X(p.x), cy: Y(p.y), r: 6, fill: "var(--s1)", stroke: "var(--surface)", "stroke-width": 2}, svg);
    if (narrow) return;
    const lx = X(p.x) + 9, ly = Y(p.y) + 4, w = p.short.length * 6.3;
    if (placed.some(q => Math.abs(q.y - ly) < 13 && lx < q.x + q.w && lx + w > q.x)) return;
    placed.push({x: lx, y: ly, w}); el("text", {x: lx, y: ly, class: "lab"}, svg, p.short);
  });
  pts.forEach(p => {
    const hit = el("circle", {cx: X(p.x), cy: Y(p.y), r: 14, fill: "transparent"}, svg);
    hit.addEventListener("pointermove", ev => tipShow([tipTitle(p.label), tipRow("var(--s1)", pct(p.x), opt.xLabel), tipRow(null, pct(p.y), opt.yLabel)].concat(p.extra || []), ev.clientX, ev.clientY));
    hit.addEventListener("pointerleave", tipHide);
  });
}

function spark(values, color) {
  const v = values.filter(x => x != null); if (v.length < 2) return null;
  const W = 240, H = 34, lo = Math.min(...v), hi = Math.max(...v);
  const svg = el("svg", {viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none", "aria-hidden": "true"});
  const d = v.map((y, i) => (i ? "L" : "M") + (i / (v.length - 1) * (W - 6) + 3).toFixed(1) + "," + (H - 4 - (y - lo) / ((hi - lo) || 1) * (H - 8)).toFixed(1)).join("");
  el("path", {d, fill: "none", stroke: color, "stroke-width": 2, "vector-effect": "non-scaling-stroke", "stroke-linejoin": "round"}, svg);
  return svg;
}

/* ================================================================ state + tabs */
let META = null;
const loaded = {};
function showTab(name) {
  if (!document.getElementById("tab-" + name)) name = "overview";
  document.querySelectorAll(".tab").forEach(s => s.hidden = s.id !== "tab-" + name);
  document.querySelectorAll(".tabs a").forEach(a => a.setAttribute("aria-selected", a.dataset.tab === name));
  const cur = document.querySelector(`.tabs a[data-tab="${name}"]`); if (cur) cur.scrollIntoView({block: "nearest", inline: "nearest"});
  if (!loaded[name]) { loaded[name] = true; LOADERS[name](); }
  else Object.keys(VIEWS).forEach(id => { const n = document.getElementById(id); if (n && n.closest(".tab").id === "tab-" + name && VIEWS[id].mode === "chart") render(id); });
}
addEventListener("hashchange", () => showTab(location.hash.slice(1)));
$("#themeBtn").addEventListener("click", () => {
  const cur = document.documentElement.getAttribute("data-theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  const next = cur === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  try { localStorage.setItem("aam-theme", next); } catch (e) {}
  const f = document.getElementById("circ-frame");  // same-origin frame: pass the theme on
  try { if (f && f.contentWindow.ACF_setTheme) f.contentWindow.ACF_setTheme(next); } catch (e) {}
  const cf = document.getElementById("cov-frame");
  try { if (cf && cf.contentWindow.COV_setTheme) cf.contentWindow.COV_setTheme(next); } catch (e) {}
  const pf = document.getElementById("pop-frame");
  try { if (pf && pf.contentWindow.POP_setTheme) pf.contentWindow.POP_setTheme(next); } catch (e) {}
});

/* ================================================================ circular financing */
// The AI Circular Financing app is mounted at /circular; framed (not merged into this page) so its
// styles and scripts stay its own. Created on first view so it lays out at full width.
function loadCircular() {
  const f = h("iframe", {id: "circ-frame", src: "/circular/?embed=1", title: "AI circular financing",
                          style: "width:100%;border:0;display:block;border-radius:12px;background:var(--surface)"});
  $("#circ-host").appendChild(f);
  const fit = () => {  // fill the window below the sticky header; the frame scrolls inside
    if (!f.offsetParent) return;
    f.style.height = Math.max(480, innerHeight - document.querySelector("header.top").getBoundingClientRect().bottom - 48) + "px";
  };
  fit(); addEventListener("resize", fit);
}

/* ================================================================ world population & AI users */
// global-population/ builds one self-contained page (data embedded); served at /population/ and framed
// like the circular-financing app, so its own charts and filters stay as they are.
function loadPopulation() {
  const f = h("iframe", {id: "pop-frame", src: "/population/?embed=1", title: "World population and AI users",
                          style: "width:100%;border:0;display:block;border-radius:12px;background:var(--surface)"});
  $("#pop-host").appendChild(f);
  const fit = () => {
    if (!f.offsetParent) return;
    f.style.height = Math.max(480, innerHeight - document.querySelector("header.top").getBoundingClientRect().bottom - 48) + "px";
  };
  fit(); addEventListener("resize", fit);
}

/* ================================================================ AI capex coverage (framed /coverage/ page) */
function loadCoverage() {
  const f = h("iframe", {id: "cov-frame", src: "/coverage/?embed=1", title: "AI capex coverage",
                          style: "width:100%;border:0;display:block;border-radius:12px;background:var(--page)"});
  $("#cov-host").appendChild(f);
  const fit = () => {
    if (!f.offsetParent) return;
    f.style.height = Math.max(480, innerHeight - document.querySelector("header.top").getBoundingClientRect().bottom - 48) + "px";
  };
  fit(); addEventListener("resize", fit);
}

/* ================================================================ overview */
async function loadOverview() {
  loadChanges(); loadFreshness();
  $("#chg-days").addEventListener("change", loadChanges);
  const d = await api("/api/overview");
  const host = $("#tiles"); host.replaceChildren();
  const link = {btos7: "#firms", btos24: "#firms", ChatGPT: "#assistants", "Gemini app": "#assistants", codex: "#assistants", openrouter: "#tokens", ramp: "#ramp", capex: "#capex", hy_BAMLH0A1HYBB: "#credit", hy_BAMLH0A3HYC: "#credit", hy_DFII10: "#credit", hy_THREEFYTP10: "#credit", arr_Anthropic: "#arr", arr_OpenAI: "#arr", pop_ms: "#population", pop_best: "#population", rampadopt: "#rampadopt", dbx_open: "#databricks"};
  d.tiles.forEach(t => {
    const a = h("a", {class: "tile", href: link[t.id] || "#workers"}, host);
    h("div", {class: "t"}, a, t.title);
    h("div", {class: "v"}, a, t.unit === "users_m" ? usersM(t.value) : t.unit === "tokens" ? tok(t.value) : t.unit === "usd_hr" ? usd(t.value) + "/hr" : t.unit === "usd" ? bn(t.value) : t.unit === "oas" ? t.value.toFixed(2) + "%" : pct(t.value));
    if (t.prev != null && t.unit === "oas") {
      const b = Math.round((t.value - t.prev) * 100), dd = h("div", {class: "d"}, a);
      /* wider spread = more credit stress, so a rise is shown in the "down" colour */
      h("span", {class: b > 0 ? "down" : b < 0 ? "up" : ""}, dd, b ? (b > 0 ? "▲ +" : "▼ −") + Math.abs(b) + "bp" : "● unchanged");
      dd.appendChild(document.createTextNode(" " + t.delta_label));
    } else if (t.prev != null && t.unit === "usd") {
      const dd = h("div", {class: "d"}, a); h("span", {class: "up"}, dd, `▲ ${(t.value / t.prev).toFixed(1)}×`); dd.appendChild(document.createTextNode(" " + t.delta_label));
    } else if (t.prev != null && (t.unit === "tokens" || t.unit === "usd_hr")) {
      const g = t.value / t.prev - 1, dd = h("div", {class: "d"}, a);
      h("span", {class: g >= 0 ? "up" : "down"}, dd, (g >= 0 ? "▲ " : "▼ ") + (Math.abs(g) * 100).toFixed(1) + "%");
      dd.appendChild(document.createTextNode(" " + t.delta_label));
    } else if (t.prev != null) {
      const dlt = (t.value - t.prev) * 100, dd = h("div", {class: "d"}, a), flat = Math.abs(dlt) < 0.05;
      h("span", {class: flat ? "" : dlt > 0 ? "up" : "down"}, dd, flat ? "● unchanged" : (dlt > 0 ? "▲ " : "▼ ") + pp(dlt));
      dd.appendChild(document.createTextNode(" " + t.delta_label));
    }
    h("div", {class: "s"}, a, t.date + " · " + t.source);
    const sp = spark(t.spark, "var(--s1)"); if (sp) a.appendChild(sp);
  });
  try { ovTokenB200(await api("/api/silicon")); } catch (e) { $("#c-ov-token").textContent = "GPU price data unavailable."; }
}

/* ---------------------------------------------------------------- what changed + data freshness */
const fmtVal = (f, v) => v == null ? "–" : f === "share" ? pct(v) : f === "pct100" ? v.toFixed(2) + "%" : f === "tokens" ? tok(v)
  : f === "usd" ? bn(v) : f === "usd_small" ? "$" + v.toFixed(2) : f === "per_m" ? perM(v) + " / M" : f === "usd_hr" ? usd(v) + "/hr"
  : f === "users_m" ? usersM(v) : f === "count" ? perDay(v) : f === "x" ? v.toFixed(2) + "×" : String(v);
const fmtChg = (k, c) => c == null ? "" : k === "rel" ? (c >= 0 ? "+" : "−") + Math.abs(c * 100).toFixed(Math.abs(c) < 0.1 ? 1 : 0) + "%"
  : k === "bp" ? (c >= 0 ? "+" : "−") + Math.abs(Math.round(c)) + "bp" : k === "x" ? (c >= 0 ? "+" : "−") + Math.abs(c).toFixed(2) + "×" : pp(c);
const dShort = s => { const d = new Date(T(s)); return d.getUTCDate() + " " + MON[d.getUTCMonth()]; };
async function loadChanges() {
  const days = +$("#chg-days").value, ul = $("#chg-list");
  let d; try { d = await api("/api/changes?days=" + days); } catch (e) { ul.textContent = "Could not load: " + e.message; return; }
  ul.replaceChildren(); ul.classList.remove("all");
  $("#chg-sub").firstChild.textContent = `${d.items.length} of ${d.n_series} tracked series got new data since ${fmtDate(T(d.since))}, most unusual first. “Unusual” compares the change with the same series’ own changes over the same span in the last three years (σ = standard deviations).`;
  if (!d.items.length) { h("li", null, ul, "Nothing new in this window."); return; }
  let minor = 0;
  d.items.forEach(it => {
    const big = (it.z == null || Math.abs(it.z) >= 1 || it.extreme) && ul.children.length < 6, li = h("li", {class: big ? "" : "minor"}, ul);
    if (!big) minor++;
    const nm = h("div", null, li); h("a", {href: "#" + it.tab}, nm, it.name);
    if (it.extreme) h("span", {class: "flag hot"}, nm, it.extreme);
    if (it.z != null && Math.abs(it.z) >= 2) h("span", {class: "flag hot"}, nm, `${Math.abs(it.z).toFixed(1)}σ move`);
    const v = h("div", {class: "val"}, li, fmtVal(it.fmt, it.value) + " ");
    if (it.change != null) {
      const good = it.up_good == null ? null : (it.change > 0) === it.up_good;
      h("span", {class: it.change === 0 || good == null ? "" : good ? "up" : "down"}, v, fmtChg(it.delta, it.change));
    }
    h("div", {class: "meta"}, li, `${it.source} · ${fmtDate(T(it.date))}` + (it.base_date ? ` vs ${fmtDate(T(it.base_date))} (${fmtVal(it.fmt, it.base)})` : "")
      + (it.z != null ? ` · ${it.z >= 0 ? "+" : "−"}${Math.abs(it.z).toFixed(1)}σ` : "") + ` · arrived ${dShort(it.seen.slice(0, 10))}`);
  });
  if (minor) {
    const b = h("button", {class: "btn small ghost chg-more", type: "button"}, h("li", {style: "display:block;border:0"}, ul), `Show ${minor} smaller change${minor > 1 ? "s" : ""}`);
    b.addEventListener("click", () => { ul.classList.toggle("all"); b.textContent = ul.classList.contains("all") ? "Show fewer" : `Show ${minor} smaller change${minor > 1 ? "s" : ""}`; });
  }
}
async function loadFreshness() {
  const ul = $("#fresh-list");
  let d; try { d = await api("/api/freshness"); } catch (e) { ul.textContent = "Could not load: " + e.message; return; }
  ul.replaceChildren();
  const order = {stale: 0, missing: 0, due: 1, ok: 2};
  [...d.rows].sort((a, b) => order[a.status] - order[b.status]).forEach(r => {
    const li = h("li", {class: "st-" + r.status, title: `${r.cadence}; counted as stale after ${r.max_age} days`}, ul);
    h("span", {class: "dot", "aria-hidden": "true"}, li);
    const nm = h("div", null, li); h("a", {href: "#" + r.tab}, nm, r.source); nm.appendChild(document.createTextNode(` · ${r.cadence}`));
    h("div", {class: "when"}, li, r.latest ? `${r.status === "ok" ? "" : r.status + " · "}to ${fmtDate(T(r.latest))} · ${r.age}d` : "no data");
  });
  $("#fresh-pending").textContent = d.pending ? `${d.pending} news item${d.pending > 1 ? "s" : ""} waiting for review on the AI assistants and Lab ARR tabs.` : "";
}

/* ================================================================ firms */
const FIRM = {sel: [{key: "National:US", slot: 0}, {key: "Sector:54", slot: 1}, {key: "Sector:44", slot: 2}]};
const QLABEL = {7: "used AI in the last 2 weeks", 24: "expect to use AI in the next 6 months"};
function entityLabel(key) {
  const [lv, code] = key.split(":");
  const e = (META.entities[lv] || []).find(x => x.code === code);
  const short = {National: "", Sector: "", Subsector: "", "Employment size": "", "Sector x Employment size": ""}[lv];
  return e ? e.label : short + code;
}
function fillLevelSelect(sel, withNational) {
  sel.replaceChildren();
  META.levels.filter(l => withNational || l !== "National").forEach(l => h("option", {value: l}, sel, l));
}
function chips() {
  const host = $("#chips"); host.replaceChildren();
  FIRM.sel.forEach(s => {
    const c = h("span", {class: "chip"}, host);
    const k = h("i", {class: "key"}, c); k.style.borderTopColor = SLOT[s.slot];
    c.appendChild(document.createTextNode(entityLabel(s.key)));
    const b = h("button", {type: "button", "aria-label": "Remove " + entityLabel(s.key), title: "Remove"}, c, "×");
    b.addEventListener("click", () => { FIRM.sel = FIRM.sel.filter(x => x !== s); drawFirmSeries(); drawFirmRank(); });
  });
}
function addEntity(key) {
  if (FIRM.sel.some(s => s.key === key)) return;
  if (FIRM.sel.length >= 3) FIRM.sel.shift();
  const used = FIRM.sel.map(s => s.slot), slot = [0, 1, 2].find(i => !used.includes(i));
  FIRM.sel.push({key, slot});
  drawFirmSeries(); drawFirmRank();
}
async function drawFirmSeries() {
  chips();
  const q = $("#f-q").value, smooth = $("#f-smooth").value === "ma", band = $("#f-se").checked && !smooth;
  $("#fs-title").textContent = "Share of firms that " + QLABEL[q];
  $("#fs-sub").textContent = (smooth ? "4-period moving average within each wording. " : "Each fortnight. ") + "Dashed = old wording (goods or services), solid = new wording (any business function).";
  const host = $("#c-firm-series"); host.classList.add("loading");
  const d = await api(`/api/btos/series?q=${q}&keys=${encodeURIComponent(FIRM.sel.map(s => s.key).join(","))}`);
  const series = [], lg = [];
  d.series.forEach(it => {
    const slot = FIRM.sel.find(s => s.key === it.key).slot, color = SLOT[slot];
    const mk = arr => arr.map(p => { const y = smooth ? p.ma : p.y; return {x: T(p.date), y, lo: !smooth && p.se != null && y != null ? Math.max(0, y - 1.96 * p.se) : null, hi: !smooth && p.se != null && y != null ? y + 1.96 * p.se : null}; });
    series.push({name: it.label + " (old wording)", short: it.label, color, dash: true, points: mk(it.v1), endLabel: false});
    series.push({name: it.label, short: it.label.length > 18 ? it.label.slice(0, 17) + "…" : it.label, color, points: mk(it.v2)});
    lg.push({name: it.label, color});
  });
  // the chips above the chart are the legend (colour key + name)
  const marks = [{x0: T(d.v1_end_date), x1: T(d.v2_start_date), label: "no data"}, {x: T(d.v2_start_date), label: "question reworded"}];
  view("c-firm-series",
    hst => lineChart(hst, series, {height: 340, yFmt: v => pct(v, v < 0.1 ? 1 : 0), band, marks, aria: "Share of firms using AI over time", title: x => "Fortnight ending " + fmtDate(x)}),
    hst => { const rows = []; d.series.forEach(it => ["v1", "v2"].forEach(v => it[v].forEach(p => rows.push({e: it.label, v: v === "v1" ? "old" : "new", ...p})))); rows.sort((a, b) => b.smpdt - a.smpdt);
      table(hst, [{label: "Series", key: "e"}, {label: "Wording", key: "v"}, {label: "Period", key: "smpdt"}, {label: "Ref. end", key: "date"}, {label: "Share", key: "y", n: 1, fmt: v => pct(v)}, {label: "SE", key: "se", n: 1, fmt: v => pct(v, 2)}, {label: "MA4", key: "ma", n: 1, fmt: v => pct(v)}], rows); });
}
async function drawFirmRank() {
  const lv = $("#r-level").value, q = $("#f-q").value, sec = $("#r-sector").value;
  $("#r-sector-wrap").hidden = !(lv === "Subsector" || lv === "Sector x Employment size");
  const host = $("#c-firm-rank"); host.classList.add("loading");
  const d = await api(`/api/btos/rank?level=${encodeURIComponent(lv)}&q=${q}&sector=${$("#r-sector-wrap").hidden ? "" : sec}`);
  $("#fr-title").textContent = `${lv}: share of firms that ${QLABEL[q]}`;
  $("#fr-sub").textContent = `Fortnight ending ${fmtDate(T(d.last_date))}${d.last_published ? ` · published ${fmtDate(T(d.last_published))}` : ""} (period ${d.last}). ${d.rows.length} rows.`;
  const sort = $("#r-sort").value;
  const rows = d.rows.map(r => {
    const key = lv + ":" + r.code, s = FIRM.sel.find(x => x.key === key);
    return {key, label: (lv === "Subsector" || lv === "Sector" ? r.code + " " : "") + r.label, value: r.y, lo: r.y != null && r.se != null ? Math.max(0, r.y - 1.96 * r.se) : null, hi: r.y != null && r.se != null ? r.y + 1.96 * r.se : null, tick: r.prev, color: s ? SLOT[s.slot] : "var(--neutral-bar)", bold: !!s,
      chg: r.y != null && r.prev != null ? r.y - r.prev : null, note: `Prior fortnight ${pct(r.prev)} · last 4 avg ${pct(r.ma4)} · old wording (last) ${pct(r.v1)}`, raw: r};
  });
  rows.sort((a, b) => sort === "label" ? a.label.localeCompare(b.label) : sort === "chg" ? (b.chg ?? -9) - (a.chg ?? -9) : (b.value ?? -1) - (a.value ?? -1));
  view("c-firm-rank",
    hst => hbar(hst, rows, {fmt: v => pct(v, v != null && v < 0.1 ? 1 : 0), tickLabel: "Prior fortnight", valueLabel: "latest fortnight", onClick: r => addEntity(r.key), aria: "Ranking"}),
    hst => table(hst, [{label: "Code", get: r => r.raw.code}, {label: "Name", get: r => r.raw.label}, {label: "Latest", n: 1, get: r => pct(r.value)}, {label: "SE", n: 1, get: r => pct(r.raw.se, 2)}, {label: "Prior", n: 1, get: r => pct(r.raw.prev)}, {label: "Δ", n: 1, get: r => pp(r.chg == null ? null : r.chg * 100)}, {label: "Last 4 avg", n: 1, get: r => pct(r.raw.ma4)}, {label: "Old wording (last)", n: 1, get: r => pct(r.raw.v1)}], rows));
}
function loadFirms() {
  fillLevelSelect($("#pick-level"), true); fillLevelSelect($("#r-level"), false);
  $("#pick-level").value = "Sector"; $("#r-level").value = "Sector";
  const rs = $("#r-sector"); Object.entries(META.sectors).forEach(([c, n]) => h("option", {value: c}, rs, c + " " + n)); rs.value = "54";
  const fillList = () => { const dl = $("#pick-list"); dl.replaceChildren(); (META.entities[$("#pick-level").value] || []).forEach(e => h("option", {value: e.code + " — " + e.label}, dl)); $("#pick-entity").value = ""; };
  fillList();
  $("#pick-level").addEventListener("change", fillList);
  const add = () => { const v = $("#pick-entity").value.trim(); if (!v) return; const lv = $("#pick-level").value;
    const code = v.split(" — ")[0].trim(); const e = (META.entities[lv] || []).find(x => x.code === code || x.label.toLowerCase() === v.toLowerCase());
    if (e) { addEntity(lv + ":" + e.code); $("#pick-entity").value = ""; } };
  $("#pick-add").addEventListener("click", add);
  $("#pick-entity").addEventListener("keydown", e => { if (e.key === "Enter") add(); });
  ["#f-q", "#f-smooth", "#f-se"].forEach(s => $(s).addEventListener("change", () => { drawFirmSeries(); if (s === "#f-q") drawFirmRank(); }));
  ["#r-level", "#r-sector", "#r-sort"].forEach(s => $(s).addEventListener("change", drawFirmRank));
  drawFirmSeries(); drawFirmRank();
}

/* ================================================================ workers */
let WK = null;
const wave = r => T(r.wave);
function drawWorkers() {
  const freq = $("#w-freq").value, nat = WK.rows.filter(r => r.dimension === "National");
  const cats = [["All adults - Any", "All adults, any use", "var(--s1)", "Any use"], ["Employed - For Work", "Workers, for their job", "var(--s2)", "At work"], ["All adults - Non-Work", "All adults, outside work", "var(--s3)", "Outside work"]];
  const S = cats.map(([c, n, col, sh]) => ({name: n, short: sh, color: col, points: nat.filter(r => r.category === c && r.measure === freq).sort((a, b) => wave(a) - wave(b)).map(r => ({x: wave(r), y: r.mean, lo: r.mean - 1.96 * r.se, hi: r.mean + 1.96 * r.se}))}));
  legend("lg-w-nat", S.map(s => ({name: s.name, color: s.color})));
  view("c-w-nat", hst => lineChart(hst, S, {height: 290, yFmt: v => pct(v, 0), band: true, title: x => fmtMonth(x) + " survey", yMin: 0}),
    hst => table(hst, [{label: "Survey", key: "w"}].concat(S.map(s => ({label: s.name, n: 1, key: s.name, fmt: v => pct(v)}))), S[0].points.map((p, i) => Object.assign({w: fmtMonth(p.x)}, ...S.map(s => ({[s.name]: s.points[i]?.y}))))));
  const hrs = [["Share of work hours using genAI", "Work hours spent using genAI", "var(--s1)", "Using genAI"], ["Time saved by genAI (% of work hours)", "Time saved (share of work hours)", "var(--s2)", "Time saved"]];
  const S2 = hrs.map(([m, n, col, sh]) => ({name: n, short: sh, color: col, points: nat.filter(r => r.measure === m).sort((a, b) => wave(a) - wave(b)).map(r => ({x: wave(r), y: r.mean, lo: r.mean - 1.96 * r.se, hi: r.mean + 1.96 * r.se}))}));
  legend("lg-w-hours", S2.map(s => ({name: s.name, color: s.color})));
  view("c-w-hours", hst => lineChart(hst, S2, {height: 290, yFmt: v => pct(v, 1), band: true, yMin: 0, title: x => fmtMonth(x) + " survey"}),
    hst => table(hst, [{label: "Survey", key: "w"}].concat(S2.map(s => ({label: s.name, n: 1, key: s.name, fmt: v => pct(v)}))), S2[0].points.map((p, i) => Object.assign({w: fmtMonth(p.x)}, ...S2.map(s => ({[s.name]: s.points[i]?.y}))))));
  drawWorkerRank(); drawPC();
}
const WR_NAT = {"Share of workers using genAI at work": ["Employed - For Work", "Share Using GenAI"]};
function drawWorkerTS() {
  const dim = $("#wr-dim").value, meas = $("#wr-meas").value, show = $("#wr-show").value;
  const rows = WK.rows.filter(r => r.dimension === dim && r.measure === meas);
  const by = {}; rows.forEach(r => (by[r.category] = by[r.category] || []).push(r));
  Object.values(by).forEach(a => a.sort((x, y) => wave(x) - wave(y)));
  const lastOf = a => a[a.length - 1], yrChg = a => { const l = lastOf(a), y = a.find(r => Math.abs(wave(r) - (wave(l) - 365 * 864e5)) < 20 * 864e5); return y ? l.mean - y.mean : null; };
  let keys = Object.keys(by).sort((a, b) => lastOf(by[b]).mean - lastOf(by[a]).mean);
  if (show === "top") keys = keys.slice(0, 6);
  else if (show === "bottom") keys = keys.slice(-6);
  else if (show === "movers") keys = keys.filter(k => yrChg(by[k]) != null).sort((a, b) => Math.abs(yrChg(by[b])) - Math.abs(yrChg(by[a]))).slice(0, 6);
  const nm = k => { const r = by[k][0]; return (r.naics ? r.naics + " " : "") + k.replace(/ Occupations?$/i, ""); };
  const pal = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)", "var(--s6)"];
  const S = keys.map((k, i) => ({name: nm(k), short: nm(k), color: show === "all" ? "var(--neutral-bar)" : pal[i % pal.length], markers: show !== "all",
    points: by[k].map(r => ({x: wave(r), y: r.mean, lo: Math.max(0, r.mean - 1.96 * r.se), hi: r.mean + 1.96 * r.se}))}));
  const nk = WR_NAT[meas] || [null, meas];
  const nat = WK.rows.filter(r => r.dimension === "National" && r.measure === nk[1] && (!nk[0] || r.category === nk[0])).sort((a, b) => wave(a) - wave(b));
  if (nat.length) S.push({name: "All workers (national)", short: "All workers", color: "var(--ink)", dash: true, points: nat.map(r => ({x: wave(r), y: r.mean}))});
  $("#wr-title").textContent = `${meas} — by ${dim.toLowerCase()}, over time`;
  $("#wr-sub").textContent = `${S.length - (nat.length ? 1 : 0)} of ${Object.keys(by).length} groups · quarterly surveys ${fmtMonth(wave(nat[0] || rows[0]))} – ${fmtMonth(Math.max(...rows.map(wave)))}`;
  $("#wr-note").textContent = show === "all" ? "Grey = every group; dashed = all workers. Hover to see each group." : "Dashed = all workers. Hover for each survey's values; shaded band = 95% interval when 3 or fewer lines are shown.";
  const fmt = v => pct(v, meas.startsWith("Share of workers") ? 0 : 1);
  view("c-w-rank", hst => lineChart(hst, S, {height: 380, yFmt: fmt, yMin: 0, band: S.length <= 3, mode: show === "all" ? "near" : "cross", title: x => fmtMonth(x) + " survey"}),
    hst => { const ws = [...new Set(S.flatMap(x => x.points.map(p => p.x)))].sort((a, b) => b - a), L = S.map(x => Object.fromEntries(x.points.map(p => [p.x, p.y])));
      table(hst, [{label: "Survey", get: x => fmtMonth(x)}].concat(S.map((x, i) => ({label: x.name, n: 1, get: w => pct(L[i][w])}))), ws); });
}
function drawWorkerRank() {
  const ts = $("#wr-view").value === "ts";
  $("#wr-wave-lb").hidden = ts; $("#wr-show-lb").hidden = !ts;
  if (ts) return drawWorkerTS();
  $("#wr-note").textContent = "Whisker: 95% interval. Tick: the same survey a year earlier.";
  const dim = $("#wr-dim").value, meas = $("#wr-meas").value, w = $("#wr-wave").value;
  const rows = WK.rows.filter(r => r.dimension === dim && r.measure === meas);
  const cur = rows.filter(r => r.wave === w);
  const yago = new Date(T(w)); yago.setUTCFullYear(yago.getUTCFullYear() - 1);
  const ya = Object.fromEntries(rows.filter(r => Math.abs(T(r.wave) - yago) < 20 * 864e5).map(r => [r.category, r.mean]));
  $("#wr-title").textContent = `${meas} — by ${dim.toLowerCase()}`;
  $("#wr-sub").textContent = `${fmtMonth(T(w))} survey, ${cur.length} groups`;
  const data = cur.map(r => ({key: r.category, label: (r.naics ? r.naics + " " : "") + r.category.replace(/ Occupations?$/i, ""), value: r.mean, lo: Math.max(0, r.mean - 1.96 * r.se), hi: r.mean + 1.96 * r.se, tick: ya[r.category] ?? null, color: "var(--s1)", raw: r})).sort((a, b) => b.value - a.value);
  view("c-w-rank", hst => hbar(hst, data, {fmt: v => pct(v, meas.startsWith("Share of workers") ? 0 : 1), tickLabel: "A year earlier", valueLabel: fmtMonth(T(w))}),
    hst => table(hst, [{label: dim, get: r => r.label}, {label: fmtMonth(T(w)), n: 1, get: r => pct(r.value)}, {label: "SE", n: 1, get: r => pct(r.raw.se, 2)}, {label: "Year earlier", n: 1, get: r => pct(r.tick)}, {label: "Δ", n: 1, get: r => r.tick == null ? "–" : pp((r.value - r.tick) * 100)}], data));
}
function drawPC() {
  const who = $("#pc-who").value, pc = WK.pc;
  const sets = {all: [["GenAI - all adults (RPS)", "GenAI"], ["PC - all adults (CPS)", "Personal computer"], ["Internet - all adults (CPS)", "Internet"]],
    work: [["GenAI - at work (RPS)", "GenAI at work"], ["PC - at work (CPS)", "PC at work"]], home: [["GenAI - at home (RPS)", "GenAI at home"], ["PC - at home (CPS)", "PC at home"]]}[who];
  const S = sets.map(([k, n], i) => ({name: n, short: n.replace("Personal computer", "PC"), color: SLOT[i], points: pc.filter(r => r[k] != null).map(r => ({x: r["Years since mass-market launch"], y: r[k]}))}));
  legend("lg-w-pc", S.map(s => ({name: s.name, color: s.color})));
  view("c-w-pc", hst => lineChart(hst, S, {height: 280, xType: "num", xFmt: v => "year " + v, yFmt: v => pct(v, 0), yMin: 0, mode: "cross"}),
    hst => table(hst, [{label: "Years since launch", key: "Years since mass-market launch"}].concat(sets.map(([k, n]) => ({label: n, key: k, n: 1, fmt: v => pct(v)}))), pc));
}
async function loadWorkers() {
  WK = await api("/api/workers");
  const waves = [...new Set(WK.rows.filter(r => r.dimension === "Industry").map(r => r.wave))].sort().reverse();
  const ws = $("#wr-wave"); waves.forEach(w => h("option", {value: w}, ws, fmtMonth(T(w))));
  $("#w-freq").addEventListener("change", drawWorkers);
  ["#wr-dim", "#wr-meas", "#wr-wave", "#wr-view", "#wr-show"].forEach(s => $(s).addEventListener("change", drawWorkerRank));
  $("#pc-who").addEventListener("change", drawPC);
  drawWorkers();
}

/* ================================================================ compare */
async function loadCompare() {
  const d = await api("/api/firmworker");
  $("#cmp-sub").textContent = `BTOS fortnight ending ${fmtDate(T(d.btos_date))}${d.btos_published ? ` (published ${fmtDate(T(d.btos_published))})` : ""} vs GenAI Adoption Tracker ${fmtMonth(T(d.wave))} survey · Spearman rank correlation across sectors: ${d.rho == null ? "–" : d.rho.toFixed(2)}`;
  const SHORT = {"11": "Agriculture", "21": "Mining", "22": "Utilities", "23": "Construction", "31": "Manufacturing", "42": "Wholesale", "44": "Retail", "48": "Transport & warehousing",
    "51": "Information", "52": "Finance", "53": "Real estate", "54": "Professional services", "55": "Management of cos.", "56": "Admin & support", "61": "Education", "62": "Health care",
    "71": "Arts & recreation", "72": "Accommodation & food", "81": "Other services"};
  const pts = d.rows.map(r => ({x: r.firm, y: r.worker, label: r.naics + " " + r.sector, short: SHORT[r.naics] || r.sector.slice(0, 20),
    extra: [h("div", {class: "extra"}, null, `Firms expecting AI in 6m ${pct(r.firm_exp)} · work hours with genAI ${pct(r.hours)} · time saved ${pct(r.saved)}`)]}));
  view("c-cmp", hst => scatter(hst, pts, {xLabel: "Firms using AI (BTOS)", yLabel: "Workers using genAI at work (RPS)", aria: "Firms vs workers scatter"}),
    hst => table(hst, [{label: "NAICS", key: "naics"}, {label: "Sector", key: "sector"}, {label: "Firms using AI", key: "firm", n: 1, fmt: v => pct(v)}, {label: "Firms expecting (6m)", key: "firm_exp", n: 1, fmt: v => pct(v)}, {label: "Workers using genAI at work", key: "worker", n: 1, fmt: v => pct(v)}, {label: "Work hours with genAI", key: "hours", n: 1, fmt: v => pct(v)}, {label: "Time saved", key: "saved", n: 1, fmt: v => pct(v)}, {label: "Worker ÷ firm", n: 1, get: r => r.firm && r.worker ? (r.worker / r.firm).toFixed(2) : "–"}], [...d.rows].sort((a, b) => (b.firm ?? -1) - (a.firm ?? -1))));
}

/* ================================================================ fed */
function fedTable(id, t, fmts) {
  table(document.getElementById(id), t.columns.map(c => ({label: c, key: c, n: !!fmts[c] || typeof t.rows[0]?.[c] === "number", fmt: fmts[c] || (v => typeof v === "number" ? pct(v) : (v ?? "–"))})), t.rows);
}
async function loadFed() {
  const d = await api("/api/fed");
  $("#fed-link").href = d.meta.url;
  fedTable("fed-t1", d.t1, {});
  const chk = d.check;
  table($("#fed-check"), [{label: "Metric", key: "Metric"}, {label: "This app", key: "This workbook", n: 1, fmt: v => pct(v)}, {label: "Fed note", key: "Fed note", n: 1, fmt: v => pct(v)}, {label: "Diff", key: "Diff (pp)", n: 1, fmt: v => pp(v)},
    {label: "Match", get: r => { const ok = r["Diff (pp)"] != null && Math.abs(r["Diff (pp)"]) <= 1; return h("span", {class: ok ? "ok" : "bad"}, null, ok ? "✓ within 1pp" : "✗ off"); }}], chk.rows);
  if (d.t2) fedTable("fed-t2", d.t2, {"YoY chg (pp)": v => pp(v), "YoY % chg": v => v == null ? "–" : (v * 100).toFixed(0) + "%"});
  fedTable("fed-t3", d.t3, {});
  fedTable("fed-t4", d.t4, {"RPS YoY (pp)": v => pp(v)});
  if (d.sbu) {
    const rows = d.sbu.rows, techs = [...new Set(rows.map(r => r.technology))], cohorts = [...new Set(rows.map(r => r.cohort))];
    const piv = cohorts.map(c => Object.assign({cohort: c, n: rows.find(r => r.cohort === c).n}, ...rows.filter(r => r.cohort === c).map(r => ({[r.technology]: r.currently_using}))));
    table($("#fed-sbu"), [{label: "Cohort", key: "cohort"}, {label: "N", key: "n", n: 1}].concat(techs.map(t => ({label: t, key: t, n: 1, fmt: v => pct(v, 0)}))), piv);
  }
  const ts = d.ts.rows;
  const mk = (col, ver) => ts.filter(r => r.version === ver).map(r => ({x: T(r["ref end"]), y: r[col]}));
  const fig = (id, cols, names, h0) => {
    const S = []; cols.forEach((c, i) => { S.push({name: names[i] + " (old)", short: names[i], color: SLOT[i], dash: true, points: mk(c, "v1 old"), endLabel: false, markers: false}); S.push({name: names[i], short: names[i], color: SLOT[i], points: mk(c, "v2 new"), markers: false}); });
    legend("lg-" + id, cols.map((c, i) => ({name: names[i], color: SLOT[i]})));
    view("c-" + id, hst => lineChart(hst, S, {height: h0, yFmt: v => pct(v, 0), yMin: 0, title: x => "MA4 to " + fmtDate(x)}),
      hst => table(hst, [{label: "Wording", key: "version"}, {label: "Ref. end", key: "ref end"}].concat(cols.map((c, i) => ({label: names[i], key: c, n: 1, fmt: v => pct(v)}))), [...ts].reverse()));
  };
  fig("fed2", ["US: AI use", "US: expected 6m"], ["Using AI", "Expect to use, 6m"], 300);
  fig("fed3", ["Size 1-49", "Size 50-99", "Size 100-249", "Size 250+"], ["1–49", "50–99", "100–249", "250+"], 280);
  fig("fed4", ["Professional services", "Finance and insurance", "Health care and social assistance", "Manufacturing", "Retail trade"], ["Professional", "Finance", "Health care", "Manufacturing", "Retail"], 280);
}

/* ================================================================ assistants */
let AS = null;
function drawAssist() {
  const log = $("#a-scale").value === "log";
  const prods = [["ChatGPT", "ChatGPT (weekly)", ENTITY_COLOR.OpenAI], ["Gemini app", "Gemini app (monthly)", ENTITY_COLOR.Google], ["Meta AI", "Meta AI (monthly)", ENTITY_COLOR.Meta]];
  // Anthropic has never published a Claude user count; the series appears once one is added from the review queue
  const cl = AS.consumer.filter(r => r.product === "Claude");
  if (cl.length) prods.push(["Claude", `Claude (${cl[cl.length - 1].metric.toLowerCase()})`, ENTITY_COLOR.Anthropic]);
  const S = prods.map(([p, n, col]) => ({name: n, short: p, color: col, points: AS.consumer.filter(r => r.product === p).sort((a, b) => a.date.localeCompare(b.date)).map(r => ({x: T(r.date), y: r.users_m, hollow: r.flag === "court", note: r.what_was_said + " — " + r.who}))}));
  legend("lg-a-cons", S.map(s => ({name: s.name, color: s.color})));
  view("c-a-cons", hst => lineChart(hst, S, {height: 340, yFmt: usersM, log, yMin: log ? 50 : 0, mode: "near"}),
    hst => table(hst, [{label: "Date", key: "date"}, {label: "Product", key: "product"}, {label: "Users", key: "users_m", n: 1, fmt: usersM}, {label: "Metric", key: "metric"}, {label: "What was said", key: "what_was_said"}], [...AS.consumer].reverse()));
  const cx = AS.codex.sort((a, b) => a.date.localeCompare(b.date));
  const defs = [...new Set(cx.map(r => r.series))];
  const S2 = defs.map((d, i) => ({name: d.replace("Codex WAU (OpenAI-stated)", "Weekly users, Codex only").replace("Milestone posts (active users)", "Milestone posts, Codex + ChatGPT Work"), short: i ? "Milestones" : "Weekly", color: ENTITY_COLOR.OpenAI, dash: i > 0, points: cx.filter(r => r.series === d).map(r => ({x: T(r.date), y: r.users_m, note: r.metric_as_stated + " — " + r.who}))}));
  legend("lg-a-codex", S2.map(s => ({name: s.name, color: s.color, dash: s.dash})));
  view("c-a-codex", hst => lineChart(hst, S2, {height: 280, yFmt: v => usersM(v), mode: "near"}),
    hst => table(hst, [{label: "Date", key: "date"}, {label: "Users", key: "users_m", n: 1, fmt: usersM}, {label: "Scope", key: "scope"}, {label: "As stated", key: "metric_as_stated"}, {label: "Who", key: "who"}], [...cx].reverse()));
  const nlog = $("#npm-scale").value === "log", notes = Object.fromEntries(AS.npm_notes.map(n => [n.month, n.note]));
  const NPM = [["Codex CLI", ENTITY_COLOR.OpenAI], ["Claude Code", ENTITY_COLOR.Anthropic], ["Muse Code SDK", ENTITY_COLOR.Meta], ["OpenCode", "var(--s5)"], ["Gemini CLI", ENTITY_COLOR.Google], ["Antigravity CLI (Homebrew, 30-day avg)", ENTITY_COLOR.Google, true]];
  const S3 = ["codex_installs_per_day_corrected", "claude_code_downloads_per_day", "muse_code_sdk_downloads_per_day", "opencode_downloads_per_day", "gemini_cli_downloads_per_day", "antigravity_brew_30d_avg_per_day"].map((k, i) => ({name: NPM[i][0], color: NPM[i][1], dash: NPM[i][2], points: AS.npm.filter(r => r[k] != null).map(r => ({x: T(r.month), y: r[k], note: notes[r.month] || null}))}));
  legend("lg-a-npm", S3.map(s => ({name: s.name, color: s.color, dash: s.dash})));
  view("c-a-npm", hst => lineChart(hst, S3, {height: 280, yFmt: perDay, log: nlog, yMin: nlog ? 100 : 0, title: x => fmtMonth(x)}),
    hst => table(hst, [{label: "Month", key: "month"}, {label: "Codex / day", key: "codex_installs_per_day_corrected", n: 1, fmt: perDay}, {label: "Claude Code / day", key: "claude_code_downloads_per_day", n: 1, fmt: perDay}, {label: "Muse Code SDK / day", key: "muse_code_sdk_downloads_per_day", n: 1, fmt: perDay}, {label: "OpenCode / day", key: "opencode_downloads_per_day", n: 1, fmt: perDay}, {label: "Gemini CLI / day", key: "gemini_cli_downloads_per_day", n: 1, fmt: perDay}, {label: "Antigravity (brew, 30d avg)", key: "antigravity_brew_30d_avg_per_day", n: 1, fmt: perDay}, {label: "Note", get: r => notes[r.month] || ""}], AS.npm));
  const dlog = $("#npmd-scale").value === "log";
  const S4 = ["codex_installs_corrected", "claude_code_downloads", "muse_code_sdk_downloads", "opencode_downloads", "gemini_cli_downloads", "antigravity_brew_30d_avg"].map((k, i) => ({name: NPM[i][0], color: NPM[i][1], dash: NPM[i][2], points: AS.npm_daily.filter(r => r[k] != null).map(r => ({x: T(r.day), y: r[k], hollow: k === "muse_code_sdk_downloads" && !r.muse_code_sdk_raw}))}));
  legend("lg-a-npmd", S4.map(s => ({name: s.name, color: s.color, dash: s.dash})));
  view("c-a-npmd", hst => lineChart(hst, S4, {height: 300, yFmt: perDay, log: dlog, yMin: dlog ? 50 : 0, title: x => fmtDate(x)}),
    hst => table(hst, [{label: "Day", key: "day"}, {label: "Codex", key: "codex_installs_corrected", n: 1, fmt: perDay}, {label: "Claude Code", key: "claude_code_downloads", n: 1, fmt: perDay}, {label: "Muse Code SDK", key: "muse_code_sdk_downloads", n: 1, fmt: perDay}, {label: "OpenCode", key: "opencode_downloads", n: 1, fmt: perDay}, {label: "Gemini CLI", key: "gemini_cli_downloads", n: 1, fmt: perDay}, {label: "Antigravity (brew, 30d avg)", key: "antigravity_brew_30d_avg", n: 1, fmt: perDay}, {label: "Muse raw", key: "muse_code_sdk_raw", n: 1, fmt: v => v == null ? "–" : v === 0 ? "0 (gap, interpolated)" : perDay(v)}], [...AS.npm_daily].reverse()));
  const seats = AS.seats.filter(r => r.low_m != null && r.high_m != null && r.estimate_m < 100);
  const colorOf = n => /Microsoft|GitHub/.test(n) ? "var(--neutral-bar)" : /OpenAI/.test(n) ? ENTITY_COLOR.OpenAI : /Google|Gemini/.test(n) ? ENTITY_COLOR.Google : /Anthropic/.test(n) ? ENTITY_COLOR.Anthropic : "var(--neutral-bar)";
  const rows = seats.map(r => ({label: r.company_product, value: r.estimate_m, lo: r.low_m, hi: r.high_m, tick: r.last_disclosed_m, color: colorOf(r.company_product), note: r.basis + (r.last_disclosed_date ? ` (last disclosed ${r.last_disclosed_date})` : "")})).sort((a, b) => b.value - a.value);
  view("c-a-seats", hst => hbar(hst, rows, {fmt: v => v == null ? "–" : v + "M", tickLabel: "Last disclosed", valueLabel: "estimated seats, Oct 2026"}),
    hst => table(hst, [{label: "Product", key: "company_product"}, {label: "Estimate", key: "estimate_m", n: 1, fmt: v => v + "M"}, {label: "Range", n: 1, get: r => r.low_m != null ? `${r.low_m}–${r.high_m}M` : "–"}, {label: "Last disclosed", n: 1, get: r => r.last_disclosed_m ? `${r.last_disclosed_m}M (${r.last_disclosed_date})` : "never"}, {label: "Basis", key: "basis"}], AS.seats));
  const bundled = AS.seats.filter(r => !(r.low_m != null && r.high_m != null && r.estimate_m < 100));
  table($("#a-bundled"), [{label: "Bundled or other entitlement", key: "company_product"}, {label: "Seats", key: "estimate_m", n: 1, fmt: v => v + "M"}, {label: "Basis", key: "basis"}], bundled);
  const list = [...AS.consumer.map(r => ({date: r.date, product: r.product, users: r.users_m, what: r.what_was_said, who: r.who, url: r.source_url})),
    ...AS.codex.map(r => ({date: r.date, product: "Codex", users: r.users_m, what: r.metric_as_stated, who: r.who, url: r.source_url}))].sort((a, b) => b.date.localeCompare(a.date));
  table($("#a-list"), [{label: "Date", key: "date"}, {label: "Product", key: "product"}, {label: "Users", key: "users", n: 1, fmt: usersM}, {label: "What was said", key: "what"},
    {label: "Source", get: r => { const a = h("a", {href: r.url, target: "_blank", rel: "noopener noreferrer"}, null, r.who); return a; }}], list);
}
function renderReview() {
  const box = $("#a-review"), list = $("#a-review-list");
  const cands = AS.candidates || [];
  box.hidden = !cands.length; list.replaceChildren();
  const prods = ["ChatGPT", "Gemini app", "Meta AI", "Codex", "Claude"], metrics = ["Weekly", "Monthly", "Daily"];
  cands.forEach(c => {
    const row = h("div", {class: "rv"}, list);
    const hl = h("div", {class: "hl"}, row);
    h("a", {href: c.link, target: "_blank", rel: "noopener noreferrer"}, hl, c.title);
    if (c.new_high) h("span", {class: "tag"}, hl, "▲ new high");
    h("div", {class: "meta"}, row, `${c.source || "news"} · ${c.date} · found ${c.found}`);
    const f = h("div", {class: "fields"}, row);
    const fld = (label, el) => { const l = h("label", null, f, label); l.appendChild(el); return el; };
    const date = fld("Date", h("input", {class: "w-date", value: c.date}));
    const prod = fld("Product", h("select")); prods.forEach(p => h("option", {value: p}, prod, p)); prod.value = c.product;
    const users = fld("Users (millions)", h("input", {class: "w-num", value: c.users_m}));
    const met = fld("Metric", h("select")); metrics.forEach(m => h("option", {value: m}, met, m)); met.value = c.metric.replace("?", "");
    const what = fld("What was said", h("input", {class: "w-text", value: c.title}));
    const who = fld("Who / source", h("input", {class: "w-text", value: c.source || ""}));
    const add = h("button", {class: "btn small", type: "button"}, f, "Add");
    const dis = h("button", {class: "btn small ghost", type: "button"}, f, "Dismiss");
    const act = async (action) => {
      add.disabled = dis.disabled = true;
      const r = await fetch(`/api/candidates/${c.id}/${action}`, {method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({date: date.value, product: prod.value, users_m: users.value, metric: met.value, what: what.value, who: who.value, url: c.link})});
      const j = await r.json();
      if (!r.ok) { alert(j.error || "Could not save"); add.disabled = dis.disabled = false; return; }
      AS = await api("/api/assistants"); META.pending = (AS.candidates || []).length; badge(); drawAssist(); renderReview();
    };
    add.addEventListener("click", () => act("add")); dis.addEventListener("click", () => act("dismiss"));
  });
}
function badge() {
  [["assistants", "pending"], ["arr", "arr_pending"]].forEach(([tab, key]) => {
    const a = document.querySelector(`.tabs a[data-tab="${tab}"]`); if (!a) return;
    a.querySelector(".badge")?.remove();
    if (META && META[key] > 0) h("span", {class: "badge", title: META[key] + " headline(s) to review"}, a, String(META[key]));
  });
}
async function loadAssistants() {
  AS = await api("/api/assistants");
  renderReview();
  $("#a-scale").addEventListener("change", drawAssist); $("#npm-scale").addEventListener("change", drawAssist); $("#npmd-scale").addEventListener("change", drawAssist);
  drawAssist();
}

/* ================================================================ tokens (OpenRouter) */
let OR = null;
const tok = v => v == null ? "–" : v >= 1e15 ? (v / 1e15).toFixed(2) + "Q" : v >= 1e12 ? (v / 1e12).toFixed(v >= 1e14 || Number.isInteger(+(v / 1e12).toFixed(6)) ? 0 : 1) + "T" : (v / 1e9).toFixed(0) + "B";
const ORIGIN_COLOR = {"US & other Western labs": "var(--s1)", "Chinese labs": "var(--s2)", "Stealth / unannounced models": "var(--s3)", "Models outside the named top 9": "var(--ink-2)", "Other / unclassified": "var(--s5)"};
function drawTokens() {
  const tot = OR.totals.map(r => ({...r, t: T(r.week)}));
  const full = tot.filter(r => !r.partial), cur = tot.filter(r => r.partial && T(r.week) > T(full[full.length - 1].week));
  const last = full[full.length - 1], prev = full[full.length - 2], m4 = full[full.length - 5], first = full[0];
  const host = $("#tok-tiles"); host.replaceChildren();
  const tile = (title, value, sub, note, sp) => { const a = h("div", {class: "tile"}, host); h("div", {class: "t"}, a, title); h("div", {class: "v"}, a, value);
    if (sub) { const dd = h("div", {class: "d"}, a); dd.appendChild(sub); } h("div", {class: "s"}, a, note); if (sp) { const s = spark(sp, "var(--s1)"); if (s) a.appendChild(s); } };
  const chg = (a, b, lbl) => { const f = document.createDocumentFragment(), g = a / b - 1; h("span", {class: g >= 0 ? "up" : "down"}, f, (g >= 0 ? "▲ " : "▼ ") + (Math.abs(g) * 100).toFixed(1) + "%"); f.appendChild(document.createTextNode(" " + lbl)); return f; };
  tile("Tokens, last full week", tok(last.total_tokens), chg(last.total_tokens, prev.total_tokens, "vs prior week"), `Week of ${fmtDate(T(last.week))} · OpenRouter, all models`, full.slice(-26).map(r => r.total_tokens));
  tile("Growth over 4 weeks", ((last.total_tokens / m4.total_tokens - 1) * 100).toFixed(0) + "%", null, `${tok(m4.total_tokens)} → ${tok(last.total_tokens)} per week`);
  tile(`Growth since ${fmtMonth(T(first.week))}`, (last.total_tokens / first.total_tokens).toFixed(0) + "×", null, `${tok(first.total_tokens)} → ${tok(last.total_tokens)} per week`);
  tile("Annualised run rate", tok(last.total_tokens * 52) + " tokens", null, "Last full week × 52");
  const rqL = (OR.requests || []).filter(r => !r.partial).slice(-2).map(r => +r.total_requests);
  if (rqL.length === 2) tile("Requests, last full week", (rqL[1] / 1e9).toFixed(2) + "B", chg(rqL[1], rqL[0], "vs prior week"), `Week of ${fmtDate(T(last.week))} · OpenRouter, all models`, null);
  const tprL = (OR.requests || []).some(r => r.week === last.week) ? last.total_tokens / +OR.requests.find(r => r.week === last.week).total_requests : null;
  if (tprL != null) tile("Tokens per request, last full week", Math.round(tprL).toLocaleString(), null, "Week tokens ÷ week requests");
  if (cur.length) { const c = cur[0], days = Math.max(1, Math.min(7, Math.floor((Date.now() - T(c.week)) / 864e5))); /* whole UTC days elapsed = days with data */ tile("This week so far", tok(c.total_tokens), null, `Week of ${fmtDate(T(c.week))}, ${days} day(s) of data · on pace for ~${tok(c.total_tokens / days * 7)}`); }

  const log = $("#tok-scale").value === "log";
  // the in-progress week is its own dashed hollow stub, so the line (and its end label) stops at the last full week
  const S = [{name: "Weekly tokens", short: "Total", color: "var(--s1)", points: full.map(r => ({x: r.t, y: r.total_tokens, note: r.source.startsWith("Aug") ? "From the Aug-2026 author-share pull" : null}))}];
  if (cur.length) S.push({name: "This week so far (incomplete)", color: "var(--s1)", dash: true, endLabel: false, points: [{x: T(last.week), y: last.total_tokens}, ...cur.map(r => ({x: r.t, y: r.total_tokens, hollow: true, note: "Week still in progress"}))]});
  view("c-tok-total", hst => lineChart(hst, S, {height: 320, yFmt: tok, log, yMin: log ? 1e12 : 0, title: x => "Week of " + fmtDate(x)}),
    hst => table(hst, [{label: "Week of", key: "week"}, {label: "Total tokens", key: "total_tokens", n: 1, fmt: tok}, {label: "Named top-9 models", key: "named_tokens", n: 1, fmt: v => v === "" ? "–" : tok(v)}, {label: "Other models", key: "others_tokens", n: 1, fmt: v => v === "" ? "–" : tok(v)}, {label: "Status", get: r => r.partial ? "partial" : "full"}, {label: "Source", key: "source"}], [...OR.totals].reverse()));

  // requests and tokens per request: full weeks only, and only where the requests series has the week
  const cnt = v => v >= 1e9 ? (v / 1e9).toFixed(2) + "B" : v >= 1e6 ? (v / 1e6).toFixed(0) + "M" : Math.round(v).toLocaleString();
  const rqFull = (OR.requests || []).filter(r => !r.partial).map(r => ({week: r.week, t: T(r.week), requests: +r.total_requests}));
  const rqBy = Object.fromEntries(rqFull.map(r => [r.week, r.requests]));
  const tpr = full.filter(r => rqBy[r.week]).map(r => ({week: r.week, t: r.t, requests: rqBy[r.week], tokens: r.total_tokens, perReq: r.total_tokens / rqBy[r.week]}));
  view("c-tok-req", hst => lineChart(hst, [{name: "Requests per week", short: "Requests", color: "var(--s1)", points: rqFull.map(r => ({x: r.t, y: r.requests}))}], {height: 260, yFmt: cnt, yMin: 0, title: x => "Week of " + fmtDate(x)}),
    hst => table(hst, [{label: "Week of", key: "week"}, {label: "Requests", key: "requests", n: 1, fmt: cnt}], [...rqFull].reverse()));
  view("c-tok-tpr", hst => lineChart(hst, [{name: "Tokens per request", short: "Tokens / request", color: "var(--s2)", points: tpr.map(r => ({x: r.t, y: r.perReq}))}], {height: 260, yFmt: v => cnt(v), yMin: 0, title: x => "Week of " + fmtDate(x)}),
    hst => table(hst, [{label: "Week of", key: "week"}, {label: "Tokens", key: "tokens", n: 1, fmt: tok}, {label: "Requests", key: "requests", n: 1, fmt: cnt}, {label: "Tokens per request", key: "perReq", n: 1, fmt: v => Math.round(v).toLocaleString()}], [...tpr].reverse()));

  const groups = Object.keys(ORIGIN_COLOR).filter(g => OR.origin.some(r => r[g] > 0));
  const shares = OR.origin.map(r => { const s = groups.reduce((a, g) => a + (r[g] || 0), 0); return {week: r.week, ...Object.fromEntries(groups.map(g => [g, (r[g] || 0) / s]))}; });
  const S2 = groups.map(g => ({name: g, short: g.replace(" & other Western labs", " & Western").replace(" / unannounced models", "").replace("Models outside the named top 9", "Not named"), color: ORIGIN_COLOR[g], dash: g.startsWith("Outside"), points: shares.map(r => ({x: T(r.week), y: r[g]}))}));
  legend("lg-tok-origin", S2.map(s => ({name: s.name, color: s.color, dash: s.dash})));
  view("c-tok-origin", hst => lineChart(hst, S2, {height: 300, yFmt: v => pct(v, 0), yMin: 0, yMax: 1, title: x => "Week of " + fmtDate(x)}),
    hst => table(hst, [{label: "Week of", key: "week"}].concat(groups.map(g => ({label: g, key: g, n: 1, fmt: v => pct(v)}))), [...shares].reverse()));

  $("#tok-top-title").textContent = `Top 9 models, week of ${fmtDate(T(OR.top_week))}`;
  const top = OR.top.filter(r => r.model !== "Others").map(r => ({label: r.model.split("/")[1] || r.model, value: r.tokens, tick: r.prev, color: ORIGIN_COLOR[r.origin] || "var(--s1)", note: `${r.model} · ${r.origin} · ${tok(r.tokens)} (${pct(r.tokens / last.total_tokens)} of all tokens)` + (r.prev ? ` · week before ${tok(r.prev)}` : " · new in the top 9")}));
  const usedOrigins = [...new Set(OR.top.filter(r => r.model !== "Others").map(r => r.origin))];
  legend("lg-tok-top", usedOrigins.length > 1 ? usedOrigins.map(o => ({name: o, color: ORIGIN_COLOR[o], kind: "dot"})) : []);
  view("c-tok-top", hst => hbar(hst, top, {fmt: tok, tickLabel: "Week before", valueLabel: "tokens that week"}),
    hst => table(hst, [{label: "Model", get: r => r.model}, {label: "Lab origin", key: "origin"}, {label: "Tokens", key: "tokens", n: 1, fmt: tok}, {label: "Share of total", n: 1, get: r => pct(r.tokens / last.total_tokens)}, {label: "Week before", key: "prev", n: 1, fmt: tok}], OR.top));

  $("#tok-apps-sub").textContent = `Snapshot ${OR.apps_snapshot || "–"}. Ranks skip numbers because private apps are ranked but not named.`;
  const apps = OR.apps.slice(0, 15).map(r => ({label: `#${r.rank} ${r.app}`, value: +r.tokens, color: "var(--s1)", note: `${(+r.requests).toLocaleString()} requests · ${String(r.categories || "").replace(/\|/g, ", ") || "no category"}`}));
  view("c-tok-apps", hst => hbar(hst, apps, {fmt: tok, valueLabel: "tokens, last 7 days"}),
    hst => table(hst, [{label: "Rank", key: "rank", n: 1}, {label: "App", key: "app"}, {label: "Tokens", key: "tokens", n: 1, fmt: v => tok(+v)}, {label: "Requests", key: "requests", n: 1, fmt: v => (+v).toLocaleString()}, {label: "Categories", get: r => String(r.categories || "").replace(/\|/g, ", ")}], OR.apps));
}
async function loadTokens() {
  OR = await api("/api/openrouter");
  if (!OR.totals.length) { $("#tok-tiles").textContent = "No OpenRouter data yet - run the weekly update."; return; }
  $("#tok-scale").addEventListener("change", drawTokens);
  drawTokens();
  loadTokenCompanies();
  loadTokenRevenue();
}

/* revenue by company: model-activity tokens x effective prices (openrouter_data/openrouter_revenue.py) */
const revMoney = v => v == null ? "–" : v >= 1e9 ? "$" + (v / 1e9).toFixed(2) + "B" : usdN(v);
let ORV = null, ORV_PICK = ["Anthropic", "OpenAI", "Google", "DeepSeek", "xAI", "Meta"];
async function loadTokenRevenue() {
  ORV = await api("/api/openrouter-revenue");
  if (!ORV.daily.length) { $("#tok-rev-sub").textContent += " No data yet - run openrouter_revenue.py."; return; }
  if (ORV.xlsx) { $("#tok-rev-xlsx").hidden = false; $("#tok-rev-xlsx").title = ORV.xlsx; }
  ["#tok-rev-view", "#tok-rev-meas", "#tok-rev-scale"].forEach(s => $(s).addEventListener("change", drawTokenRevenue));
  drawTokenRevenue();
}
function drawTokenRevenue() {
  const D = ORV.daily, view_ = $("#tok-rev-view").value, meas = $("#tok-rev-meas").value, log = $("#tok-rev-scale").value === "log" && meas !== "share";
  const days = [...new Set(D.filter(r => !r.partial).map(r => r.date))].sort(), inDays = new Set(days);
  const R = {}, K = {}, dayR = {}, dayK = {};
  D.forEach(r => { if (!inDays.has(r.date)) return; (R[r.company] = R[r.company] || {})[r.date] = r.revenue_usd; (K[r.company] = K[r.company] || {})[r.date] = r.tokens;
    dayR[r.date] = (dayR[r.date] || 0) + r.revenue_usd; dayK[r.date] = (dayK[r.date] || 0) + r.tokens; });
  const sR = (c, ds) => ds.reduce((a, d) => a + ((R[c] || {})[d] || 0), 0), sK = (c, ds) => ds.reduce((a, d) => a + ((K[c] || {})[d] || 0), 0);
  const tR = ds => ds.reduce((a, d) => a + (dayR[d] || 0), 0), tK = ds => ds.reduce((a, d) => a + (dayK[d] || 0), 0);
  const l7 = ORV.last7, p7 = ORV.prev7, n7 = l7.length || 1;
  const comps = Object.keys(R).sort((a, b) => sR(b, l7) - sR(a, l7));
  const pick = $("#tok-rev-pick"); pick.replaceChildren(); h("span", {class: "muted"}, pick, "Companies (up to 6): ");
  comps.filter(c => sR(c, l7) > 0).slice(0, 16).forEach(c => {
    const lab = h("label", {style: "margin-right:10px;white-space:nowrap"}, pick);
    const cb = h("input", {type: "checkbox"}, lab); cb.checked = ORV_PICK.includes(c);
    cb.addEventListener("change", () => { ORV_PICK = cb.checked ? [...ORV_PICK, c].slice(-6) : ORV_PICK.filter(x => x !== c); drawTokenRevenue(); });
    lab.appendChild(document.createTextNode(" " + c));
  });
  const sel = ORV_PICK.filter(c => R[c]);
  const COL = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)", "var(--s6)"];
  const val = (c, ds, per) => meas === "share" ? sR(c, ds) / tR(ds) : meas === "ppm" ? (sK(c, ds) ? sR(c, ds) / sK(c, ds) * 1e6 : null) : sR(c, ds) / per;
  let S, title;
  if (view_ === "weekly") {
    const wk = {}; days.forEach(d => { const t = T(d), w = t - ((new Date(t).getUTCDay() + 6) % 7) * 864e5; (wk[w] = wk[w] || []).push(d); });
    const weeks = Object.keys(wk).map(Number).sort((a, b) => a - b).filter(w => wk[w].length === 7);
    S = sel.map((c, i) => ({name: c, color: COL[i], points: weeks.map(w => ({x: w, y: val(c, wk[w], 1)}))}));
    title = x => "Week of " + fmtDate(x);
  } else {
    S = sel.map((c, i) => ({name: c, color: COL[i], points: days.slice(6).map((d, k) => ({x: T(d), y: val(c, days.slice(k, k + 7), 7)}))}));
    title = x => "7 days to " + fmtDate(x);
  }
  legend("lg-tok-rev", S.map(s => ({name: s.name, color: s.color})));
  const yFmt = meas === "share" ? v => pct(v, v < 0.1 ? 1 : 0) : meas === "ppm" ? v => "$" + (v < 0.1 ? v.toFixed(3) : v.toFixed(2)) : revMoney;
  view("c-tok-rev", hst => lineChart(hst, S, {height: 340, yFmt, log, yMin: log ? (meas === "ppm" ? 0.01 : 1e3) : 0, mode: "near", title, aria: "OpenRouter revenue by company"}),
    hst => table(hst, [{label: "Date (UTC)", key: "date"}].concat(sel.map(c => ({label: c, n: 1, get: r => revMoney((R[c] || {})[r.date] ?? null)}))).concat([{label: "All makers", n: 1, get: r => revMoney(dayR[r.date])}]),
      days.slice().reverse().map(d => ({date: d}))));
  const chg = (a, b) => b ? (a >= b ? "+" : "") + ((a / b - 1) * 100).toFixed(1) + "%" : "new";
  const all7 = tR(l7), allK = tK(l7);
  const rows = comps.map(c => ({c, a: sR(c, l7), b: sR(c, p7), k: sK(c, l7), top: ORV.top_model[c]})).filter(r => r.a || r.b);
  rows.push({c: "All makers", a: all7, b: tR(p7), k: allK, top: null, tot: true});
  table($("#tok-rev-table"), [{label: "Company", get: r => r.tot ? h("b", null, null, r.c) : r.c},
    {label: "Revenue / day, last 7 days", n: 1, get: r => revMoney(r.a / n7)}, {label: "Annualised", n: 1, get: r => revMoney(r.a / n7 * 365)},
    {label: "Share of revenue", n: 1, get: r => pct(r.a / all7)}, {label: "Share of paid tokens", n: 1, get: r => pct(r.k / allK)},
    {label: "$ / 1M tokens", n: 1, get: r => r.k ? "$" + (r.a / r.k * 1e6).toFixed(3) : "–"},
    {label: "Change vs prior 7 days", n: 1, get: r => p7.length === 7 ? chg(r.a, r.b) : "–"},
    {label: "Biggest earner, last 7 days", get: r => r.top ? r.top.model + " (" + revMoney(r.top.revenue) + "/day)" : ""}], rows);
  const lb = (ORV.basis || {})["list+cache"] || 0, eb = (ORV.basis || {}).effective || 0;
  $("#tok-rev-sub").textContent = `Implied customer spend: each paid model's daily prompt and completion tokens (OpenRouter model-activity; completion includes reasoning) × OpenRouter's "weighted average" effective price — what customers actually paid over the last 3 days, net of prompt caching (cache hits are often 80–95%, so effective input runs far below list). ` +
    `Last 7 full days ${fmtDate(T(l7[0]))} – ${fmtDate(T(l7[l7.length - 1]))}: ${revMoney(all7 / n7)} a day, ${revMoney(all7 / n7 * 365)} annualised. ` +
    `Free models are left out (they earn nothing; paid tokens are ~91% of all tokens), as are per-request search/image fees and OpenRouter's own credit fee. ${lb ? pct(lb / (lb + eb), 2) + " of revenue uses list price with cache hits (no effective price shown, e.g. :batch). " : ""}` +
    `The money goes to whichever provider served the call (the maker's API or a host like Vertex, Bedrock, Fireworks), not always the maker. Model activity covers ~31 days, so history grows from ${fmtDate(T(days[0]))}; price snapshots start 18 Nov 2026, and earlier days use that first snapshot. ${p7.length < 7 ? "the prior-week change appears once 14 full days are stored." : ""}`;
}

/* tokens by company: every openrouter.ai/<author> page chart (openrouter_data/openrouter_companies.py) */
let ORC = null, ORC_PICK = ["OpenAI", "Anthropic", "Google", "xAI", "Meta", "DeepSeek"];
async function loadTokenCompanies() {
  ORC = await api("/api/openrouter-companies");
  if (!ORC.daily.length) { $("#tok-co-sub").textContent += " No data yet - run openrouter_companies.py."; return; }
  ["#tok-co-view", "#tok-co-meas", "#tok-co-scale"].forEach(s => $(s).addEventListener("change", drawTokenCompanies));
  drawTokenCompanies();
}
function drawTokenCompanies() {
  const D = ORC.daily, view_ = $("#tok-co-view").value, share = $("#tok-co-meas").value === "share", log = $("#tok-co-scale").value === "log" && !share;
  const partial = new Set(D.filter(r => r.partial).map(r => r.date));
  // only days most makers cover (Meta alone has Wayback days before the other pages' 90-day window)
  const nCo = {}; D.forEach(r => { nCo[r.date] = (nCo[r.date] || 0) + 1; });
  const days = Object.keys(nCo).filter(d => !partial.has(d) && nCo[d] >= 10).sort(), inDays = new Set(days);
  const by = {}, dayTot = {};
  D.forEach(r => { if (!inDays.has(r.date)) return; (by[r.company] = by[r.company] || {})[r.date] = r.tokens; dayTot[r.date] = (dayTot[r.date] || 0) + r.tokens; });
  const sum = (c, ds) => ds.reduce((a, d) => a + ((by[c] || {})[d] || 0), 0);
  const l7 = ORC.last7, p7 = ORC.prev7, all7 = l7.reduce((a, d) => a + (dayTot[d] || 0), 0);
  const comps = Object.keys(by).sort((a, b) => sum(b, l7) - sum(a, l7));
  // company picker: up to 6 lines (one colour each)
  const pick = $("#tok-co-pick"); pick.replaceChildren(); h("span", {class: "muted"}, pick, "Companies (up to 6): ");
  comps.filter(c => sum(c, l7) > 0).slice(0, 16).forEach(c => {
    const lab = h("label", {style: "margin-right:10px;white-space:nowrap"}, pick);
    const cb = h("input", {type: "checkbox"}, lab); cb.checked = ORC_PICK.includes(c);
    cb.addEventListener("change", () => { ORC_PICK = cb.checked ? [...ORC_PICK, c].slice(-6) : ORC_PICK.filter(x => x !== c); drawTokenCompanies(); });
    lab.appendChild(document.createTextNode(" " + c));
  });
  const sel = ORC_PICK.filter(c => by[c]);
  const COL = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)", "var(--s6)"];
  let S, title;
  if (view_ === "weekly") {
    const wk = {}; days.forEach(d => { const t = T(d), w = t - ((new Date(t).getUTCDay() + 6) % 7) * 864e5; (wk[w] = wk[w] || []).push(d); });
    const weeks = Object.keys(wk).map(Number).sort((a, b) => a - b).filter(w => wk[w].length === 7);
    S = sel.map((c, i) => ({name: c, color: COL[i], points: weeks.map(w => { const v = sum(c, wk[w]), t = wk[w].reduce((a, d) => a + dayTot[d], 0); return {x: w, y: share ? v / t : v}; })}));
    title = x => "Week of " + fmtDate(x);
  } else {
    S = sel.map((c, i) => ({name: c, color: COL[i], points: days.slice(6).map((d, k) => { const w = days.slice(k, k + 7), v = sum(c, w), t = w.reduce((a, x) => a + dayTot[x], 0); return {x: T(d), y: share ? v / t : v / 7}; })}));
    title = x => "7 days to " + fmtDate(x);
  }
  legend("lg-tok-co", S.map(s => ({name: s.name, color: s.color})));
  const yFmt = share ? v => pct(v, v < 0.1 ? 1 : 0) : tok;
  view("c-tok-co", hst => lineChart(hst, S, {height: 340, yFmt, log, yMin: log ? 1e9 : 0, mode: "near", title, aria: "OpenRouter tokens by company"}),
    hst => table(hst, [{label: "Date (UTC)", key: "date"}].concat(sel.map(c => ({label: c, n: 1, get: r => tok((by[c] || {})[r.date] || null)}))).concat([{label: "All makers", n: 1, get: r => tok(dayTot[r.date])}]),
      days.slice().reverse().map(d => ({date: d}))));
  const chg = (a, b) => b ? (a >= b ? "+" : "") + ((a / b - 1) * 100).toFixed(1) + "%" : "new";
  table($("#tok-co-table"), [{label: "Company", key: "c"}, {label: "Last 7 days", n: 1, get: r => tok(r.a)}, {label: "Share", n: 1, get: r => pct(r.a / all7)},
    {label: "Prior 7 days", n: 1, get: r => r.b ? tok(r.b) : "–"}, {label: "Change", n: 1, get: r => chg(r.a, r.b)}, {label: "Biggest model, last 7 days", get: r => r.top}],
    comps.map(c => ({c, a: sum(c, l7), b: sum(c, p7), top: ORC.top_model[c] ? ORC.top_model[c].model + " (" + tok(ORC.top_model[c].tokens) + ")" : "–"})).filter(r => r.a || r.b));
  $("#tok-co-sub").textContent = `Tokens per UTC day for each model maker, from the chart on its OpenRouter page (openrouter.ai/openai, /anthropic, /google, /x-ai, /meta …), pulled daily for all ${comps.length} makers. Meta = Muse (meta) + Llama (meta-llama). ` +
    `Last 7 full days: ${fmtDate(T(l7[0]))} – ${fmtDate(T(l7[l7.length - 1]))}. Each page shows only ~90 days, so the stored history grows from ${fmtDate(T(days[0]))}; the makers together come to 98–99.9% of OpenRouter's weekly total in recent weeks (the rest is delisted makers). The day still in progress is left out.`;
}

/* ================================================================ Lab ARR (OpenAI & Anthropic) */
let AR = null;
const bn = v => v == null || v === "" ? "–" : v >= 1e12 ? "$" + (v / 1e12).toFixed(2) + "T" : v >= 1e9 ? "$" + (v / 1e9).toFixed(v >= 1e11 ? 0 : 1).replace(/\.0$/, "") + "B" : "$" + Math.round(v / 1e6) + "M";
const LAB_COLOR = {OpenAI: ENTITY_COLOR.OpenAI, Anthropic: ENTITY_COLOR.Anthropic};
function drawArr() {
  const isGuide = p => p.kind === "guidance" || (p.kind === "run_rate" && /guidance/i.test(p.source_type || ""));
  const st = AR.stats, host = $("#arr-tiles"); host.replaceChildren();
  ["Anthropic", "OpenAI"].forEach(co => { const s = st[co]; if (!s) return;
    const a = h("div", {class: "tile"}, host); h("div", {class: "t"}, a, `${co} run-rate ARR`); h("div", {class: "v"}, a, bn(s.value));
    const dd = h("div", {class: "d"}, a);
    if (s.yago) { h("span", {class: "up"}, dd, `▲ ${(s.value / s.yago).toFixed(1)}×`); dd.appendChild(document.createTextNode(" vs a year earlier")); }
    h("div", {class: "s"}, a, `${fmtDate(T(s.date))} · ${s.dec25 ? (s.value / s.dec25).toFixed(1) + "× since end-2025 · " : ""}doubling every ~${s.doubling_months ? s.doubling_months.toFixed(1) : "–"} months (last 6 months)`);
    const sp = spark(AR.points.filter(p => p.company === co && p.kind === "run_rate" && !isGuide(p)).map(p => p.value_usd), LAB_COLOR[co]); if (sp) a.appendChild(sp); });
  if (st.ratio) { const a = h("div", {class: "tile"}, host); h("div", {class: "t"}, a, "Anthropic ÷ OpenAI"); h("div", {class: "v"}, a, st.ratio.value.toFixed(2) + "×");
    h("div", {class: "s"}, a, `On ${fmtDate(T(st.ratio.date))} (last date both have data; log-interpolated)` + (AR.crossover ? ` · Anthropic passed OpenAI around ${fmtMonth(T(AR.crossover))}` : "")); }
  if (st.Anthropic && st.OpenAI) { const a = h("div", {class: "tile"}, host); h("div", {class: "t"}, a, "Combined, latest each"); h("div", {class: "v"}, a, bn(st.Anthropic.value + st.OpenAI.value)); h("div", {class: "s"}, a, "Sum of each lab's latest reported run-rate (dates differ)"); }

  const log = $("#arr-scale").value === "log", showX = $("#arr-extrap").checked, showG = $("#arr-guide").checked;
  const S = [];
  ["OpenAI", "Anthropic"].forEach(co => {
    const pts = AR.points.filter(p => p.company === co && p.kind === "run_rate" && !isGuide(p)).sort((a, b) => a.date.localeCompare(b.date));
    const solid = r => !/guidance/i.test(r.source_type) && (/Confident/i.test(r.confidence) || /Company disclosure/i.test(r.source_type));
    S.push({name: co, color: LAB_COLOR[co], points: pts.map(r => ({x: T(r.date), y: r.value_usd, hollow: !solid(r),
      note: [r.label, r.confidence || "no rating", r.source_type, r.report_date ? "reported " + r.report_date : "", r.note].filter(Boolean).join(" · ")}))});
    const ex = AR.points.find(p => p.company === co && p.kind === "extrapolation");
    if (showX && ex && pts.length && pts[pts.length - 1].date < ex.date) S.push({name: co + " year-end extrapolation", short: co + " 2026E", color: LAB_COLOR[co], dash: true, endLabel: false,
      points: [{x: T(pts[pts.length - 1].date), y: pts[pts.length - 1].value_usd}, {x: T(ex.date), y: ex.value_usd, hollow: true, note: ex.note}]});
    // company guidance: a quarter's revenue is shown annualised (× 4) at mid-quarter, i.e. the quarter's average run-rate
    const gd = AR.points.filter(p => p.company === co && isGuide(p)).sort((a, b) => a.date.localeCompare(b.date));
    if (showG && gd.length && pts.length) S.push({name: co + " company guidance", short: co + " guide", color: LAB_COLOR[co], dash: "1 4", endLabel: false,
      points: [{x: T(pts[pts.length - 1].date), y: pts[pts.length - 1].value_usd}].concat(gd.map(g => { const q = /quarter/i.test(g.period_type);
        return {x: q ? T(g.date) - 46 * 864e5 : T(g.date), y: g.value_usd * (q ? 4 : 1), hollow: true,
          note: [g.label, q ? `${bn(g.value_usd)} quarterly revenue × 4 = ${bn(g.value_usd * 4)} average run-rate over the quarter` : "", g.note].filter(Boolean).join(" · ")}; }))});
  });
  // Combined: OpenAI + Anthropic on every date either lab reports, over the span both cover; the other lab's
  // value on that date is log-interpolated between its neighbouring points (same basis as the ratio tile)
  const runs = {}; ["OpenAI", "Anthropic"].forEach(co => { const m = new Map();
    AR.points.filter(p => p.company === co && p.kind === "run_rate" && !isGuide(p)).forEach(p => m.set(T(p.date), p.value_usd));
    runs[co] = [...m].sort((a, b) => a[0] - b[0]); });
  const at = (pts, x) => { const i = pts.findIndex(p => p[0] >= x); if (i < 0) return null; if (pts[i][0] === x) return pts[i][1]; if (i === 0) return null;
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return Math.exp(Math.log(y0) + (Math.log(y1) - Math.log(y0)) * (x - x0) / (x1 - x0)); };
  if (runs.OpenAI.length && runs.Anthropic.length) {
    const lo = Math.max(runs.OpenAI[0][0], runs.Anthropic[0][0]), hi = Math.min(runs.OpenAI.at(-1)[0], runs.Anthropic.at(-1)[0]);
    const xs = [...new Set(runs.OpenAI.concat(runs.Anthropic).map(p => p[0]))].filter(x => x >= lo && x <= hi).sort((a, b) => a - b);
    const cp = xs.map(x => { const o = at(runs.OpenAI, x), a = at(runs.Anthropic, x);
      return {x, y: o + a, note: `OpenAI ${bn(o)} + Anthropic ${bn(a)} (a lab without a figure on this date is log-interpolated)`}; });
    if (cp.length) S.unshift({name: "Combined", color: "var(--ink-2)", points: cp});
    const exO = AR.points.find(p => p.company === "OpenAI" && p.kind === "extrapolation"), exA = AR.points.find(p => p.company === "Anthropic" && p.kind === "extrapolation");
    if (showX && cp.length && exO && exA && exO.date === exA.date && T(exO.date) > cp.at(-1).x) S.unshift({name: "Combined year-end extrapolation", short: "Combined 2026E", color: "var(--ink-2)", dash: true, endLabel: false,
      points: [cp.at(-1), {x: T(exO.date), y: exO.value_usd + exA.value_usd, hollow: true, note: `Sum of the two workbook extrapolations: ${bn(exO.value_usd)} + ${bn(exA.value_usd)}`}]});
  }
  legend("lg-arr", [{name: "OpenAI", color: LAB_COLOR.OpenAI}, {name: "Anthropic", color: LAB_COLOR.Anthropic}].concat(S.some(s => s.name === "Combined") ? [{name: "Combined (OpenAI + Anthropic)", color: "var(--ink-2)"}] : []).concat(showX && S.some(s => /extrapolation/.test(s.name)) ? [{name: "Workbook year-end extrapolation", color: "var(--ink-2)", dash: true}] : [])
    .concat(showG && AR.points.some(isGuide) ? [{name: "Company guidance", color: "var(--ink-2)", dash: true}] : []));
  view("c-arr", hst => lineChart(hst, S, {height: 360, yFmt: bn, log, yMin: log ? 2e7 : 0, mode: "near"}),
    hst => table(hst, [{label: "Date", key: "date"}, {label: "Company", key: "company"}, {label: "Run-rate", key: "value_usd", n: 1, fmt: bn}, {label: "Type", key: "rev_type"}, {label: "Confidence", key: "confidence"}, {label: "Source type", key: "source_type"}, {label: "Reported", key: "report_date"},
      {label: "Source", get: r => r.source1 ? h("a", {href: r.source1, target: "_blank", rel: "noopener noreferrer"}, null, (r.source1.match(/\/\/(?:www\.)?([^/]+)/) || [, "link"])[1]) : (r.note || "–")}, {label: "Quote", get: r => (r.quote || "").slice(0, 220)}],
      AR.points.filter(p => p.kind === "run_rate").sort((a, b) => b.date.localeCompare(a.date))));

  const land = [...AR.landscape].sort((a, b) => b.arr_musd - a.arr_musd).slice(0, 20);
  const lc = n => /^OpenAI/.test(n) ? LAB_COLOR.OpenAI : /^Anthropic/.test(n) ? LAB_COLOR.Anthropic : "var(--neutral-bar)";
  view("c-arr-land", hst => hbar(hst, land.map(r => ({label: r.name, value: r.arr_musd * 1e6, color: lc(r.name), note: `${r.date}` + (r.share !== "" ? ` · ${pct(+r.share)} of listed total` : "") + (r.gross_margin !== "" ? ` · gross margin ${typeof r.gross_margin === "number" ? pct(r.gross_margin, 0) : r.gross_margin}` : "")})), {fmt: bn, valueLabel: "ARR"}),
    hst => table(hst, [{label: "Lab / product", key: "name"}, {label: "As of", key: "date"}, {label: "ARR", key: "arr_musd", n: 1, fmt: v => bn(v * 1e6)}, {label: "Share", key: "share", n: 1, fmt: v => v === "" ? "–" : pct(+v)}, {label: "Gross margin", get: r => r.gross_margin === "" ? "–" : typeof r.gross_margin === "number" ? pct(r.gross_margin, 0) : r.gross_margin}], [...AR.landscape].sort((a, b) => b.arr_musd - a.arr_musd)));

  table($("#arr-other"), [{label: "Date", key: "date"}, {label: "Company", key: "company"}, {label: "Measure", get: r => r.kind === "recognized" ? `Recognised revenue (${(r.period_type || "period").toLowerCase()})` : r.kind === "guidance" ? `Company guidance: ${(r.rev_type || "").toLowerCase()}` : `Segment ARR`}, {label: "Value", key: "value_usd", n: 1, fmt: bn}, {label: "What", get: r => [r.label, r.note].filter(Boolean).join(" · ")}],
    AR.points.filter(p => p.kind === "recognized" || p.kind === "segment" || p.kind === "guidance").sort((a, b) => b.date.localeCompare(a.date)));
  table($("#arr-gw"), [{label: "Date", key: "date"}, {label: "Company", key: "company"}, {label: "Run-rate", key: "value_usd", n: 1, fmt: bn}, {label: "Compute (GW)", key: "compute_gw", n: 1}, {label: "Inference (GW)", key: "inference_gw", n: 1}, {label: "Inference revenue / GW", key: "inference_rev_per_gw_bn", n: 1, fmt: v => v === "" ? "–" : "$" + (+v).toFixed(1) + "B"}],
    AR.points.filter(p => p.compute_gw !== "" && p.kind === "run_rate").sort((a, b) => b.date.localeCompare(a.date)));
}
function renderArrReview() {
  const box = $("#arr-review"), list = $("#arr-review-list"), cands = AR.candidates || [];
  box.hidden = !cands.length; list.replaceChildren();
  cands.forEach(c => {
    const row = h("div", {class: "rv"}, list), hl = h("div", {class: "hl"}, row);
    h("a", {href: c.link, target: "_blank", rel: "noopener noreferrer"}, hl, c.title);
    if (c.new_high) h("span", {class: "tag"}, hl, "▲ new high");
    h("div", {class: "meta"}, row, `${c.source || "news"} · ${c.date} · found ${c.found}`);
    const f = h("div", {class: "fields"}, row), fld = (l, e) => { h("label", null, f, l).appendChild(e); return e; };
    const date = fld("Date of the figure", h("input", {class: "w-date", value: c.date}));
    const co = fld("Company", h("select")); ["Anthropic", "OpenAI"].forEach(x => h("option", {value: x}, co, x)); co.value = c.company;
    const val = fld("Run-rate ($ billion)", h("input", {class: "w-num", value: c.value_usd / 1e9}));
    const conf = fld("Confidence", h("select")); ["Likely", "Confident", "Speculative"].forEach(x => h("option", {value: x}, conf, x));
    const q = fld("Quote / note", h("input", {class: "w-text", value: c.title}));
    const add = h("button", {class: "btn small", type: "button"}, f, "Add"), dis = h("button", {class: "btn small ghost", type: "button"}, f, "Dismiss");
    const act = async action => { add.disabled = dis.disabled = true;
      const r = await fetch(`/api/arr-candidates/${c.id}/${action}`, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({date: date.value, company: co.value, value_bn: val.value, confidence: conf.value, quote: q.value})});
      const j = await r.json(); if (!r.ok) { alert(j.error || "Could not save"); add.disabled = dis.disabled = false; return; }
      AR = await api("/api/arr"); renderArrReview(); drawArr(); META.arr_pending = (AR.candidates || []).length; badge(); };
    add.addEventListener("click", () => act("add")); dis.addEventListener("click", () => act("dismiss"));
  });
}
/* the Research workbook's "ARR Trend Analysis" sheet: key metrics + Q/Q and M/M tables */
function drawArrTrend() {
  const TR = AR.trend || {};
  if (!(TR.quarterly || []).length) { $("#arr-trend-metrics").textContent = "No ARR Trend Analysis sheet imported yet."; return; }
  const bn = v => v == null ? "–" : "$" + (Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2)) + "B";
  const pc = v => v == null ? "–" : (v >= 0 ? "+" : "−") + Math.abs(v * 100).toFixed(v * 100 >= 100 || v * 100 <= -100 ? 0 : 1) + "%";
  const mfmt = (name, v) => v == null || v === "" ? "–" : /\(\$B\)/.test(name) ? bn(+v) : /date|exceeds/i.test(name) ? fmtDate(T(String(v).slice(0, 10))) : /yoy/i.test(name) ? (+v + 1).toFixed(1) + "× (" + pc(+v) + ")" : pc(+v);
  table($("#arr-trend-metrics"), [{label: "Key metric", key: "metric"}, {label: "Anthropic", n: 1, get: r => mfmt(r.metric, r.anthropic)},
    {label: "OpenAI", n: 1, get: r => mfmt(r.metric, r.openai)}, {label: "Combined", n: 1, get: r => mfmt(r.metric, r.combined)}], TR.metrics);
  const freq = $("#arr-tr-freq").value, meas = $("#arr-tr-meas").value, D = TR[freq];
  const qx = r => T(r.date);
  const lab = r => freq === "quarterly" ? r.period : fmtMonth(T(r.date));
  const COL = {anthropic: ENTITY_COLOR.Anthropic, openai: ENTITY_COLOR.OpenAI, combined: "var(--ink-2)"};
  let S, f;
  if (meas === "share") { S = [{name: "Anthropic share of Anthropic + OpenAI ARR", color: COL.anthropic, points: D.map(r => ({x: qx(r), y: r.anthropic_share, note: lab(r)}))}]; f = v => pct(v, 0); }
  else if (meas === "ratio") { S = [{name: "Anthropic ARR ÷ OpenAI ARR", color: COL.anthropic, points: D.map(r => ({x: qx(r), y: r.anthropic_to_openai, note: lab(r)}))}]; f = v => v.toFixed(2) + "×"; }
  else {
    const key = {arr: "_bn", add: "_add_bn", growth: "_growth"}[meas];
    S = [["anthropic", "Anthropic"], ["openai", "OpenAI"]].map(([k, nm]) => ({name: nm, color: COL[k], points: D.map(r => ({x: qx(r), y: r[k + key], note: lab(r)}))}));
    /* combined $ added = Anthropic + OpenAI (the sheet has no combined Δ$ column) */
    const comb = r => meas === "add" ? (r.anthropic_add_bn == null || r.openai_add_bn == null ? null : r.anthropic_add_bn + r.openai_add_bn) : r["combined" + (meas === "arr" ? "_bn" : "_growth")];
    S.push({name: "Combined", color: COL.combined, dash: true, points: D.map(r => ({x: qx(r), y: comb(r), note: lab(r)}))});
    f = meas === "growth" ? (v => pct(v, 0)) : bn;
  }
  legend("lg-arr-trend", S.map(s => ({name: s.name, color: s.color, dash: s.dash})));
  const log = meas === "arr" && $("#arr-scale").value === "log";
  view("c-arr-trend", hst => lineChart(hst, S, {height: 320, yFmt: f, log, yMin: log ? null : meas === "growth" ? null : 0, mode: "cross",
      title: x => { const r = D.find(d => qx(d) === x); return r ? lab(r) : fmtDate(x); }}),
    hst => table(hst, [{label: freq === "quarterly" ? "Quarter" : "Month", get: lab}, {label: "Anthropic", n: 1, get: r => bn(r.anthropic_bn)}, {label: "Δ $", n: 1, get: r => bn(r.anthropic_add_bn)}, {label: "Δ %", n: 1, get: r => pc(r.anthropic_growth)},
      {label: "OpenAI", n: 1, get: r => bn(r.openai_bn)}, {label: "Δ $", n: 1, get: r => bn(r.openai_add_bn)}, {label: "Δ %", n: 1, get: r => pc(r.openai_growth)},
      {label: "Combined", n: 1, get: r => bn(r.combined_bn)}, {label: "Δ $", n: 1, get: r => r.anthropic_add_bn == null || r.openai_add_bn == null ? "–" : bn(r.anthropic_add_bn + r.openai_add_bn)}, {label: "Δ %", n: 1, get: r => pc(r.combined_growth)}, {label: "Anthropic share", n: 1, get: r => pct(r.anthropic_share, 0)},
      {label: "A ÷ O", n: 1, get: r => r.anthropic_to_openai == null ? "–" : r.anthropic_to_openai.toFixed(2) + "×"}], [...D].reverse()));
}
/* net new ARR per month / quarter as stacked bars (Anthropic + OpenAI); periods after the sheet's last data date are faded */
function drawArrNetNew() {
  const TR = AR.trend || {};
  if (!(TR.monthly || []).length) return;
  // stop at the last date both labs have a reported (non-guidance) run-rate: later periods are guidance fill (Nov–Dec 2026)
  const rep = co => AR.points.filter(p => p.company === co && p.kind === "run_rate" && !/guidance/i.test(p.source_type || "")).map(p => p.date).sort().at(-1) || "";
  const cut = [rep("Anthropic"), rep("OpenAI")].sort()[0];
  const freq = $("#arr-nn-freq").value, D = TR[freq].filter(r => (r.anthropic_add_bn != null || r.openai_add_bn != null) && (!cut || r.date <= cut));
  const sb = v => (v < 0 ? "−$" : "$") + (Math.abs(v) >= 10 ? Math.abs(v).toFixed(1) : Math.abs(v).toFixed(2)) + "B";
  const lastRow = (TR.metrics || []).find(m => /latest data date/i.test(m.metric)) || {};
  const last = String(lastRow.anthropic || lastRow.openai || lastRow.combined || "").slice(0, 10);
  const est = r => last && r.date > last;
  const lab = r => freq === "quarterly" ? r.period : fmtMonth(T(r.date));
  const layers = [{name: "Anthropic", color: ENTITY_COLOR.Anthropic, values: D.map(r => r.anthropic_add_bn || 0)},
    {name: "OpenAI", color: ENTITY_COLOR.OpenAI, values: D.map(r => r.openai_add_bn || 0)}];
  const xs = D.map(r => T(r.date)), row = ms => D[xs.indexOf(ms)];
  const scNN = $("#arr-nn-scale").value, logNN = scNN !== "lin";
  // Nasdaq-100 on a right-hand axis: month-end (quarter-end) close, or % change over the same period as the bars
  const ndxMode = $("#arr-nn-ndx").value, NDX = new Map((AR.nasdaq100 || []).map(r => [r.month, +r.close]));
  const mkey = (d, back) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(1); t.setUTCMonth(t.getUTCMonth() - back); return t.toISOString().slice(0, 7); };
  const step = freq === "quarterly" ? 3 : 1;
  const ndxLvl = D.map(r => NDX.get(r.date.slice(0, 7)) ?? null);
  const ndxChg = D.map(r => { const a = NDX.get(r.date.slice(0, 7)), b = NDX.get(mkey(r.date, step)); return a && b ? a / b - 1 : null; });
  const line = ndxMode === "off" || !NDX.size ? null : ndxMode === "level"
    ? {name: "Nasdaq-100 (" + (freq === "quarterly" ? "quarter" : "month") + "-end close, right axis)", color: "var(--ink)", values: ndxLvl, fmt: v => Math.round(v).toLocaleString("en-US")}
    : {name: "Nasdaq-100 % change over the " + (freq === "quarterly" ? "quarter" : "month") + " (right axis)", color: "var(--ink)", values: ndxChg, zero: true, fmt: v => (v >= 0 ? "+" : "−") + Math.abs(v * 100).toFixed(1) + "%"};
  // correlation of the combined net new ARR with the index's % change, reported periods only (faded estimates left out)
  const corr = (a, b) => { const P = a.map((x, i) => [x, b[i]]).filter(([x, y]) => x != null && y != null); const n = P.length; if (n < 4) return null;
    const mx = P.reduce((s, p) => s + p[0], 0) / n, my = P.reduce((s, p) => s + p[1], 0) / n;
    const sxy = P.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0), sxx = P.reduce((s, p) => s + (p[0] - mx) ** 2, 0), syy = P.reduce((s, p) => s + (p[1] - my) ** 2, 0);
    return {r: sxy / Math.sqrt(sxx * syy), n}; };
  const comb = D.map(r => est(r) ? null : (r.anthropic_add_bn || 0) + (r.openai_add_bn || 0));
  const cC = corr(comb, ndxChg), cL = corr(comb, ndxLvl);
  // level r after removing a straight-line time trend from both series (same rows as cL)
  const detr = (a, b) => { const P = a.map((x, i) => [i, x, b[i]]).filter(p => p[1] != null && p[2] != null); if (P.length < 4) return null;
    const fit = k => { const n = P.length, mt = P.reduce((s, p) => s + p[0], 0) / n, my = P.reduce((s, p) => s + p[k], 0) / n;
      const sl = P.reduce((s, p) => s + (p[0] - mt) * (p[k] - my), 0) / P.reduce((s, p) => s + (p[0] - mt) ** 2, 0); return P.map(p => p[k] - my - sl * (p[0] - mt)); };
    const ra = fit(1), rb = fit(2); return corr(ra, rb)?.r ?? null; };
  const cDT = detr(comb, ndxLvl);
  if (line) { const c = ndxMode === "level" ? cL : cC, per = freq === "quarterly" ? "quarters" : "months";
    if (c) line.badge = [`Nasdaq-100 ${ndxMode === "level" ? "close" : "% change"} vs combined net new ARR: r = ${c.r.toFixed(2)} (${c.n} ${per})`,
      ndxMode === "level" ? `Mostly shared up-trend: with a straight-line trend removed from both, r = ${cDT ? cDT.toFixed(2) : "–"}` : `Same-${freq === "quarterly" ? "quarter" : "month"} moves; faded estimates left out`]; }
  legend("lg-arr-nn", [{name: "Anthropic", color: ENTITY_COLOR.Anthropic}, {name: "OpenAI", color: ENTITY_COLOR.OpenAI}].concat(line ? [{name: line.name, color: line.color}] : []));
  $("#arr-nn-corr").textContent = cC ? `Correlation with combined net new ARR (${cC.n} ${freq === "quarterly" ? "quarters" : "months"}, estimates excluded): Nasdaq-100 % change r = ${cC.r.toFixed(2)}; Nasdaq-100 level r = ${cL ? cL.r.toFixed(2) : "–"}. Both series trend up over time, so the level correlation mostly reflects that shared trend.` : "";
  $("#arr-nn-note").textContent = (scNN === "logstack" ? "Log (stacked): bar height = combined total; each lab's part of the bar = its share of that total. " : "") + (last ?`Faded bars come after the sheet's last data date (${fmtDate(T(last))}): they come from the latest run-rate points and company guidance, not from reported months.` : "");
  view("c-arr-nn", hst => (logNN ? logCols : stackCols)(hst, xs, layers, {height: 340, stack: scNN === "logstack", line, yFmt: v => v === 0 ? "0" : Math.abs(v) < 1 ? (v < 0 ? "−$" : "$") + Math.round(Math.abs(v) * 1000) + "M" : sb(v).replace(/\.0+B$/, "B"), xLab: ms => lab(row(ms)), faded: ms => est(row(ms)), aria: "net new ARR by " + (freq === "quarterly" ? "quarter" : "month"),
      tip: ms => { const r = row(ms); return lab(r) + " · combined " + sb((r.anthropic_add_bn || 0) + (r.openai_add_bn || 0)) + (est(r) ? " · estimate/guidance" : ""); }}),
    hst => table(hst, [{label: freq === "quarterly" ? "Quarter" : "Month", get: r => lab(r) + (est(r) ? " (est.)" : "")}, {label: "Anthropic", n: 1, get: r => r.anthropic_add_bn == null ? "–" : sb(r.anthropic_add_bn)},
      {label: "OpenAI", n: 1, get: r => r.openai_add_bn == null ? "–" : sb(r.openai_add_bn)}, {label: "Combined", n: 1, get: r => sb((r.anthropic_add_bn || 0) + (r.openai_add_bn || 0))},
      {label: "Nasdaq-100 close", n: 1, get: r => { const v = ndxLvl[D.indexOf(r)]; return v == null ? "–" : Math.round(v).toLocaleString("en-US"); }},
      {label: "Nasdaq-100 Δ%", n: 1, get: r => { const v = ndxChg[D.indexOf(r)]; return v == null ? "–" : (v >= 0 ? "+" : "−") + Math.abs(v * 100).toFixed(1) + "%"; }}], [...D].reverse()));
}
/* Q/Q and M/M growth trend charts (always visible, from the ARR Trend Analysis sheet) */
function drawArrGrowth() {
  const TR = AR.trend || {};
  if (!(TR.quarterly || []).length) return;
  const COL = {anthropic: ENTITY_COLOR.Anthropic, openai: ENTITY_COLOR.OpenAI, combined: "var(--ink-2)"};
  const pc = v => v == null ? "–" : (v >= 0 ? "+" : "−") + Math.abs(v * 100).toFixed(Math.abs(v) >= 1 ? 0 : 1) + "%";
  const mk = (D, lab, smooth) => [["anthropic", "Anthropic"], ["openai", "OpenAI"], ["combined", "Combined"]].map(([k, nm]) => {
    const raw = D.map(r => r[k + "_growth"]);
    const vals = smooth ? raw.map((v, i) => i >= 2 && raw[i - 2] != null && raw[i - 1] != null && v != null ? (v + raw[i - 1] + raw[i - 2]) / 3 : null) : raw;
    return {name: nm + (smooth ? " (3-month avg)" : ""), short: nm, color: COL[k], dash: k === "combined",
      points: D.map((r, i) => ({x: T(r.date), y: vals[i], note: lab(r) + (smooth && raw[i] != null ? ` · this month ${pc(raw[i])}` : "")}))};
  });
  const tbl = (D, lab, first) => hst => table(hst, [{label: first, get: lab}, {label: "Anthropic", n: 1, get: r => pc(r.anthropic_growth)},
    {label: "OpenAI", n: 1, get: r => pc(r.openai_growth)}, {label: "Combined", n: 1, get: r => pc(r.combined_growth)}], [...D].reverse());
  const Q = TR.quarterly, qlab = r => r.period, SQ = mk(Q, qlab, false);
  legend("lg-arr-qq", SQ.map(s => ({name: s.name, color: s.color, dash: s.dash})));
  view("c-arr-qq", hst => lineChart(hst, SQ, {height: 280, yFmt: v => pct(v, 0), mode: "cross", title: x => (Q.find(r => T(r.date) === x) || {}).period || fmtDate(x)}), tbl(Q, qlab, "Quarter"));
  const M = TR.monthly, mlab = r => fmtMonth(T(r.date)), SM = mk(M, mlab, $("#arr-mm-smooth").value === "ma3");
  legend("lg-arr-mm", SM.map(s => ({name: s.name, color: s.color, dash: s.dash})));
  view("c-arr-mm", hst => lineChart(hst, SM, {height: 280, yFmt: v => pct(v, 0), mode: "cross", title: x => fmtMonth(x)}), tbl(M, mlab, "Month"));
}
/* application-layer ARR milestones (ai-lab-arr/arr_app_points.csv, hand-curated with a source per row) */
const APP_GROUPS = ["Coding & app builders", "Enterprise agents & search", "Vertical (legal, medical, property)", "Consumer, voice & media", "Public-company AI products"];
const APP_COL = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)", "var(--s6)"];
function appSeries() {
  const by = {};
  (AR.apps || []).forEach(r => { const c = by[r.company] = by[r.company] || {name: r.company, group: r.group, pts: [], guide: []}; (r.basis === "guidance" ? c.guide : c.pts).push(r); });
  Object.values(by).forEach(c => { c.pts.sort((a, b) => a.date.localeCompare(b.date)); c.guide.sort((a, b) => a.date.localeCompare(b.date)); c.last = c.pts[c.pts.length - 1]; });
  Object.keys(by).forEach(k => { if (!by[k].pts.length) delete by[k]; });
  return Object.values(by).sort((a, b) => b.last.arr_musd - a.last.arr_musd);
}
/* geometric interpolation between milestones; null before the first; after the last: held flat (flag) */
function appAt(c, ms) {
  const P = c.pts.map(p => [T(p.date), p.arr_musd * 1e6]);
  if (ms < P[0][0]) return null;
  if (ms >= P[P.length - 1][0]) return {v: P[P.length - 1][1], flat: ms > P[P.length - 1][0]};
  for (let i = 1; i < P.length; i++) if (ms <= P[i][0]) { const [x0, y0] = P[i - 1], [x1, y1] = P[i]; return {v: y0 * (y1 / y0) ** ((ms - x0) / (x1 - x0)), flat: false}; }
}
function drawArrApps() {
  const all = appSeries(); if (!all.length) return;
  const sel = $("#arr-app-grp");
  if (!sel.options.length) { h("option", {value: "top"}, sel, "Top 6 by latest ARR"); APP_GROUPS.filter(g => all.some(c => c.group === g)).forEach(g => h("option", {value: g}, sel, g)); h("option", {value: "all"}, sel, "All (no colours)"); }
  const g = sel.value, cos = g === "top" ? all.slice(0, 6) : g === "all" ? all : all.filter(c => c.group === g);
  const log = $("#arr-app-scale").value === "log";
  const showG = $("#arr-app-guide").checked;
  const S = cos.map((c, i) => ({name: c.name, color: g === "all" ? "var(--ink-2)" : APP_COL[i % APP_COL.length], endLabel: g !== "all",
    points: c.pts.map(p => ({x: T(p.date), y: p.arr_musd * 1e6, hollow: p.basis === "derived",
      note: [p.qualifier, p.basis === "derived" ? p.note : "", p.source_name].filter(Boolean).join(" · ")}))}));
  if (showG) cos.forEach((c, i) => { if (!c.guide.length) return; const col = S[i].color;
    S.push({name: c.name + " guidance", short: c.name + " guide", color: col, dash: "1 4", endLabel: g !== "all",
      points: [{x: T(c.last.date), y: c.last.arr_musd * 1e6}].concat(c.guide.map(p => ({x: T(p.date), y: p.arr_musd * 1e6, hollow: true,
        note: [p.qualifier, p.source_name, p.publish_date ? "stated " + p.publish_date : ""].filter(Boolean).join(" · ")})))}); });
  legend("lg-arr-apps", g === "all" ? [] : S.filter(s => !s.dash).map(s => ({name: s.name, color: s.color})).concat(S.some(s => s.dash) ? [{name: "Official guidance", color: "var(--ink-2)", dash: true}] : []));
  const src = r => r.url ? h("a", {href: r.url, target: "_blank", rel: "noopener noreferrer"}, null, r.source_name || (r.url.match(/\/\/(?:www\.)?([^/]+)/) || [, "link"])[1]) : (r.source_name || "–");
  view("c-arr-apps", hst => lineChart(hst, S, {height: 380, yFmt: bn, log, yMin: log ? undefined : 0, mode: "near", xFmt: x => fmtMonth(x)}),
    hst => table(hst, [{label: "Date", key: "date"}, {label: "Company", key: "company"}, {label: "Group", key: "group"}, {label: "ARR", key: "arr_musd", n: 1, fmt: v => bn(v * 1e6)},
      {label: "Basis", get: r => r.basis === "derived" ? "Derived: " + r.note : r.basis === "guidance" ? r.qualifier || "Guidance" : r.qualifier || "Reported"}, {label: "Source", get: src}, {label: "Published", key: "publish_date"}, {label: "Quote", get: r => r.quote || "–"}],
      cos.flatMap(c => c.pts.concat(showG ? c.guide : [])).sort((a, b) => a.company.localeCompare(b.company) || b.date.localeCompare(a.date))));
  // latest + growth (y/y from interpolation, when the series reaches back a year)
  table($("#arr-apps-sum"), [{label: "Company", key: "name"}, {label: "Group", key: "group"}, {label: "Latest", get: c => bn(c.last.arr_musd * 1e6), n: 1}, {label: "As of", get: c => c.last.date},
    {label: "First milestone", get: c => `${bn(c.pts[0].arr_musd * 1e6)} (${fmtMonth(T(c.pts[0].date))})`}, {label: "Milestones", get: c => c.pts.length, n: 1},
    {label: "×  vs a year earlier", n: 1, get: c => { const a = appAt(c, T(c.last.date) - 365 * 864e5); return a ? (c.last.arr_musd * 1e6 / a.v).toFixed(1) + "×" : "–"; }},
    {label: "Official guidance", get: c => c.guide.length ? c.guide.map(p => `${bn(p.arr_musd * 1e6)} by ${fmtMonth(T(p.date))}`).join("; ") : "–"},
    {label: "Doubling (months, last 12m)", n: 1, get: c => { const a = appAt(c, T(c.last.date) - 365 * 864e5); const r = a ? c.last.arr_musd * 1e6 / a.v : null; return r && r > 1 ? (12 * Math.log(2) / Math.log(r)).toFixed(1) : "–"; }}],
    cos);
  // quarter-end total, stacked by group, with the held-flat part split out
  const first = Math.min(...all.map(c => T(c.pts[0].date))), lastD = new Date(Math.max(...all.map(c => T(c.last.date))));
  /* completed quarters only, up to the latest milestone */
  const qs = []; for (let y = new Date(first).getUTCFullYear(); y <= lastD.getUTCFullYear(); y++) for (const m of [3, 6, 9, 12]) { const ms = Date.UTC(y, m, 0); if (ms >= first && ms <= +lastD && ms <= Date.now()) qs.push(ms); }
  const groups = APP_GROUPS.filter(gg => all.some(c => c.group === gg));
  const layers = groups.map((gg, i) => ({name: gg, color: APP_COL[i], values: qs.map(q => all.filter(c => c.group === gg).reduce((a, c) => { const r = appAt(c, q); return a + (r && !r.flat ? r.v : 0); }, 0))}));
  layers.push({name: "Held flat since latest milestone", color: "var(--neutral-bar)", values: qs.map(q => all.reduce((a, c) => { const r = appAt(c, q); return a + (r && r.flat ? r.v : 0); }, 0))});
  const ql = ms => { const d = new Date(ms); return "Q" + (d.getUTCMonth() / 3 + 1 | 0) + " '" + String(d.getUTCFullYear()).slice(2); };
  legend("lg-arr-apps-q", layers.map(L => ({name: L.name, color: L.color, kind: "dot"})));
  view("c-arr-apps-q", hst => stackCols(hst, qs, layers, {height: 320, yFmt: bn, xLab: ql, tip: ms => ql(ms) + " · total " + bn(layers.reduce((a, L) => a + L.values[qs.indexOf(ms)], 0)), aria: "application-layer ARR by quarter"}),
    hst => table(hst, [{label: "Quarter end", get: r => ql(r.q)}].concat(layers.map((L, i) => ({label: L.name, n: 1, get: r => bn(L.values[r.i]) }))).concat([{label: "Total", n: 1, get: r => bn(layers.reduce((a, L) => a + L.values[r.i], 0))}, {label: "Companies with data", n: 1, get: r => all.filter(c => appAt(c, r.q)).length}]),
      qs.map((q, i) => ({q, i})).reverse()));
}
async function loadArr() {
  AR = await api("/api/arr");
  if (!AR.points.length) { $("#arr-tiles").textContent = "No ARR data yet - run ai-lab-arr/arr_update.py."; return; }
  ["#arr-scale", "#arr-extrap", "#arr-guide"].forEach(s => $(s).addEventListener("change", drawArr));
  ["#arr-tr-freq", "#arr-tr-meas", "#arr-scale"].forEach(s => $(s).addEventListener("change", drawArrTrend));
  $("#arr-mm-smooth").addEventListener("change", drawArrGrowth);
  ["#arr-nn-freq", "#arr-nn-scale", "#arr-nn-ndx"].forEach(s => $(s).addEventListener("change", drawArrNetNew));
  ["#arr-app-grp", "#arr-app-scale", "#arr-app-guide"].forEach(s => $(s).addEventListener("change", drawArrApps));
  renderArrReview(); drawArr(); drawArrTrend(); drawArrNetNew(); drawArrGrowth(); drawArrApps();
}

/* ================================================================ GPU prices (Silicon Data) */
let SD = null;
const usd = v => v == null ? "–" : "$" + v.toFixed(2);
const GPU_HYP = [["H100-HYP", "var(--s1)"], ["B200-HYP", "var(--s2)"], ["A100-HYP", "var(--s3)"]];
const GPU_ORDER = [["SDH100RT", "var(--s1)"], ["SDB200RT", "var(--s2)"], ["SDA100RT", "var(--s3)"], ["H200", "var(--s4)"], ["B300", "var(--s5)"], ["MI300X", "var(--s6)"]];
const chgPct = (a, b) => a == null || b == null || !b ? null : a / b - 1;
/* Overview: actual LLM token cost (left axis) and B200 rental (right axis) on one chart */
function ovTokenB200(sd) {
  const tk = sd.series.SDLLMTK, b2 = sd.series.SDB200RT;
  if (!tk || !b2) return;
  const t0 = tk.points[0][0], bp = b2.points.filter(p => p[0] >= t0);
  const S = [{name: "LLM Token Expenditure Index ($ per M tokens, left)", short: "Token cost", color: "var(--s1)", points: tk.points.map(p => ({x: T(p[0]), y: p[1]}))},
    {name: "B200 rental, neo-cloud ($ per GPU-hour, right)", short: "B200 rental", color: "var(--s2)", axis: 2, points: bp.map(p => ({x: T(p[0]), y: p[1]}))}];
  legend("lg-ov-token", S.map(s => ({name: s.name, color: s.color})));
  view("c-ov-token", hst => lineChart(hst, S, {height: 300, yMin: 0, yFmt: v => "$" + v.toFixed(2), leftColor: "var(--s1)",
      right: {yMin: 0, yFmt: v => "$" + v.toFixed(2), color: "var(--s2)"}, endLabels: false, mode: "cross", title: x => fmtDate(x)}),
    hst => { const bm = Object.fromEntries(bp.map(p => [p[0], p[1]])); const dates = [...new Set(tk.points.concat(bp).map(p => p[0]))].sort().reverse();
      const tm = Object.fromEntries(tk.points.map(p => [p[0], p[1]]));
      table(hst, [{label: "Date", get: r => r}, {label: "Token index ($/M)", n: 1, get: r => usd(tm[r])}, {label: "B200 ($/GPU-hr)", n: 1, get: r => usd(bm[r])}], dates); });
}
/* LLM token cost vs B200 rental, both rebased to 100 at the token index start (GPU tab + Overview) */
function tokenVsB200(sd, id) {
  const tk = sd.series.SDLLMTK, b2 = sd.series.SDB200RT;
  if (tk && b2) {
    const t0 = tk.points[0][0], base = s => (s.points.find(p => p[0] >= t0) || s.points[0])[1];
    const tb = base(tk), bb = base(b2);
    const S2 = [{name: "LLM Token Expenditure Index", short: "Token cost", color: "var(--s1)", points: tk.points.map(p => ({x: T(p[0]), y: p[1] / tb * 100, note: `$${p[1].toFixed(2)} per M tokens`}))},
      {name: "B200 rental (neo-cloud)", short: "B200 rental", color: "var(--s2)", points: b2.points.filter(p => p[0] >= t0).map(p => ({x: T(p[0]), y: p[1] / bb * 100, note: `$${p[1].toFixed(2)} per GPU-hour`}))}];
    legend("lg-" + id, S2.map(s => ({name: s.name, color: s.color})));
    view("c-" + id, hst => lineChart(hst, S2, {height: 280, yFmt: v => v.toFixed(0), mode: "cross", title: x => fmtDate(x)}),
      hst => { const bm = Object.fromEntries(b2.points.map(p => [p[0], p[1]])); table(hst, [{label: "Date", key: 0}, {label: "Token index ($/M)", n: 1, get: r => usd(r[1])}, {label: "Token, rebased", n: 1, get: r => (r[1] / tb * 100).toFixed(1)}, {label: "B200 ($/hr)", n: 1, get: r => usd(bm[r[0]])}, {label: "B200, rebased", n: 1, get: r => bm[r[0]] ? (bm[r[0]] / bb * 100).toFixed(1) : "–"}], [...tk.points].reverse()); });
  }
}
function drawGpu() {
  const L = Object.fromEntries(SD.latest.map(r => [r.index, r]));
  const host = $("#gpu-tiles"); host.replaceChildren();
  const tile = (r, extra) => {
    const a = h("div", {class: "tile"}, host);
    h("div", {class: "t"}, a, r.unit.startsWith("USD / GPU") ? `${r.label} rental, ${r.segment.toLowerCase()}` : r.label);
    h("div", {class: "v"}, a, r.unit.startsWith("USD / GPU") ? usd(r.value) + "/hr" : usd(r.value));
    const g = chgPct(r.value, r.d7);
    if (g != null) { const dd = h("div", {class: "d"}, a); h("span", {class: g >= 0 ? "up" : "down"}, dd, (g >= 0 ? "▲ " : "▼ ") + (Math.abs(g) * 100).toFixed(1) + "%"); dd.appendChild(document.createTextNode(" vs a week earlier" + (r.ytd_base ? ` · ${((r.value / r.ytd_base - 1) * 100).toFixed(0)}% YTD` : ""))); }
    h("div", {class: "s"}, a, `${fmtDate(T(r.date))} · ${r.unit}` + (extra || ""));
    const sp = spark(SD.series[r.index].points.slice(-90).map(p => p[1]), "var(--s1)"); if (sp) a.appendChild(sp);
  };
  ["SDH100RT", "H100-HYP", "SDB200RT", "SDA100RT", "SDLLMTK", "LLM-OPEN", "LLM-PROP", "GDDR6"].forEach(k => L[k] && tile(L[k], L[k].rev_per_gw_bn ? ` · ≈ $${L[k].rev_per_gw_bn.toFixed(1)}B / GW / yr` : ""));

  const days = +$("#gpu-range").value, end = Math.max(...SD.latest.map(r => T(r.date))), start = days ? end - days * 864e5 : null;
  const seg = $("#gpu-seg").value;  // neo | hyp | both
  const mkS = (k, col, hypS) => ({name: SD.series[k].label + (seg === "both" ? (hypS ? " hyperscaler" : " neo-cloud") : ""), color: col, dash: hypS && seg === "both",
    points: SD.series[k].points.filter(p => !start || T(p[0]) >= start).map(p => ({x: T(p[0]), y: p[1], note: p[2] === "site" ? "from silicondata.com" : null}))});
  const S = [].concat(seg === "hyp" ? [] : GPU_ORDER.filter(([k]) => SD.series[k]).map(([k, col]) => mkS(k, col, false)),
    seg === "neo" ? [] : GPU_HYP.filter(([k]) => SD.series[k]).map(([k, col]) => mkS(k, col, true)))
    .filter(s => s.points.length);
  $("#gpu-price-title").textContent = "GPU rental price indices, " + {neo: "neo-cloud", hyp: "hyperscaler", both: "neo-cloud vs hyperscaler"}[seg];
  legend("lg-gpu-price", S.map(s => ({name: s.name, color: s.color, dash: s.dash})));
  view("c-gpu-price", hst => lineChart(hst, S, {height: 340, yFmt: v => "$" + v.toFixed(2), yMin: 0, mode: "cross", title: x => fmtDate(x)}),
    hst => { const dates = [...new Set(S.flatMap(s => s.points.map(p => p.x)))].sort((a, b) => b - a);
      const look = Object.fromEntries(S.map(s => [s.name, Object.fromEntries(s.points.map(p => [p.x, p.y]))]));
      table(hst, [{label: "Date", get: r => new Date(r).toISOString().slice(0, 10)}].concat(S.map(s => ({label: s.name, n: 1, get: r => usd(look[s.name][r])}))), dates); });

  tokenVsB200(SD, "gpu-token");

  // any other series (token family, RAM, ...) as a simple dated line chart with a table toggle
  const simple = (id, keys, fmt, unitNote, yMin = 0) => {
    const S = keys.filter(([k]) => SD.series[k]).map(([k, col, name]) => ({name: name || SD.series[k].label, color: col,
      points: SD.series[k].points.map(p => ({x: T(p[0]), y: p[1], note: unitNote}))}));
    if (!S.length) return;
    legend("lg-" + id, S.map(s => ({name: s.name, color: s.color})));
    view("c-" + id, hst => lineChart(hst, S, {height: 280, yFmt: fmt, yMin, mode: "cross", title: x => fmtDate(x)}),
      hst => { const dates = [...new Set(S.flatMap(s => s.points.map(p => p.x)))].sort((a, b) => b - a);
        const look = Object.fromEntries(S.map(s => [s.name, Object.fromEntries(s.points.map(p => [p.x, p.y]))]));
        table(hst, [{label: "Date", get: r => new Date(r).toISOString().slice(0, 10)}].concat(S.map(s => ({label: s.name, n: 1, get: r => look[s.name][r] == null ? "–" : fmt(look[s.name][r])}))), dates); });
  };
  simple("gpu-llm", [["LLM-PROP", "var(--s2)", "Proprietary"], ["SDLLMTK", "var(--s1)", "Blended (SDLLMTK)"], ["LLM-OPEN", "var(--s3)", "Open"]], v => "$" + v.toFixed(2), "USD per M tokens");
  if (SD.series.GDDR6) simple("gpu-ram", [["GDDR6", "var(--s4)"]], v => "$" + v.toFixed(2), "USD per GB", Math.floor(Math.min(...SD.series.GDDR6.points.map(p => p[1])) * 0.9));

  const hyp = [], HS = [];
  [["H100-HYP", "SDH100RT", "var(--s1)"], ["A100-HYP", "SDA100RT", "var(--s3)"], ["B200-HYP", "SDB200RT", "var(--s2)"]].forEach(([hk, nk, col]) => {
    if (!SD.series[hk]) return;
    const neo = Object.fromEntries((SD.series[nk]?.points || []).map(p => [p[0], p[1]]));
    SD.series[hk].points.forEach(p => hyp.push({gpu: SD.series[hk].label, date: p[0], hyp: p[1], neo: neo[p[0]] ?? null}));
    const pts = SD.series[hk].points.filter(p => neo[p[0]]).map(p => ({x: T(p[0]), y: p[1] / neo[p[0]], note: `$${p[1].toFixed(2)} vs $${neo[p[0]].toFixed(2)} neo-cloud`}));
    if (pts.length > 1) HS.push({name: SD.series[hk].label, color: col, points: pts});
  });
  hyp.sort((a, b) => b.date.localeCompare(a.date) || a.gpu.localeCompare(b.gpu));
  legend("lg-gpu-hyp", HS.map(s => ({name: s.name, color: s.color})));
  view("c-gpu-hyp", hst => lineChart(hst, HS, {height: 280, yFmt: v => v.toFixed(1) + "×", yMin: 1, mode: "cross", title: x => fmtDate(x)}),
    hst => table(hst, [{label: "Date", key: "date"}, {label: "GPU", key: "gpu"}, {label: "Hyperscaler", key: "hyp", n: 1, fmt: usd}, {label: "Neo-cloud", key: "neo", n: 1, fmt: usd}, {label: "Premium", n: 1, get: r => r.neo ? (r.hyp / r.neo).toFixed(2) + "×" : "–"}], hyp));

  const order = ["SDH100RT", "SDB200RT", "SDA100RT", "H200", "B300", "MI300X", "H100-HYP", "A100-HYP", "B200-HYP", "SDLLMTK", "LLM-OPEN", "LLM-PROP", "GDDR6"];
  const rows = order.concat(SD.latest.map(r => r.index).filter(k => !order.includes(k))).map(k => L[k]).filter(Boolean);
  const pc = v => v == null ? "–" : (v >= 0 ? "+" : "−") + Math.abs(v * 100).toFixed(1) + "%";
  table($("#gpu-latest"), [{label: "Index", get: r => r.label + (r.unit.startsWith("USD / GPU") ? ` (${r.segment})` : "")}, {label: "Ticker", get: r => /^SD/.test(r.index) ? r.index : "–"}, {label: "Latest", n: 1, get: r => usd(r.value)}, {label: "Unit", key: "unit"}, {label: "As of", key: "date"},
    {label: "7 days", n: 1, get: r => pc(chgPct(r.value, r.d7))}, {label: "30 days", n: 1, get: r => pc(chgPct(r.value, r.d30))}, {label: "1 year", n: 1, get: r => pc(chgPct(r.value, r.d365))}, {label: "YTD", n: 1, get: r => pc(chgPct(r.value, r.ytd_base))},
    {label: "Implied revenue / GW / yr", n: 1, get: r => r.rev_per_gw_bn ? "$" + r.rev_per_gw_bn.toFixed(1) + "B" : "–"}, {label: "Since", key: "first"}], rows);
  const ck = $("#gpu-checks"); ck.replaceChildren();
  if (SD.checks.length) { h("h3", null, ck, "Data checks flagged (a site value or its stated change disagrees with our stored history)"); const box = h("div", {class: "tblwrap"}, ck);
    table(box, [{label: "Checked", key: "checked"}, {label: "Index", key: "index"}, {label: "Date", key: "date"}, {label: "Issue", key: "issue"}], SD.checks); }
}
async function loadGpu() {
  SD = await api("/api/silicon");
  if (!SD.latest.length) { $("#gpu-tiles").textContent = "No Silicon Data yet - run silicon-data/silicon_update.py."; return; }
  $("#gpu-range").addEventListener("change", drawGpu);
  $("#gpu-seg").addEventListener("change", drawGpu);
  drawGpu();
}

/* ================================================================ Ramp AI Index (business tokens) */
let RP = null;
const RP_COL = {Anthropic: "var(--s4)", OpenAI: "var(--s1)", Google: "var(--s2)", xAI: "var(--s3)", "Other makers": "var(--s5)"};
const tokN = v => v == null ? "–" : v >= 1e12 ? (v / 1e12).toFixed(v >= 1e13 ? 1 : 2) + "T" : v >= 1e9 ? (v / 1e9).toFixed(v >= 1e10 ? 0 : 1) + "B" : v >= 1e6 ? (v / 1e6).toFixed(0) + "M" : Math.round(v).toLocaleString();
const usdN = v => v == null ? "–" : v >= 1e6 ? "$" + (v / 1e6).toFixed(v >= 1e7 ? 1 : 2) + "M" : v >= 1e3 ? "$" + (v / 1e3).toFixed(0) + "K" : "$" + v.toFixed(0);
const perM = v => v == null ? "–" : "$" + (v >= 10 ? v.toFixed(1) : v.toFixed(2));
const sum = a => a.reduce((x, y) => x + y, 0);
function drawRamp() {
  const W = RP.weeks, n = W.length, V = RP.by.token_volume, S = RP.by.token_spend;
  const totV = W.map((_, i) => sum(RP.makers.map(m => V[m][i]))), totS = W.map((_, i) => sum(RP.makers.map(m => S[m][i])));
  const host = $("#rp-tiles"); host.replaceChildren();
  const tile = (title, val, now, before, sub, series, upGood = true) => {
    const a = h("div", {class: "tile"}, host); h("div", {class: "t"}, a, title); h("div", {class: "v"}, a, val);
    if (before) { const g = now / before - 1, dd = h("div", {class: "d"}, a); h("span", {class: (g >= 0) === upGood ? "up" : "down"}, dd, (g >= 0 ? "▲ " : "▼ ") + (Math.abs(g) * 100).toFixed(1) + "%"); dd.appendChild(document.createTextNode(" vs 4 weeks earlier")); }
    h("div", {class: "s"}, a, sub); const sp = spark(series.slice(-26), "var(--s1)"); if (sp) a.appendChild(sp);
  };
  const wk = `Week ending ${wkEnd(T(W[n - 1]))}`;
  tile("Tokens per week", tokN(totV[n - 1]), totV[n - 1], totV[n - 5], wk, totV);
  tile("Token spend per week", usdN(totS[n - 1]), totS[n - 1], totS[n - 5], wk, totS);
  const bl = W.map((_, i) => totV[i] ? totS[i] / totV[i] * 1e6 : null);
  tile("Blended price paid", perM(bl[n - 1]) + " / M", bl[n - 1], bl[n - 5], wk + " · spend ÷ tokens", bl, false);
  const sh = W.map((_, i) => totV[i] ? V.Anthropic[i] / totV[i] : null);
  {
    const a = h("div", {class: "tile"}, host); h("div", {class: "t"}, a, "Anthropic share of tokens"); h("div", {class: "v"}, a, pct(sh[n - 1]));
    const dd = h("div", {class: "d"}, a), dl = (sh[n - 1] - sh[n - 5]) * 100;
    h("span", {class: dl >= 0 ? "up" : "down"}, dd, (dl >= 0 ? "▲ " : "▼ ") + pp(dl));
    dd.appendChild(document.createTextNode(` vs 4 weeks earlier · OpenAI ${pct(V.OpenAI[n - 1] / totV[n - 1])}`));
    h("div", {class: "s"}, a, wk); const sp = spark(sh.slice(-26), "var(--s1)"); if (sp) a.appendChild(sp);
  }

  // main chart: volume / spend / blended price by maker, levels or shares
  const metric = $("#rp-metric").value, share = $("#rp-mode").value === "share" && metric !== "price";
  const rg = +$("#rp-range").value, i0 = rg ? Math.max(0, n - rg) : 0;
  $("#rp-mode").disabled = metric === "price";
  const src = metric === "token_spend" ? S : V, tot = metric === "token_spend" ? totS : totV;
  const val = (m, i) => metric === "price" ? (V[m][i] > 0 && S[m][i] > 0 ? S[m][i] / V[m][i] * 1e6 : null)  /* weeks with tokens but no billed spend: no price */ : share ? src[m][i] / tot[i] : (src[m][i] || null);
  const fmt = metric === "price" ? perM : share ? (v => pct(v, v < 0.1 ? 1 : 0)) : metric === "token_spend" ? usdN : tokN;
  const series = RP.makers.map(m => ({name: m, color: RP_COL[m], markers: false, points: W.slice(i0).map((w, k) => ({x: T(w), y: val(m, i0 + k)}))}));
  if (!share) series.unshift({name: metric === "price" ? "All makers (blended)" : "Total", short: metric === "price" ? "Blended" : "Total", color: "var(--ink)", markers: false,
    points: W.slice(i0).map((w, k) => ({x: T(w), y: metric === "price" ? bl[i0 + k] : tot[i0 + k]}))});
  $("#rp-main-title").textContent = (metric === "price" ? "Blended price paid per million tokens" : (share ? "Share of weekly " : "Weekly ") + (metric === "token_spend" ? "token spend" : "token volume")) + " by model maker";
  legend("lg-rp-main", series.map(s => ({name: s.name, color: s.color})));
  const log = $("#rp-scale").value === "log" && !share;
  view("c-rp-main", hst => lineChart(hst, series, {height: 360, yFmt: fmt, log, yMin: share ? 0 : null, yMax: share ? 1 : null, mode: "cross", title: x => "Week ending " + wkEnd(x)}),
    hst => table(hst, [{label: "Week ending", get: k => wkEndIso(W[k])}].concat(series.map(s => ({label: s.name, n: 1, get: k => fmt(s.points[k - i0].y)}))), W.map((_, k) => k).slice(i0).reverse()));

  drawRampModels();

  // price paid by token type (trailing 7 days)
  const P = RP.prices[$("#rp-px-maker").value] || [];
  const PC = [["Output", 2, "var(--s2)"], ["Uncached input", 3, "var(--s1)"], ["Blended (all tokens)", 1, "var(--ink)"], ["Cached input", 4, "var(--s3)"]];
  const PS = PC.map(([nm, j, col]) => ({name: nm, color: col, markers: false, points: P.map(r => ({x: T(r[0]), y: r[j]}))}));
  legend("lg-rp-px", PS.map(s => ({name: s.name, color: s.color})));
  view("c-rp-px", hst => lineChart(hst, PS, {height: 300, yFmt: perM, log: true, mode: "cross", title: x => "7 days to " + fmtDate(x)}),
    hst => table(hst, [{label: "7 days to", key: 0}].concat(PC.map(([nm, j]) => ({label: nm, n: 1, get: r => perM(r[j])}))), [...P].reverse()));
  const CS = Object.keys(RP.prices).map(m => ({name: m, color: RP_COL[m] || "var(--s5)", markers: false, points: RP.prices[m].map(r => ({x: T(r[0]), y: r[5]}))}));
  legend("lg-rp-cache", CS.map(s => ({name: s.name, color: s.color})));
  view("c-rp-cache", hst => lineChart(hst, CS, {height: 300, yFmt: v => pct(v, 0), yMin: 0, yMax: 1, mode: "cross", title: x => "7 days to " + fmtDate(x)}),
    hst => {
      const d = [...new Set(CS.flatMap(s => s.points.map(p => p.x)))].sort((a, b) => b - a), L = Object.fromEntries(CS.map(s => [s.name, Object.fromEntries(s.points.map(p => [p.x, p.y]))]));
      table(hst, [{label: "7 days to", get: x => new Date(x).toISOString().slice(0, 10)}].concat(CS.map(s => ({label: s.name, n: 1, get: x => pct(L[s.name][x])}))), d);
    });

  // top models in the latest week
  const top = RP.top.slice(0, 20), tv = totV[n - 1], tvPrior = totV[n - 5];
  $("#rp-top-title").textContent = `Top ${top.length} of ${RP.n_models} models by tokens, week ending ${wkEnd(T(RP.last))}`;
  $("#rp-top-sub").textContent = `Bar = share of the week's tokens. Tick = the same model's share four weeks earlier (week ending ${wkEnd(T(RP.prior))}). Colour = model maker.`;
  const grp = m => RP_COL[m] ? m : "Other makers";
  legend("lg-rp-top", RP.makers.filter(m => top.some(r => grp(r.maker) === m)).map(m => ({name: m, color: RP_COL[m], kind: "dot"})));
  const ppm = r => r.spend && r.tokens ? r.spend / r.tokens * 1e6 : null;
  const rows = top.map(r => ({key: r.model, label: r.label, value: r.tokens / tv, tick: r.tokens_4w ? r.tokens_4w / tvPrior : null, color: RP_COL[grp(r.maker)],
    note: `${r.maker} · ${tokN(r.tokens)} tokens · ${usdN(r.spend)} · ${perM(ppm(r))} per M`}));
  view("c-rp-top", hst => hbar(hst, rows, {fmt: v => pct(v, v < 0.01 ? 2 : 1), tickLabel: "4 weeks earlier", valueLabel: "share of tokens"}),
    hst => table(hst, [{label: "Model", key: "label"}, {label: "Maker", key: "maker"}, {label: "Tokens", n: 1, get: r => tokN(r.tokens)}, {label: "Share", n: 1, get: r => pct(r.tokens / tv, 2)},
      {label: "Spend", n: 1, get: r => usdN(r.spend)}, {label: "$ / M tokens", n: 1, get: r => perM(ppm(r))},
      {label: "Tokens vs 4 wks", n: 1, get: r => r.tokens_4w ? ((r.tokens / r.tokens_4w - 1) * 100).toFixed(0) + "%" : "new"}], RP.top));
}
/* model-level share over time: top N models in the shown range (ranked on its last 4 weeks), the rest as one layer */
function drawRampModels() {
  const W = RP.weeks, n = W.length, M = RP.models || [];
  if (!M.length) return;
  const met = $("#rp-mm-metric").value, N = +$("#rp-mm-n").value, rg = +$("#rp-mm-range").value, i0 = rg ? Math.max(0, n - rg) : 0;
  const idx = W.map((_, i) => i).slice(i0);  // API sends each model's weekly share in %
  const sh = m => idx.map(i => m[met][i]);
  // the 6 biggest models in the latest week, then the highest peak weekly share in the range (so earlier leaders stay visible)
  const peak = m => Math.max(...idx.map(i => m[met][i])), last = m => m[met][n - 1];
  const byLast = [...M].sort((a, b) => last(b) - last(a)), pick = byLast.slice(0, Math.min(6, N));
  [...M].sort((a, b) => peak(b) - peak(a)).forEach(m => { if (pick.length < N && !pick.includes(m)) pick.push(m); });
  pick.sort((a, b) => last(b) - last(a) || peak(b) - peak(a));
  // maker hue, shades spread evenly from darker to lighter across that maker's models
  const mk = m => RP_COL[m.maker] ? m.maker : "Other makers", cnt = {}, seen = {};
  pick.forEach(m => cnt[mk(m)] = (cnt[mk(m)] || 0) + 1);
  const shade = m => { const g = mk(m), j = seen[g] = (seen[g] ?? -1) + 1, c = cnt[g], t = c === 1 ? 0 : -0.45 + 0.95 * j / (c - 1);
    return Math.abs(t) < 0.03 ? RP_COL[g] : `color-mix(in oklab, ${RP_COL[g]} ${Math.round((1 - Math.abs(t)) * 100)}%, ${t < 0 ? "black" : "white"})`; };
  const layers = pick.map(m => ({name: `${m.label} (${m.maker})`, short: m.label, color: shade(m), values: sh(m)}));
  const rest = idx.map((_, k) => Math.max(0, 100 - sum(layers.map(L => L.values[k]))));
  layers.push({name: "All other models", short: "All other models", color: "var(--grid)", values: rest});
  const ws = idx.map(i => W[i]), fmt = v => p100(v, v < 10 ? 1 : 0);
  $("#rp-mm-title").textContent = `Share of weekly ${met === "spend" ? "token spend" : "tokens"} by model`;
  $("#rp-mm-sub").textContent = `${N} models: the 6 biggest in the latest week, plus those with the highest peak weekly share in the range shown; ordered by latest share, every week sums to 100%. Colour = model maker (shades within a maker). Ramp AI Index, Monday–Sunday weeks, latest week ending ${wkEnd(T(W[n - 1]))}.`;
  legend("lg-rp-mm", layers.map(L => ({name: L.short, color: L.color, kind: "dot"})));
  const bottomUp = [...layers].reverse();
  view("c-rp-mm", hst => stackCols(hst, ws, bottomUp, {height: 380, max: 100, yFmt: v => p100(v, 0), tip: w => "Week ending " + wkEnd(T(w)), xLab: w => dShort(wkEndIso(w))}),
    hst => table(hst, [{label: "Week ending", get: k => wkEndIso(ws[k])}].concat(layers.map(L => ({label: L.short, n: 1, get: k => fmt(L.values[k])}))), ws.map((_, k) => k).reverse()));
}
async function loadRamp() {
  RP = await api("/api/ramp");
  ["#rp-mm-metric", "#rp-mm-n", "#rp-mm-range"].forEach(id => $(id)?.addEventListener("change", drawRamp));
  if (!RP.weeks.length) { $("#rp-tiles").textContent = "No Ramp data yet - run ramp-ai-index/ramp_update.py."; return; }
  const sel = $("#rp-px-maker"); Object.keys(RP.prices).forEach(m => h("option", {value: m}, sel, m));
  ["#rp-metric", "#rp-mode", "#rp-scale", "#rp-range", "#rp-px-maker"].forEach(id => $(id).addEventListener("change", drawRamp));
  drawRamp();
}

/* ================================================================ Databricks AI Index (enterprise tokens on Unity Gateway) */
let DBX = null;
const DBX_MAKER = {Anthropic: "var(--s4)", OpenAI: "var(--s1)", "Other proprietary": "var(--s5)", Zhipu: "var(--s2)", DeepSeek: "var(--s3)", Moonshot: "var(--s6)", "Other open-weight": "var(--s5)"};
const DBX_FAM = {Anthropic: "#d97757", OpenAI: "#10a37f", Google: "#4285f4", Meta: "#22b8cf", DeepSeek: "#7c66f8", Zhipu: "#e87ba4", Moonshot: "var(--ink-2)", "Reflection AI": "#9ccc65", SpaceXSI: "var(--muted)"};  /* Databricks family colours; near-black ones swapped so they show in dark mode */
const p100 = (v, d = 1) => v == null ? "–" : v.toFixed(d) + "%";

/* stacked weekly columns. layers bottom-up: [{name, color, values}] (values in % of total) */
function stackCols(host, weeks, layers, opt) {
  host.replaceChildren();
  const W = Math.max(300, host.clientWidth || 900), H = opt.height || 340, narrow = W < 600;
  const M = {l: 44, r: opt.line ? 64 : 10, t: 12, b: 30};
  const svg = el("svg", {viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": opt.aria || "stacked column chart"}, host);
  // positives stack up from 0, negatives stack down from 0
  const n = weeks.length, tot = weeks.map((_, i) => sum(layers.map(L => Math.max(L.values[i] || 0, 0)))), neg = weeks.map((_, i) => sum(layers.map(L => Math.min(L.values[i] || 0, 0))));
  const ymax = opt.max ?? Math.max(...tot) * 1.02, ymin = Math.min(0, ...neg) * 1.02;
  const bw = (W - M.l - M.r) / n, Y = v => H - M.b - (v - ymin) / (ymax - ymin) * (H - M.t - M.b);
  niceTicks(ymin, ymax, 4).forEach(v => { el("line", {x1: M.l, x2: W - M.r, y1: Y(v), y2: Y(v), stroke: v === 0 && ymin < 0 ? "var(--axis)" : "var(--grid)"}, svg); el("text", {x: M.l - 6, y: Y(v) + 4, "text-anchor": "end"}, svg, opt.yFmt(v)); });
  const every = n <= 6 ? 1 : Math.ceil(n / (narrow ? 4 : 8));
  weeks.forEach((w, i) => {
    const x = M.l + i * bw, g = el("g", opt.faded && opt.faded(w, i) ? {opacity: 0.45} : null, svg);
    let up = 0, dn = 0;
    layers.forEach(L => { const v = L.values[i] || 0;
      if (v > 0) { el("rect", {x: x + bw * 0.12, width: bw * 0.76, y: Y(up + v), height: Math.max(Y(up) - Y(up + v) - 0.5, 0), fill: L.color}, g); up += v; }
      else if (v < 0) { el("rect", {x: x + bw * 0.12, width: bw * 0.76, y: Y(dn), height: Math.max(Y(dn + v) - Y(dn) - 0.5, 0), fill: L.color}, g); dn += v; } });
    if (i % every === 0 || i === n - 1) el("text", {x: x + bw / 2, y: H - M.b + 16, "text-anchor": "middle"}, svg, (opt.xLab || dShort)(w));
    const hit = el("rect", {x, y: M.t, width: bw, height: H - M.t - M.b, fill: "transparent"}, svg);
    hit.addEventListener("pointermove", ev => {
      g.style.opacity = 0.8;
      const rows = layers.map(L => [L, L.values[i]]).filter(r => r[1] != null && r[1] !== 0).reverse();
      tipShow([tipTitle(opt.tip ? opt.tip(w) : "Week of " + fmtDate(T(w)))].concat(rows.map(([L, v]) => { const r = tipRow(L.color, opt.yFmt(v), L.name); r.querySelector("i").style.borderTopWidth = "8px"; return r; }), lineTip(opt.line, i)), ev.clientX, ev.clientY);
    });
    hit.addEventListener("pointerleave", () => { g.style.opacity = ""; tipHide(); });
  });
  if (opt.line) overlayLine(svg, opt.line, M, W, H, (W - M.l - M.r) / n);
}

/* a line on its own right-hand axis over a column chart: line = {name, color, values (one per column, null = gap), fmt, zero} */
function overlayLine(svg, L, M, W, H, bw) {
  const ok = L.values.filter(v => v != null); if (!ok.length) return;
  let lo = Math.min(...ok), hi = Math.max(...ok); if (L.zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  const pad = (hi - lo) * 0.06 || Math.abs(hi) * 0.1 || 1; lo -= pad; hi += pad;
  const Y = v => H - M.b - (v - lo) / (hi - lo) * (H - M.t - M.b), X = i => M.l + i * bw + bw / 2;
  niceTicks(lo, hi, 4).forEach(v => el("text", {x: W - M.r + 6, y: Y(v) + 4, "text-anchor": "start", fill: L.color}, svg, L.fmt(v)));
  if (L.zero && lo < 0) el("line", {x1: M.l, x2: W - M.r, y1: Y(0), y2: Y(0), stroke: L.color, "stroke-dasharray": "2 4", "stroke-opacity": 0.6, "pointer-events": "none"}, svg);
  let d = "", pen = false;
  L.values.forEach((v, i) => { if (v == null) { pen = false; return; } d += (pen ? "L" : "M") + X(i).toFixed(1) + "," + Y(v).toFixed(1); pen = true; });
  el("path", {d, fill: "none", stroke: L.color, "stroke-width": 2.25, "stroke-linejoin": "round", "pointer-events": "none"}, svg);
  L.values.forEach((v, i) => { if (v != null) el("circle", {cx: X(i), cy: Y(v), r: 2.5, fill: L.color, "pointer-events": "none"}, svg); });
  if (L.badge) L.badge.forEach((b, k) => el("text", {x: M.l + 10, y: M.t + 18 + k * 19, "text-anchor": "start", style: `fill:${k ? "var(--ink-2)" : "var(--ink)"};font-weight:${k ? 400 : 650};font-size:${k ? 12.5 : 15}px`, "pointer-events": "none"}, svg, b));
}
const lineTip = (L, i) => !L || L.values[i] == null ? [] : [tipRow(L.color, L.fmt(L.values[i]), L.name)];

/* log-scale columns: one bar per layer side by side (stacking has no meaning on a log axis); values ≤ 0 get no bar */
function logCols(host, xs, layers, opt) {
  host.replaceChildren();
  const W = Math.max(300, host.clientWidth || 900), H = opt.height || 340, narrow = W < 600;
  const M = {l: 50, r: opt.line ? 64 : 10, t: 12, b: 30};
  const svg = el("svg", {viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": (opt.aria || "column chart") + ", log scale"}, host);
  // opt.stack: the bar top is the combined total on the log axis; the bar is split by each layer's share of that
  // total (stacking values on a log axis would make the bottom layer look far bigger than it is)
  const pos = layers.flatMap(L => L.values.filter(v => v > 0));
  if (!pos.length) return;
  const tops = opt.stack ? xs.map((_, i) => sum(layers.map(L => Math.max(L.values[i] || 0, 0)))) : pos;
  const lo = 10 ** Math.floor(Math.log10(Math.min(...pos))), hi = 10 ** Math.ceil(Math.log10(Math.max(...tops)));
  const Y = v => H - M.b - (Math.log10(v) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo)) * (H - M.t - M.b);
  const decades = Math.round(Math.log10(hi / lo));
  for (let d = lo; d <= hi * 1.001; d *= 10) (decades <= 3 ? [1, 2, 5] : [1]).forEach(m => { const v = d * m; if (v > hi * 1.001) return;
    el("line", {x1: M.l, x2: W - M.r, y1: Y(v), y2: Y(v), stroke: m === 1 ? "var(--axis)" : "var(--grid)"}, svg); el("text", {x: M.l - 6, y: Y(v) + 4, "text-anchor": "end"}, svg, opt.yFmt(v)); });
  const n = xs.length, bw = (W - M.l - M.r) / n, every = n <= 6 ? 1 : Math.ceil(n / (narrow ? 4 : 8)), k = layers.length, sw = bw * 0.8 / k;
  xs.forEach((w, i) => {
    const x = M.l + i * bw, g = el("g", opt.faded && opt.faded(w, i) ? {opacity: 0.45} : null, svg);
    if (opt.stack) { const t = tops[i]; if (t > 0) { const full = H - M.b - Y(t); let y = H - M.b;
      layers.forEach(L => { const v = L.values[i]; if (!(v > 0)) return; const hgt = full * v / t; y -= hgt;
        el("rect", {x: x + bw * 0.12, width: bw * 0.76, y, height: Math.max(hgt - 0.5, 0), fill: L.color}, g); }); } }
    else layers.forEach((L, j) => { const v = L.values[i]; if (v > 0) el("rect", {x: x + bw * 0.1 + j * sw, width: Math.max(sw - 0.5, 0.5), y: Y(v), height: Math.max(H - M.b - Y(v), 0), fill: L.color}, g); });
    if (i % every === 0 || i === n - 1) el("text", {x: x + bw / 2, y: H - M.b + 16, "text-anchor": "middle"}, svg, (opt.xLab || dShort)(w));
    const hit = el("rect", {x, y: M.t, width: bw, height: H - M.t - M.b, fill: "transparent"}, svg);
    hit.addEventListener("pointermove", ev => {
      g.style.opacity = 0.8;
      const rows = layers.map(L => [L, L.values[i]]).filter(r => r[1] != null && r[1] !== 0);
      tipShow([tipTitle(opt.tip ? opt.tip(w) : fmtDate(T(w)))].concat(rows.map(([L, v]) => { const r = tipRow(L.color, opt.yFmt(v) + (v < 0 ? " (not drawn on log scale)" : ""), L.name); r.querySelector("i").style.borderTopWidth = "8px"; return r; }), lineTip(opt.line, i)), ev.clientX, ev.clientY);
    });
    hit.addEventListener("pointerleave", () => { g.style.opacity = ""; tipHide(); });
  });
  if (opt.line) overlayLine(svg, opt.line, M, W, H, (W - M.l - M.r) / n);
}

/* cost (log x) vs a y metric; the Pareto frontier (cheapest for a given pass rate) is drawn as a step line */
function frontierChart(host, models, yKey, opt) {
  host.replaceChildren();
  const W = Math.max(300, host.clientWidth || 900), H = Math.min(540, Math.max(360, W * 0.5)), narrow = W < 600;
  const M = {l: 54, r: 24, t: 14, b: 44};
  const svg = el("svg", {viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "cost per task versus " + opt.yLabel}, host);
  const xs = models.map(m => m.cost), ys = models.map(m => m[yKey]);
  const lx0 = Math.log10(Math.min(...xs) / 1.5), lx1 = Math.log10(Math.max(...xs) * 1.5);
  const y0 = Math.max(0, Math.min(...ys) - (Math.max(...ys) - Math.min(...ys)) * 0.12), y1 = Math.max(...ys) + (Math.max(...ys) - Math.min(...ys)) * 0.08 + 0.1;
  const X = v => M.l + (Math.log10(v) - lx0) / (lx1 - lx0) * (W - M.l - M.r), Y = v => H - M.b - (v - y0) / (y1 - y0) * (H - M.t - M.b);
  niceTicks(y0, y1, 5).forEach(v => { el("line", {x1: M.l, x2: W - M.r, y1: Y(v), y2: Y(v), stroke: "var(--grid)"}, svg); el("text", {x: M.l - 8, y: Y(v) + 4, "text-anchor": "end"}, svg, opt.yFmt(v)); });
  [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50].filter(v => Math.log10(v) >= lx0 && Math.log10(v) <= lx1).forEach(v => {
    el("line", {x1: X(v), x2: X(v), y1: M.t, y2: H - M.b, stroke: "var(--grid)"}, svg); el("text", {x: X(v), y: H - M.b + 16, "text-anchor": "middle"}, svg, "$" + v);
  });
  el("text", {x: (M.l + W - M.r) / 2, y: H - 6, "text-anchor": "middle", class: "lab"}, svg, "Average cost per task (USD, log scale)");
  el("text", {x: 14, y: (M.t + H - M.b) / 2, "text-anchor": "middle", class: "lab", transform: `rotate(-90 14 ${(M.t + H - M.b) / 2})`}, svg, opt.yLabel);
  if (yKey === "quality") {  // frontier over the shown models
    const f = [...models].sort((a, b) => a.cost - b.cost).filter((m, i, arr) => arr.slice(0, i).every(o => o.quality < m.quality));
    let d = ""; f.forEach((m, i) => { d += (i ? ` H${X(m.cost)} V${Y(m.quality)}` : `M${X(m.cost)},${Y(m.quality)}`); });
    if (f.length > 1) el("path", {d, fill: "none", stroke: "var(--ink-2)", "stroke-width": 1.5, "stroke-dasharray": "4 3"}, svg);
  }
  const placed = [];
  [...models].sort((a, b) => b[yKey] - a[yKey]).forEach(m => {
    const cx = X(m.cost), cy = Y(m[yKey]), col = DBX_FAM[m.vendor] || "var(--s5)";
    el("circle", {cx, cy, r: 6, fill: col, stroke: "var(--surface)", "stroke-width": 2}, svg);
    if (!narrow) {
      const w = m.model.length * 6.2, lx = cx + 9 + w > W - M.r ? cx - 9 - w : cx + 9, ly = cy + 4;
      if (!placed.some(q => Math.abs(q.y - ly) < 13 && lx < q.x + q.w && lx + w > q.x)) { placed.push({x: lx, y: ly, w}); el("text", {x: lx, y: ly, class: "lab", stroke: "var(--surface)", "stroke-width": 4, "paint-order": "stroke", "stroke-linejoin": "round"}, svg, m.model); }
    }
    const hit = el("circle", {cx, cy, r: 13, fill: "transparent"}, svg);
    hit.addEventListener("pointermove", ev => tipShow([tipTitle(m.model), h("div", {class: "extra"}, null, `${m.vendor} · run in ${m.harness}`),
      tipRow(col, p100(m.quality), "pass rate"), tipRow(null, "$" + m.cost.toFixed(3), "per task"),
      tipRow(null, m.avg_latency_min.toFixed(1) + " min", "per task"), tipRow(null, m.avg_turns.toFixed(1), "turns per task")], ev.clientX, ev.clientY));
    hit.addEventListener("pointerleave", tipHide);
  });
}

function drawDbx() {
  const D = DBX, W = D.weeks, n = W.length, C = D.charts, last = n - 1, b4 = Math.max(0, n - 5);
  const flat = c => (C[c]?.groups || []).flatMap(g => g.labels.map(l => ({...l, group: g.group})));
  const makerSum = (c, grp, i) => sum(flat(c).filter(l => l.group === grp).map(l => l.values[i] || 0));
  // tiles
  const host = $("#dbx-tiles"); host.replaceChildren();
  const tile = (title, val, dl, sub, series, link) => {
    const a = h("div", {class: "tile"}, host); h("div", {class: "t"}, a, title); h("div", {class: "v"}, a, val);
    if (dl != null) { const dd = h("div", {class: "d"}, a); h("span", {class: Math.abs(dl) < 0.05 ? "" : dl > 0 ? "up" : "down"}, dd, Math.abs(dl) < 0.05 ? "● unchanged" : (dl > 0 ? "▲ " : "▼ ") + pp(dl)); dd.appendChild(document.createTextNode(" vs 4 weeks earlier")); }
    h("div", {class: "s"}, a, sub); const sp = spark(series, "var(--s1)"); if (sp) a.appendChild(sp);
  };
  const wk = "Week of " + fmtDate(T(W[last]));
  const ow = flat("open_weight_share").find(l => l.label === "Open-weight")?.values || [];
  tile("Open-weight share of tokens", p100(ow[last]), ow[last] - ow[b4], wk + " · Databricks-hosted models", ow);
  const p2 = flat("providers_used").find(l => l.label === "2+ providers")?.values || [], p3 = flat("providers_used").find(l => l.label === "3+ providers")?.values || [];
  tile("Companies using 2+ providers", p100(p2[last]), p2[last] - p2[b4], `${wk} · 3+ providers: ${p100(p3[last])}`, p2);
  const an = W.map((_, i) => makerSum("token_share_prop", "Anthropic", i)), anw = W.map((_, i) => makerSum("wallet_share_prop", "Anthropic", i));
  tile("Anthropic share of proprietary tokens", p100(an[last]), an[last] - an[b4], `${wk} · OpenAI ${p100(makerSum("token_share_prop", "OpenAI", last))} · Anthropic wallet share ${p100(anw[last])}`, an);
  const sp = D.spend;
  if (sp.p50) {
    const a = h("div", {class: "tile"}, host); h("div", {class: "t"}, a, "Median user's weekly token spend"); h("div", {class: "v"}, a, "$" + sp.p50[last].toFixed(2));
    const g = sp.p50[last] / sp.p50[b4] - 1, dd = h("div", {class: "d"}, a);
    h("span", {class: g >= 0 ? "up" : "down"}, dd, (g >= 0 ? "▲ " : "▼ ") + (Math.abs(g) * 100).toFixed(0) + "%"); dd.appendChild(document.createTextNode(` vs 4 weeks earlier · P90 $${sp.p90[last].toFixed(0)} · P99 $${sp.p99[last].toFixed(0)}`));
    h("div", {class: "s"}, a, wk + " · list prices, human users"); const s2 = spark(sp.p50, "var(--s1)"); if (s2) a.appendChild(s2);
  }

  // model / maker mix
  const pool = $("#dbx-pool").value, meas = $("#dbx-meas").value, byMaker = $("#dbx-detail").value === "maker";
  const key = `${meas}_share_${pool}`, ch = C[key];
  $("#dbx-mix-title").textContent = `${meas === "token" ? "Token" : "Wallet"} share by ${byMaker ? "maker" : "model"}, ${pool === "prop" ? "proprietary" : "open-weight"} models`;
  $("#dbx-mix-sub").textContent = `${ch.note} Each week (Monday–Sunday) sums to 100%. Data through ${wkEnd(T(ch.updated))}.`;
  // bottom-up: legend order reversed so the first maker sits at the bottom
  let layers = byMaker ? ch.groups.map(g => ({name: g.group, color: DBX_MAKER[g.group] || "var(--s5)", values: W.map((_, i) => sum(g.labels.map(l => l.values[i] || 0)))}))
    : ch.groups.flatMap(g => g.labels.map(l => ({name: l.label + (g.group.startsWith("Other") ? "" : ` (${g.group})`), short: l.label, color: l.color || DBX_MAKER[g.group], values: l.values})));
  layers = layers.reverse();
  legend("lg-dbx-mix", [...layers].reverse().map(L => ({name: L.short || L.name, color: L.color, kind: "dot"})));
  view("c-dbx-mix", hst => stackCols(hst, W, layers, {height: 360, yFmt: v => p100(v, 0), max: 100}),
    hst => table(hst, [{label: "Week", get: i => W[i]}].concat([...layers].reverse().map(L => ({label: L.name, n: 1, get: i => p100(L.values[i])}))), W.map((_, i) => i).reverse()));

  // providers used + open-weight share
  const lineOf = (c, nm, color) => { const l = flat(c).find(x => x.label === nm); return {name: nm, color, markers: false, points: W.map((w, i) => ({x: T(w), y: l?.values[i] ?? null}))}; };
  const PV = [lineOf("providers_used", "2+ providers", "var(--s1)"), lineOf("providers_used", "3+ providers", "var(--s2)"), lineOf("providers_used", "4+ providers", "var(--s3)")];
  $("#dbx-prov-sub").textContent = C.providers_used.note;
  legend("lg-dbx-prov", PV.map(s => ({name: s.name, color: s.color})));
  view("c-dbx-prov", hst => lineChart(hst, PV, {height: 280, yFmt: v => p100(v, 0), yMin: 0, mode: "cross", endLabels: false, title: x => "Week of " + fmtDate(x)}),
    hst => table(hst, [{label: "Week", get: i => W[i]}].concat(PV.map(s => ({label: s.name, n: 1, get: i => p100(s.points[i].y)}))), W.map((_, i) => i).reverse()));
  const OW = [lineOf("open_weight_share", "Open-weight", "var(--s1)")];
  $("#dbx-ow-sub").textContent = C.open_weight_share.note;
  legend("lg-dbx-ow", []);
  view("c-dbx-ow", hst => lineChart(hst, OW, {height: 280, yFmt: v => p100(v, 0), yMin: 0, mode: "cross", endLabels: false, title: x => "Week of " + fmtDate(x)}),
    hst => table(hst, [{label: "Week", get: i => W[i]}, {label: "Open-weight", n: 1, get: i => p100(OW[0].points[i].y)}, {label: "Proprietary", n: 1, get: i => p100(OW[0].points[i].y == null ? null : 100 - OW[0].points[i].y)}], W.map((_, i) => i).reverse()));

  // spend percentiles
  if (sp.p50) {
    const SP = [["P99", "p99", "var(--s3)"], ["P90", "p90", "var(--s2)"], ["Median", "p50", "var(--s1)"]].map(([nm, k, c]) => ({name: nm, color: c, markers: false, points: W.map((w, i) => ({x: T(w), y: sp[k][i]}))}));
    $("#dbx-spend-sub").textContent = sp.note + " Log scale.";
    legend("lg-dbx-spend", SP.map(s => ({name: s.name, color: s.color})));
    const f$ = v => v == null ? "–" : "$" + (v >= 10 ? Math.round(v) : v.toFixed(2));
    view("c-dbx-spend", hst => lineChart(hst, SP, {height: 280, yFmt: f$, log: true, mode: "cross", endLabels: false, title: x => "Week of " + fmtDate(x)}),
      hst => table(hst, [{label: "Week", get: i => W[i]}].concat(SP.map(s => ({label: s.name, n: 1, get: i => f$(s.points[i].y)}))), W.map((_, i) => i).reverse()));
  }

  // token vs wallet share by maker (proprietary, latest week)
  const TW = C.token_share_prop.groups.map(g => ({key: g.group, label: g.group, value: makerSum("wallet_share_prop", g.group, last) / 100,
    tick: makerSum("token_share_prop", g.group, last) / 100, color: DBX_MAKER[g.group] || "var(--s5)",
    note: `Token share ${p100(makerSum("token_share_prop", g.group, last))} · wallet share ${p100(makerSum("wallet_share_prop", g.group, last))}`}));
  legend("lg-dbx-tw", [{name: "Bar = wallet share", color: "var(--s1)", kind: "dot"}, {name: "Tick = token share", color: "var(--ink)"}]);
  view("c-dbx-tw", hst => hbar(hst, TW, {fmt: v => pct(v, 1), tickLabel: "Token share", valueLabel: "wallet share", max: 1}),
    hst => table(hst, [{label: "Maker", key: "label"}, {label: "Token share", n: 1, get: r => pct(r.tick)}, {label: "Wallet share", n: 1, get: r => pct(r.value)},
      {label: "Price vs mix average", n: 1, get: r => r.tick ? (r.value / r.tick).toFixed(2) + "×" : "–"}], TW));

  drawDbxCoding();
}

function drawDbxCoding() {
  const cd = DBX.coding; if (!cd.models) return;
  const fam = $("#dbx-fam").value, yKey = $("#dbx-y").value;
  const M = cd.models.filter(m => !fam || m.vendor === fam);
  const yLab = {quality: "Pass rate (%)", avg_latency_min: "Average minutes per task", avg_turns: "Average turns per task"}[yKey];
  const yFmt = yKey === "quality" ? v => p100(v, 0) : v => v.toFixed(0);
  $("#dbx-code-sub").textContent = `Databricks' internal benchmark built from real coding tasks on its own codebase. Updated ${fmtDate(T(cd.as_of))}. ${cd.note || ""}${yKey === "quality" ? " Dashed line = cost/quality frontier (no cheaper model scores higher)." : ""}`;
  legend("lg-dbx-code", [...new Set(M.map(m => m.vendor))].sort().map(v => ({name: v, color: DBX_FAM[v] || "var(--s5)", kind: "dot"})));
  const prev = Object.fromEntries((cd.prev || []).map(m => [m.name, m]));
  const onF = new Set([...cd.models].sort((a, b) => a.cost - b.cost).filter((m, i, arr) => arr.slice(0, i).every(o => o.quality < m.quality)).map(m => m.name));
  view("c-dbx-code", hst => frontierChart(hst, M, yKey, {yLabel: yLab, yFmt}),
    hst => table(hst, [{label: "Model", key: "model"}, {label: "Maker", key: "vendor"}, {label: "Harness", key: "harness"}, {label: "Pass rate", n: 1, get: r => p100(r.quality)},
      {label: "$ / task", n: 1, get: r => "$" + r.cost.toFixed(3)}, {label: "Min / task", n: 1, get: r => r.avg_latency_min.toFixed(1)}, {label: "Turns", n: 1, get: r => r.avg_turns.toFixed(1)},
      {label: "Frontier", get: r => onF.has(r.name) ? "yes" : ""}].concat(cd.prev ? [{label: "Pass rate vs last run", n: 1, get: r => prev[r.name] ? pp(r.quality - prev[r.name].quality) : "new"}] : []),
      [...M].sort((a, b) => b.quality - a.quality || a.cost - b.cost)));
  // top-10 panels
  const pk = $("#dbx-panel").value, P = (cd.top || {})[pk] || [], pm = (cd.panels || {})[pk] || {};
  const fmt = pk === "cost" ? v => "$" + (v < 1 ? v.toFixed(3) : v.toFixed(2)) : pk === "time" ? v => v.toFixed(1) + " min" : v => p100(v, 1);
  $("#dbx-top-title").textContent = pm.title || "Top 10 coding models";
  $("#dbx-top-sub").textContent = (pm.caption || "") + " Each model in the harness it ran in; the same model can rank in both.";
  legend("lg-dbx-top", [...new Set(P.map(r => r.vendor))].map(v => ({name: v, color: DBX_FAM[v] || "var(--s5)", kind: "dot"})));
  const rows = P.map(r => ({key: r.rank + r.label, label: `${r.label} (${r.harness})`, value: r.value, color: DBX_FAM[r.vendor] || "var(--s5)", note: r.vendor}));
  view("c-dbx-top", hst => hbar(hst, rows, {fmt, valueLabel: pm.axis || ""}),
    hst => table(hst, [{label: "Rank", key: "rank"}, {label: "Model", key: "label"}, {label: "Harness", key: "harness"}, {label: "Maker", key: "vendor"}, {label: pm.axis || "Value", n: 1, get: r => fmt(r.value)}], P));
}

async function loadDatabricks() {
  DBX = await api("/api/databricks");
  if (!DBX.weeks.length) { $("#dbx-tiles").textContent = "No Databricks data yet - run databricks-ai-index/dbx_update.py."; return; }
  $("#dbx-first").textContent = fmtDate(T(DBX.weeks[0]));
  $("#dbx-run").textContent = DBX.last_run ? "last scraped " + DBX.last_run.replace("T", " ").slice(0, 16) : "";
  const fs = $("#dbx-fam"); [...new Set((DBX.coding.models || []).map(m => m.vendor))].sort().forEach(v => h("option", {value: v}, fs, v));
  const ul = $("#dbx-pubs"); ul.replaceChildren();
  DBX.pubs.forEach(p => { const li = h("li", null, ul); h("time", null, li, fmtDate(T(p.date))); const a = h("a", {href: p.url, target: "_blank", rel: "noopener"}, li, p.title); if (p.description) h("span", {class: "muted"}, li, p.description); });
  ["#dbx-pool", "#dbx-meas", "#dbx-detail"].forEach(id => $(id).addEventListener("change", drawDbx));
  ["#dbx-fam", "#dbx-y", "#dbx-panel"].forEach(id => $(id).addEventListener("change", drawDbxCoding));
  drawDbx();
}

/* ================================================================ shared: top-N layers + colours for share-of-mix tabs */
const MIX_FIXED = {OpenAI: "var(--s1)", Google: "var(--s2)", Meta: "var(--s3)", Anthropic: "var(--s4)"};
const MIX_POOL = ["var(--s5)", "var(--s6)", "var(--s2)", "var(--s3)", "var(--s1)", "var(--s4)"];
function mixColours(names) {
  const used = new Set(names.filter(n => MIX_FIXED[n]).map(n => MIX_FIXED[n])), pool = MIX_POOL.filter(c => !used.has(c)), out = {};
  let i = 0;
  names.forEach(n => { out[n] = /^Other/.test(n) ? "var(--muted)" : MIX_FIXED[n] || pool[i++ % pool.length]; });
  return out;
}
/* series [{name, values}] (ordered, biggest first) -> top n + one "Other" layer (sums the rest incl. any existing Other) */
function topLayers(series, n, otherName) {
  const named = series.filter(x => !/^Other/i.test(x.name)), top = named.slice(0, n), rest = series.filter(x => !top.includes(x));
  const len = series[0] ? series[0].values.length : 0;
  const other = {name: otherName || "Other", values: Array.from({length: len}, (_, i) => rest.reduce((a, x) => a + (x.values[i] || 0), 0))};
  return rest.length ? [...top, other] : top;
}
/* average daily values into Monday-start weeks */
function weekly(days, layers) {
  const wk = d => { const t = T(d), dow = (new Date(t).getUTCDay() + 6) % 7; return new Date(t - dow * 864e5).toISOString().slice(0, 10); };
  const weeks = [...new Set(days.map(wk))], idx = weeks.map(w => days.map((d, i) => wk(d) === w ? i : -1).filter(i => i >= 0));
  return {weeks, n: idx.map(ix => ix.length), layers: layers.map(L => ({...L, values: idx.map(ix => { const v = ix.map(i => L.values[i]).filter(v => v != null); return v.length ? sum(v) / v.length : null; })}))};
}

/* ================================================================ Vercel AI Gateway: share by lab */
let VG = null;
async function loadVercel() {
  VG = await api("/api/vercel-labs");
  if (!VG.days.length) { $("#vg-tiles").textContent = "No Vercel data - run vercel_ai_gateway_leaderboard/update.py."; return; }
  $("#vg-first").textContent = fmtDate(T(VG.first));
  $("#vg-run").textContent = "latest day " + fmtDate(T(VG.last)) + (VG.observed ? ", pulled " + VG.observed.replace("T", " ").slice(0, 16) : "");
  ["#vg-meas", "#vg-mod", "#vg-per"].forEach(id => $(id).addEventListener("change", drawVercel));
  const host = $("#vg-tiles"); host.replaceChildren();
  const avg = (k, slug, a, b) => { const L = (VG.series[k] || []).find(x => x.slug === slug); if (!L) return null; const v = L.values.slice(a, b).filter(x => x != null); return v.length ? sum(v) / v.length : null; };
  const lead = VG.series["all:tokens"][0];
  [[lead.slug, lead.name + " (#1 by tokens)"], ["anthropic", "Anthropic"], ["openai", "OpenAI"], ["google", "Google"]].forEach(([slug, nm], i) => {
    if (i && slug === lead.slug) return;
    const t = avg("all:tokens", slug, -7), sp = avg("all:spend", slug, -7), pv = avg("all:tokens", slug, -14, -7);
    if (t == null) return;
    const a = h("div", {class: "tile"}, host); h("div", {class: "t"}, a, nm + ", token share, 7 days");
    h("div", {class: "v"}, a, p100(t));
    h("div", {class: "s"}, a, "spend share " + p100(sp) + (pv != null ? " · " + (t - pv >= 0 ? "+" : "") + (t - pv).toFixed(1) + " pt vs prior 7 days" : ""));
  });
  drawVercel();
}
function drawVercel() {
  const met = $("#vg-meas").value, mod = $("#vg-mod").value, per = $("#vg-per").value;
  const S = VG.series[mod + ":" + met] || [];
  const layers = topLayers(S, 7, "Other labs"), col = mixColours(layers.map(L => L.name));
  layers.forEach(L => L.color = col[L.name]);
  $("#vg-mix-title").textContent = "Share of gateway " + met + " by lab";
  let xs = VG.days, Ls = layers, tip = d => fmtDate(T(d));
  if (per === "week") {
    const w = weekly(VG.days, layers); xs = w.weeks; Ls = w.layers;
    tip = d => { const n = w.n[w.weeks.indexOf(d)]; return "Week of " + fmtDate(T(d)) + (n < 7 ? " (" + n + " days so far)" : ""); };
  }
  $("#vg-mix-sub").textContent = (mod === "all" ? "All modalities" : "Text models only") + ", " + (per === "week" ? "average daily share per week (Mon–Sun)" : "daily") + ". Top 7 labs by the last 7 days; the rest are grouped.";
  legend("lg-vg-mix", Ls.map(L => ({name: L.name, color: L.color, kind: "dot"})));
  view("c-vg-mix", hst => stackCols(hst, xs, [...Ls].reverse(), {height: 340, max: 100, yFmt: v => v.toFixed(0) + "%", tip, xLab: dShort}),
    hst => table(hst, [{label: per === "week" ? "Week of" : "Day", get: r => r.d}, ...Ls.map(L => ({label: L.name, n: 1, get: r => p100(L.values[r.i])}))], xs.map((d, i) => ({d, i})).reverse()));
  // lines: top 5 labs, 7-day average
  const top = layers.filter(L => !/^Other/.test(L.name)).slice(0, 5);
  const roll = v => v.map((_, i) => { const w = v.slice(Math.max(0, i - 6), i + 1).filter(x => x != null); return i < 6 || !w.length ? null : sum(w) / w.length; });
  const R = top.map(L => roll(L.values));
  const LS = top.map((L, k) => ({name: L.name, color: L.color, points: R[k].map((y, i) => ({x: T(VG.days[i]), y})).filter(p => p.y != null)}));
  $("#vg-line-sub").textContent = "Share of gateway " + met + ", 7-day average, top 5 labs.";
  legend("lg-vg-line", LS.map(x => ({name: x.name, color: x.color})));
  view("c-vg-line", hst => lineChart(hst, LS, {height: 300, yFmt: v => v.toFixed(0) + "%", mode: "cross", title: x => fmtDate(x)}),
    hst => table(hst, [{label: "Day", get: r => r.d}, ...top.map((L, k) => ({label: L.name, n: 1, get: r => p100(R[k][r.i])}))], VG.days.map((d, i) => ({d, i})).reverse()));
  // tokens vs spend, last 7 days (all modalities)
  const A = VG.series["all:tokens"], B = VG.series["all:spend"];
  const m7 = L => { const v = (L ? L.values.slice(-7) : []).filter(x => x != null); return v.length ? sum(v) / v.length : null; };
  const rows = A.filter(L => L.slug !== "other").map(L => ({label: L.name, tok: m7(L), sp: m7(B.find(x => x.slug === L.slug))}))
    .filter(r => r.tok != null && (r.tok >= 0.5 || (r.sp || 0) >= 0.5)).slice(0, 14);
  const tc = mixColours(rows.map(r => r.label));
  legend("lg-vg-tw", [{name: "Spend share (bar)", color: "var(--s1)", kind: "dot"}, {name: "Token share (tick)", color: "var(--ink)"}]);
  view("c-vg-tw", hst => hbar(hst, rows.map(r => ({label: r.label, value: r.sp, tick: r.tok, color: tc[r.label]})), {fmt: v => p100(v), valueLabel: "spend share", tickLabel: "Token share"}),
    hst => table(hst, [{label: "Lab", key: "label"}, {label: "Token share", n: 1, get: r => p100(r.tok)}, {label: "Spend share", n: 1, get: r => p100(r.sp)},
      {label: "Spend ÷ tokens", n: 1, get: r => r.tok ? (r.sp / r.tok).toFixed(2) + "×" : "–"}], rows));
}

/* ================================================================ OpenRouter State of AI 2026 (annual report) */
let SOA = null;
const soaMon = m => MON[+m.slice(5, 7) - 1] + " " + m.slice(2, 4);
const soaSer = (name, pts, color, dash) => ({name, color, dash, points: pts.filter(p => p[1] != null).map(p => ({x: T(p[0]), y: p[1]}))});
const usdM = v => v == null ? "–" : "$" + (v >= 100 ? v.toFixed(0) : v.toFixed(1)) + "M";
const usd2 = v => v == null ? "–" : "$" + (v >= 1 ? v.toFixed(2) : v >= 0.1 ? v.toFixed(3) : v.toFixed(4));
const ppt = v => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v * 100).toFixed(0) + " pt";
function soaHeat(host, cols, rows, fmt) {
  const cell = v => { const s = h("span", {class: "heat"}, null, v == null ? "–" : fmt(v)); if (v != null) s.style.cssText = `display:block;padding:1px 4px;border-radius:3px;background:color-mix(in srgb, var(--s1) ${Math.round(Math.min(1, v) * 70)}%, transparent)`; return s; };
  table(host, [{label: "", get: r => r[0]}, ...cols.map((c, j) => ({label: c, n: 1, get: r => cell(r[1][j])}))], rows);
}
async function loadSoa() {
  SOA = await api("/api/state-of-ai");
  const C = SOA.charts || {};
  if (!C["I.1"]) { $("#soa-tiles").textContent = "No report data - run openrouter-state-of-ai/soa_update.py."; return; }
  document.querySelectorAll("#tab-soa .soa-fig").forEach(a => { const f = SOA.figs[a.dataset.fig]; if (f) { a.textContent = f.label; a.href = f.url; a.target = "_blank"; a.rel = "noopener"; } });
  $("#soa-status").textContent = SOA.status + " Data through " + fmtDate(T(SOA.data_through)) + ".";
  $("#soa-run").textContent = "extracted " + SOA.fetched;
  // ---- tiles
  const host = $("#soa-tiles"); host.replaceChildren();
  const tile = (t, v, sub) => { const a = h("div", {class: "tile"}, host); h("div", {class: "t"}, a, t); h("div", {class: "v"}, a, v); h("div", {class: "s"}, a, sub); };
  const tk = SOA.yoy.tiles[0], wk = tk.pts, lastW = wk[wk.length - 1], yAgo = wk[wk.length - 53];
  const yoyRow = (C["M.1"].rows || []).find(r => r[0] === "Tokens");
  tile("Tokens, Dec 2025–Nov 2026", tok(tk.y2), (yoyRow ? yoyRow[3] : "") + " vs prior year (" + tok(tk.y1) + ")");
  tile("Tokens, week of " + dShort(lastW[0]), tok(lastW[1]), yAgo ? (lastW[1] / yAgo[1]).toFixed(0) + "× the same week a year earlier" : "");
  const ag = Object.fromEntries(C["I.2"].series.map(s => [s.name, s.pts[s.pts.length - 1]]));
  tile("Agentic keys' share, " + soaMon(ag.Tokens[0]), pct(ag.Tokens[1], 0) + " of tokens", pct(ag.Spend[1], 0) + " of spend · " + pct(ag.Generations[1], 0) + " of generations");
  const ow = C["II.1"].views.map(v => v.series.find(s => s.name === "Open-weight").pts);
  const owT = ow[0][ow[0].length - 1], owS = ow[1][ow[1].length - 1];
  tile("Open-weight share, week of " + dShort(owT[0]), pct(owT[1], 0) + " of tokens", pct(owS[1], 0) + " of spend");
  const bp = C["III.1"].views[0].series[0].pts, bl = bp[bp.length - 1];
  tile("Blended price per 1M paid tokens", usd2(bl[1]), signPct(bl[1] / bp[0][1] - 1) + " since week of " + dShort(bp[0][0]));
  const imp = SOA.implied_spend, il = imp[imp.length - 1], own = Object.fromEntries((SOA.own_spend || []).map(r => [r.week, r]));
  tile("Implied spend, week of " + dShort(il.week), "≤ " + usdM(il.spend / 1e6), "≈ $" + (il.spend * 52 / 1e9).toFixed(1) + "B/yr run-rate" + (own[il.week] ? " · our estimate " + usdM(own[il.week].spend / 1e6) : ""));
  // ---- weekly tokens
  view("c-soa-tok", hs => lineChart(hs, [soaSer("Tokens per week", wk, "var(--s1)")], {height: 280, log: true, yFmt: tok, mode: "cross", title: x => "Week of " + fmtDate(x), endLabels: false}),
    hs => table(hs, [{label: "Week of", get: r => r[0]}, {label: "Tokens", n: 1, get: r => tok(r[1])}], [...wk].reverse()));
  // ---- implied spend
  const SP = [soaSer("Report: tokens × blended price (upper bound)", imp.map(r => [r.week, r.spend / 1e6]), "var(--s1)"),
    soaSer("This monitor's estimate", (SOA.own_spend || []).map(r => [r.week, r.spend / 1e6]), "var(--s2)", true)];
  legend("lg-soa-spend", SP.map(s => ({name: s.name, color: s.color, dash: s.dash})));
  view("c-soa-spend", hs => lineChart(hs, SP, {height: 280, yFmt: usdM, mode: "cross", title: x => "Week of " + fmtDate(x), endLabels: false}),
    hs => table(hs, [{label: "Week of", key: "week"}, {label: "Report tokens", n: 1, get: r => tok(r.tokens)}, {label: "Blended $/1M", n: 1, get: r => usd2(r.price)},
      {label: "Implied spend (≤)", n: 1, get: r => usdM(r.spend / 1e6)}, {label: "Our estimate", n: 1, get: r => own[r.week] ? usdM(own[r.week].spend / 1e6) : "–"}], [...imp].reverse()));
  // ---- agentic vs human weekly tokens (stacked)
  const I1 = C["I.1"], agc = {Agentic: "var(--s1)", Mixed: "var(--s4)", Human: "var(--s2)"};
  const agL = I1.series.map(s => ({name: s.name, color: agc[s.name], values: s.vals}));
  legend("lg-soa-agw", agL.map(L => ({name: L.name, color: L.color, kind: "dot"})));
  view("c-soa-agw", hs => stackCols(hs, I1.x, [...agL].reverse(), {height: 300, yFmt: tok, xLab: dShort}),
    hs => table(hs, [{label: "Week of", get: r => r.d}, ...agL.map(L => ({label: L.name, n: 1, get: r => tok(L.values[r.i])})), {label: "Agentic ÷ human", n: 1, get: r => (agL[0].values[r.i] / agL[2].values[r.i]).toFixed(1) + "×"}], I1.x.map((d, i) => ({d, i})).reverse()));
  // ---- agentic share by measure
  const AS = C["I.2"].series.map((s, i) => soaSer(s.name, s.pts, SLOT[i]));
  legend("lg-soa-ags", AS.map(s => ({name: s.name, color: s.color})));
  view("c-soa-ags", hs => lineChart(hs, AS, {height: 300, yMax: 1, yFmt: v => pct(v, 0), mode: "cross", title: x => fmtMonth(x), endLabels: false}),
    hs => table(hs, [{label: "Month", get: r => r[0]}, ...C["I.2"].series.map(s => ({label: s.name, n: 1, get: r => pct((s.pts.find(p => p[0] === r[0]) || [])[1], 0)}))], [...C["I.2"].series[0].pts].reverse()));
  // ---- cache + io ratio
  const lines = (id, ch, opt, fmt) => {
    const S = ch.series.map((s, i) => soaSer(s.name, s.pts, agc[s.name] || "var(--ink-2)", s.name === "Mixed"));
    legend("lg-" + id, S.map(s => ({name: s.name, color: s.color, dash: s.dash})));
    view(id, hs => lineChart(hs, S, {height: 280, mode: "cross", title: x => "Week of " + fmtDate(x), endLabels: false, yFmt: fmt, ...opt}),
      hs => table(hs, [{label: "Week of", get: r => r[0]}, ...ch.series.map(s => ({label: s.name, n: 1, get: r => fmt((s.pts.find(p => p[0] === r[0]) || [])[1])}))], [...ch.series[0].pts].reverse()));
  };
  lines("c-soa-cache", C["I.5"], {yMax: 1}, v => pct(v, 0));
  lines("c-soa-io", C["III.6"], {log: true}, v => v == null ? "–" : v.toFixed(v < 10 ? 1 : 0));
  // ---- per-request profile
  const I4 = C["I.4"], sel = $("#soa-req-m");
  sel.replaceChildren(...I4.panels.map((p, i) => { const o = document.createElement("option"); o.value = i; o.textContent = p.title; return o; }));
  const drawReq = () => {
    const P = I4.panels[+sel.value], f = P.unit === "pct" ? (v => pct(v, 0)) : (v => v == null ? "–" : v >= 1e3 ? (v / 1e3).toFixed(1) + "k" : v.toFixed(0));
    const S = P.series.map(s => soaSer(s.name, s.pts, agc[s.name] || "var(--ink-2)"));
    legend("lg-soa-req", S.map(s => ({name: s.name, color: s.color})));
    view("c-soa-req", hs => lineChart(hs, S, {height: 280, log: P.unit !== "pct", yFmt: f, mode: "cross", title: x => fmtMonth(x), endLabels: false}),
      hs => table(hs, [{label: "Month", get: r => r[0]}, ...P.series.map(s => ({label: s.name, n: 1, get: r => f((s.pts.find(p => p[0] === r[0]) || [])[1])}))], [...P.series[0].pts].reverse()));
  };
  sel.onchange = drawReq; drawReq();
  // ---- open-weight share
  const OS = [soaSer("Share of tokens", ow[0], "var(--s1)"), soaSer("Share of spend", ow[1], "var(--s2)")];
  legend("lg-soa-open", OS.map(s => ({name: s.name, color: s.color})));
  view("c-soa-open", hs => lineChart(hs, OS, {height: 300, yMax: 1, yFmt: v => pct(v, 0), mode: "cross", title: x => "Week of " + fmtDate(x), endLabels: false}),
    hs => table(hs, [{label: "Week of", get: r => r[0]}, {label: "Tokens", n: 1, get: r => pct(r[1], 1)}, {label: "Spend", n: 1, get: r => pct((ow[1].find(p => p[0] === r[0]) || [])[1], 1)}], [...ow[0]].reverse()));
  // ---- open-weight labs
  const V2 = C["II.2"].views, ps = $("#soa-olab-p");
  ps.replaceChildren(...V2.map((v, i) => { const o = document.createElement("option"); o.value = i; o.textContent = v.label + (v.caption ? " (" + v.caption.toLowerCase() + ")" : ""); return o; }));
  const drawOlab = () => {
    const rows = V2[+ps.value].rows.slice(0, 14), col = mixColours(rows.map(r => r[0]));
    view("c-soa-olab", hs => hbar(hs, rows.map(r => ({label: r[0], value: r[2], tick: r[1], color: col[r[0]], note: "Requests " + r[3].toFixed(1) + "%"})), {fmt: v => p100(v), valueLabel: "share of open-weight spend", tickLabel: "Share of open-weight tokens"}),
      hs => table(hs, [{label: "Lab", get: r => r[0]}, {label: "Tokens", n: 1, get: r => p100(r[1])}, {label: "Spend", n: 1, get: r => p100(r[2])}, {label: "Requests", n: 1, get: r => p100(r[3])}, {label: "Spend ÷ tokens", n: 1, get: r => r[1] ? (r[2] / r[1]).toFixed(2) + "×" : "–"}], V2[+ps.value].rows));
  };
  ps.onchange = drawOlab; drawOlab();
  // ---- frontier race
  const FR = SOA.frontier.views, fv = $("#soa-fr-v");
  fv.replaceChildren(...Object.keys(FR).map(k => { const o = document.createElement("option"); o.value = k; o.textContent = k; return o; }));
  const drawFr = () => {
    const V = FR[fv.value], col = mixColours(V.labs.map(L => L.name)), mo = /^\d{4}-\d{2}$/.test(V.x[0]);
    const Ls = V.labs.map(L => ({name: L.name, color: col[L.name], values: L.vals.map(v => v * 100)}));
    $("#soa-fr-sub").textContent = (mo ? "Monthly" : "Weekly") + " share of the four labs' combined spend. Hover a column for each lab's share; the table lists each lab's top models.";
    legend("lg-soa-fr", Ls.map(L => ({name: L.name, color: L.color, kind: "dot"})));
    view("c-soa-fr", hs => stackCols(hs, V.x, [...Ls].reverse(), {height: 320, max: 100, yFmt: v => v.toFixed(0) + "%", xLab: mo ? soaMon : dShort, tip: d => mo ? fmtMonth(T(d)) : "Week of " + fmtDate(T(d))}),
      hs => table(hs, [{label: mo ? "Month" : "Week of", get: r => r.d}, ...V.labs.map(L => ({label: L.name, n: 1, get: r => pct(L.vals[r.i], 0)})),
        ...V.labs.map(L => ({label: L.name + " top model", get: r => { const t = L.top.map(m => [m.name, m.vals[r.i] || 0]).sort((a, b) => b[1] - a[1])[0]; return t && t[1] ? t[0] + " " + pct(t[1], 0) : "–"; }}))], V.x.map((d, i) => ({d, i})).reverse()));
  };
  fv.onchange = drawFr; drawFr();
  // ---- coding share
  const cm = $("#soa-code-m");
  const drawCode = () => {
    const V = C["II.5b"].views[+cm.value], x = V.series[0].pts.map(p => p[0]);
    const L0 = V.series.map(s => ({name: s.name, values: s.pts.map(p => p[1] * 100)})).sort((a, b) => /^Other/.test(a.name) - /^Other/.test(b.name) || b.values[b.values.length - 1] - a.values[a.values.length - 1]);
    const Ls = topLayers(L0, 6, "Other labs"), col = mixColours(Ls.map(L => L.name)); Ls.forEach(L => L.color = col[L.name]);
    legend("lg-soa-code", Ls.map(L => ({name: L.name, color: L.color, kind: "dot"})));
    view("c-soa-code", hs => stackCols(hs, x, [...Ls].reverse(), {height: 320, max: 100, yFmt: v => v.toFixed(0) + "%", tip: d => "Week of " + fmtDate(T(d))}),
      hs => table(hs, [{label: "Week of", get: r => r.d}, ...L0.map(L => ({label: L.name, n: 1, get: r => p100(L.values[r.i], 0)}))], x.map((d, i) => ({d, i})).reverse()));
  };
  cm.onchange = drawCode; drawCode();
  // ---- price lines
  const PV = C["III.1"].views, PS = [soaSer("All paid tokens", PV[0].series[0].pts, "var(--ink)"), ...PV[1].series.map((s, i) => soaSer(s.name, s.pts, ["var(--s3)", "var(--s1)"][i]))];
  legend("lg-soa-price", PS.map(s => ({name: s.name, color: s.color})));
  view("c-soa-price", hs => lineChart(hs, PS, {height: 300, log: true, yFmt: usd2, mode: "cross", title: x => "Week of " + fmtDate(x), endLabels: false}),
    hs => table(hs, [{label: "Week of", get: r => r[0]}, {label: "All", n: 1, get: r => usd2(r[1])}, ...PV[1].series.map(s => ({label: s.name, n: 1, get: r => usd2((s.pts.find(p => p[0] === r[0]) || [])[1])}))], [...PV[0].series[0].pts].reverse()));
  const IX = C["III.11"].views[0].series, IS = IX.map((s, i) => soaSer(s.name, s.pts, ["var(--s1)", "var(--s2)", "var(--s3)"][i]));
  legend("lg-soa-idx", IS.map(s => ({name: s.name, color: s.color})));
  view("c-soa-idx", hs => lineChart(hs, IS, {height: 300, log: true, yFmt: v => (v < 1 ? v.toFixed(2) : v.toFixed(v < 10 ? 1 : 0)) + "×", mode: "cross", title: x => "Week of " + fmtDate(x), endLabels: false}),
    hs => table(hs, [{label: "Week of", get: r => r[0]}, ...IX.map(s => ({label: s.name, n: 1, get: r => { const p = s.pts.find(q => q[0] === r[0]); return p ? p[1].toFixed(2) + "×" : "–"; }}))], [...IX[0].pts].reverse()));
  // ---- waterfall (steps are fractions of the start price; they sum to the total decline)
  const W = C["III.2"];
  $("#soa-wf-sub").textContent = usd2(W.start[1]) + " (week of " + W.start[0] + ") → " + usd2(W.end[1]) + " (" + W.end[0] + "), " + signPct(W.end[1] / W.start[1] - 1) + ". Each driver in points of the January price (Shapley decomposition); green lowered the price, orange raised it.";
  view("c-soa-wf", hs => hbar(hs, W.steps.map(s => ({label: s[0], value: Math.abs(s[1]) * 100, color: s[1] < 0 ? "var(--s3)" : "var(--s2)", note: ppt(s[1]) + (s[1] > 0 ? " (pushed price up)" : "") + " · " + s[2]})), {fmt: v => v.toFixed(0) + " pt", valueLabel: "of the Jan price"}),
    hs => table(hs, [{label: "Driver", get: r => r[0]}, {label: "Points of Jan price", n: 1, get: r => ppt(r[1])}, {label: "Detail", get: r => r[2]}], W.steps));
  const drivers = [...new Set([...C["III.7"].panels, ...C["III.8"].panels].flatMap(p => p.steps.map(s => s[0])))];
  const P78 = [...C["III.7"].panels, ...C["III.8"].panels];
  table($("#soa-labwf"), [{label: "", get: p => p.title}, {label: "Jan", n: 1, get: p => usd2(p.start[1])}, {label: "Nov", n: 1, get: p => usd2(p.end[1])}, {label: "Change", n: 1, get: p => signPct(p.end[1] / p.start[1] - 1)},
    ...drivers.map(dn => ({label: dn, n: 1, get: p => { const s = p.steps.find(q => q[0] === dn); return s ? ppt(s[1]) : ""; }}))], P78);
  // ---- model age
  const A = C["II.8"], AL = A.series.map((s, i) => ({name: s.name, color: ["var(--s1)", "var(--s3)", "var(--s4)", "var(--s2)", "var(--muted)"][i], values: A.x.map(m => ((s.pts.find(p => p[0] === m) || [])[1] || 0) * 100)}));
  legend("lg-soa-age", AL.map(L => ({name: L.name, color: L.color, kind: "dot"})));
  view("c-soa-age", hs => stackCols(hs, A.x, [...AL].reverse(), {height: 300, max: 100, yFmt: v => v.toFixed(0) + "%", xLab: soaMon, tip: d => fmtMonth(T(d))}),
    hs => table(hs, [{label: "Month", get: r => r.d}, ...AL.map(L => ({label: L.name, n: 1, get: r => p100(L.values[r.i], 0)}))], A.x.map((d, i) => ({d, i})).reverse()));
  // ---- price by task
  const G = Object.fromEntries((C["III.9"].legend || []).map(([n, k]) => [k, n])), tasks = [...C["III.9"].pts].sort((a, b) => b[1] - a[1]);
  const gc = mixColours(Object.values(G));
  view("c-soa-task", hs => hbar(hs, tasks.map(t => ({label: t[0], value: t[1], color: gc[G[t[3]]] || "var(--s1)", note: (G[t[3]] || "") + " · " + pct(t[2], 1) + " of classified tokens"})), {fmt: usd2, valueLabel: "per 1M tokens", max: undefined}),
    hs => table(hs, [{label: "Task", get: t => t[0]}, {label: "Group", get: t => G[t[3]] || ""}, {label: "$ / 1M", n: 1, get: t => usd2(t[1])}, {label: "Share of tokens", n: 1, get: t => pct(t[2], 1)}, {label: "Requests (sample)", n: 1, get: t => t[4].toLocaleString()}], tasks));
  // ---- heat tables
  soaHeat($("#soa-labag"), C["I.3b"].cols.map(soaMon), C["I.3b"].rows, v => pct(v, 0));
  soaHeat($("#soa-labtask"), C["I.7"].cols, C["I.7"].rows, v => pct(v, 0));
  // ---- benchmarks vs usage
  const iq = [...C["II.6"].pts].sort((a, b) => b[1] - a[1]);
  table($("#soa-iq"), [{label: "Model", get: r => r[0]}, {label: "Lab", get: r => r[5]}, {label: "AA index", n: 1, get: r => r[1].toFixed(1)}, {label: "Token share", n: 1, get: r => pct(r[2], 2)}, {label: "Spend share", n: 1, get: r => pct(r[3], 2)}], iq);
  const S5 = C["III.5"];
  table($("#soa-succ"), [{label: "Family", get: r => r[0]}, {label: S5.a, n: 1, get: r => usd2(r[1])}, {label: S5.b, n: 1, get: r => usd2(r[2])}, {label: "Change", n: 1, get: r => signPct(r[2] / r[1] - 1)}], S5.rows);
  table($("#soa-yoy"), C["M.1"].cols.map((c, j) => ({label: c || "", n: j > 0 ? 1 : 0, get: r => r[j]})), C["M.1"].rows);
}

/* ================================================================ OpenCode Data: coding-agent tokens */
let OC = null;
const tT = v => v == null ? "–" : v >= 10 ? v.toFixed(1) + "T" : v >= 1 ? v.toFixed(2) + "T" : (v * 1000).toFixed(0) + "B";
const kU = v => v == null ? "–" : v >= 1e6 ? (v / 1e6).toFixed(2) + "M" : (v / 1e3).toFixed(0) + "k";
async function loadOpencode() {
  OC = await api("/api/opencode");
  if (!OC.days.length) { $("#oc-tiles").textContent = "No OpenCode data - run opencode-data/oc_update.py."; return; }
  $("#oc-first").textContent = fmtDate(T(OC.days[0]));
  $("#oc-run").textContent = OC.meta.last_run ? "last scraped " + OC.meta.last_run + " (page updated " + (OC.meta.updatedAt || "").replace("T", " ").slice(0, 16) + " UTC)" : "";
  ["#oc-detail", "#oc-meas"].forEach(id => $(id).addEventListener("change", drawOcMix));
  const full = OC.days.map((d, i) => i).filter(i => !OC.partial.includes(OC.days[i]));
  const lastI = full[full.length - 1], l7 = full.slice(-7), p7 = full.slice(-14, -7);
  const s7 = (arr, ix) => sum(ix.map(i => arr[i] || 0));
  const host = $("#oc-tiles"); host.replaceChildren();
  const tile = (t, v, sub) => { const a = h("div", {class: "tile"}, host); h("div", {class: "t"}, a, t); h("div", {class: "v"}, a, v); h("div", {class: "s"}, a, sub); };
  const t7 = s7(OC.total_tokens, l7), tp = s7(OC.total_tokens, p7);
  tile("Tokens, last 7 days", tT(t7), p7.length === 7 ? (t7 >= tp ? "+" : "") + ((t7 / tp - 1) * 100).toFixed(0) + "% vs prior 7 days" : "");
  tile("Tokens on " + dShort(OC.days[lastI]), tT(OC.total_tokens[lastI]), "latest full UTC day");
  tile("Daily users, summed over models", kU(OC.total_users[lastI]), dShort(OC.days[lastI]) + " (double-counts multi-model users)");
  const mk = OC.makers.filter(x => !/^Other/.test(x.name));
  if (mk.length) tile("Top maker, last 7 days", mk[0].name, (s7(mk[0].values, l7) / t7 * 100).toFixed(0) + "% of tokens");
  const meta = OC.makers.find(x => x.name === "Meta");
  if (meta) tile("Meta (Muse Spark) share", p100(s7(meta.values, l7) / t7 * 100), "of tokens, last 7 days");
  drawOcMix();
  // daily users, stacked by model
  const ULs = topLayers(OC.user_models, 6, "Other models"), uc = mixColours(ULs.map(L => L.name));
  ULs.forEach(L => L.color = uc[L.name]);
  const fd = full.map(i => OC.days[i]), pick = L => ({...L, values: full.map(i => L.values[i])});
  legend("lg-oc-users", ULs.map(L => ({name: L.name, color: L.color, kind: "dot"})));
  view("c-oc-users", hst => stackCols(hst, fd, [...ULs].reverse().map(pick), {height: 300, yFmt: kU, tip: d => fmtDate(T(d)), xLab: dShort}),
    hst => table(hst, [{label: "Day", get: r => r.d}, {label: "Sum over models", n: 1, get: r => kU(OC.total_users[r.i])}, ...ULs.map(L => ({label: L.name, n: 1, get: r => kU(L.values[r.i])}))], full.map(i => ({d: OC.days[i], i})).reverse()));
  const S = OC.snapshot || {};
  const num = v => v === "" || v == null ? null : +v;
  const ret = (S.retention || []).map(r => ({...r, rate: num(r.rate), n: num(r.eligibleUserWeeks)})).sort((a, b) => b.rate - a.rate);
  $("#oc-ret-sub").textContent = "Share of a model's users in one week who use it again the next week. Snapshot " + (OC.snapshot_as_of || "") + ".";
  const rc = mixColours([...new Set(ret.map(r => r.author))]);
  view("c-oc-ret", hst => hbar(hst, ret.map(r => ({label: r.name || r.key, value: r.rate, color: rc[r.author], note: r.author + " · " + kU(r.n) + " user-weeks"})), {fmt: v => v == null ? "–" : v.toFixed(1) + "%", valueLabel: "retained next week"}),
    hst => table(hst, [{label: "Model", get: r => r.name || r.key}, {label: "Maker", key: "author"}, {label: "Retention", n: 1, get: r => r.rate.toFixed(1) + "%"}, {label: "User-weeks", n: 1, get: r => kU(r.n)}], ret));
  const cost = (S.session_cost || []).map(r => ({key: r.key, cost: num(r.cost), tok: num(r.tokens)})).sort((a, b) => b.cost - a.cost);
  view("c-oc-cost", hst => hbar(hst, cost.map(r => ({label: r.key, value: r.cost, color: "var(--s1)", note: (r.tok / 1e6).toFixed(1) + "M tokens per session"})), {fmt: v => v == null ? "–" : "$" + (v < 0.1 ? v.toFixed(3) : v.toFixed(2)), valueLabel: "per session"}),
    hst => table(hst, [{label: "Model", key: "key"}, {label: "Cost / session", n: 1, get: r => "$" + r.cost.toFixed(4)}, {label: "Tokens / session", n: 1, get: r => (r.tok / 1e6).toFixed(2) + "M"}], cost));
  const CN = {CN: "China", US: "United States", IN: "India", DE: "Germany", BR: "Brazil", JP: "Japan", RU: "Russia", ID: "Indonesia", SG: "Singapore", FR: "France", ES: "Spain", HK: "Hong Kong", VN: "Vietnam", NL: "Netherlands", GB: "United Kingdom", KR: "South Korea", TW: "Taiwan", CA: "Canada", TR: "Turkey", PL: "Poland", IT: "Italy", UA: "Ukraine", AU: "Australia", MX: "Mexico"};
  const geo = (S.country || []).map(r => ({c: r.key, rank: num(r.rank), tok: num(r.tokens), sh: num(r.share)})).sort((a, b) => a.rank - b.rank);
  view("c-oc-geo", hst => hbar(hst, geo.slice(0, 15).map(r => ({label: CN[r.c] || r.c, value: r.sh, color: "var(--s3)", note: tT(r.tok) + " tokens"})), {fmt: v => v == null ? "–" : v.toFixed(1) + "%", valueLabel: "share of tokens"}),
    hst => table(hst, [{label: "#", key: "rank"}, {label: "Country", get: r => CN[r.c] || r.c}, {label: "Tokens", n: 1, get: r => tT(r.tok)}, {label: "Share", n: 1, get: r => r.sh.toFixed(1) + "%"}], geo));
  const price = Object.fromEntries((S.token_price || []).map(r => [r.key, r])), cache = Object.fromEntries((S.cache || []).map(r => [r.key, r]));
  const board = (S.leaderboard_weekly || []).map(r => ({...r, rank: num(r.rank), tokens: num(r.tokens), change: num(r.change)})).sort((a, b) => a.rank - b.rank);
  table($("#oc-board"), [{label: "#", key: "rank"}, {label: "Model", get: r => r.name || r.key}, {label: "Maker", key: "author"},
    {label: "Tokens, 7 days", n: 1, get: r => tT(r.tokens / 1000)}, {label: "vs prior week", n: 1, get: r => r.change == null ? "new" : (r.change > 0 ? "+" : "") + r.change + "%"},
    {label: "$ / 1M in · out", n: 1, get: r => price[r.key] ? "$" + (+price[r.key].input).toFixed(2) + " · $" + (+price[r.key].output).toFixed(2) : "–"},
    {label: "Cached input", n: 1, get: r => cache[r.key] ? (+cache[r.key].ratio).toFixed(1) + "%" : "–"}], board);
}
function drawOcMix() {
  const det = $("#oc-detail").value, meas = $("#oc-meas").value;
  const src = det === "maker" ? OC.makers : OC.models;
  const full = OC.days.map((d, i) => i).filter(i => !OC.partial.includes(OC.days[i]));
  let layers = topLayers(src, det === "maker" ? 6 : 7, det === "maker" ? "Other makers" : "Other models");
  const col = mixColours(layers.map(L => L.name));
  layers.forEach(L => L.color = col[L.name]);
  const tot = OC.total_tokens;
  if (meas === "share") layers = layers.map(L => ({...L, values: L.values.map((v, i) => v == null || !tot[i] ? null : v / tot[i] * 100)}));
  const fmt = meas === "share" ? (v => v.toFixed(0) + "%") : tT;
  const what = det === "maker" ? "model maker" : "model";
  $("#oc-mix-title").textContent = meas === "share" ? "Share of OpenCode tokens by " + what : "OpenCode tokens per day by " + what;
  $("#oc-mix-sub").textContent = (det === "model" ? "OpenCode publishes its current top 9 models per day plus an Other bucket, so a model that has left the top 9 sits in Other. " : "OpenCode groups makers outside its top 8 as Other. ") + "Full UTC days only.";
  const fd = full.map(i => OC.days[i]), pick = L => ({...L, values: full.map(i => L.values[i])});
  legend("lg-oc-mix", layers.map(L => ({name: L.name, color: L.color, kind: "dot"})));
  view("c-oc-mix", hst => stackCols(hst, fd, [...layers].reverse().map(pick), {height: 340, max: meas === "share" ? 100 : undefined, yFmt: fmt, tip: d => fmtDate(T(d)), xLab: dShort}),
    hst => table(hst, [{label: "Day", get: r => r.d}, {label: "Total", n: 1, get: r => tT(tot[r.i])},
      ...layers.map(L => ({label: L.name, n: 1, get: r => L.values[r.i] == null ? "–" : (meas === "share" ? L.values[r.i].toFixed(1) + "%" : tT(L.values[r.i]))}))], full.map(i => ({d: OC.days[i], i})).reverse()));
}

/* ================================================================ Menlo Ventures: enterprise AI spend (annual survey) */
const MV_COL = {Anthropic: "var(--s4)", OpenAI: "var(--s1)", Google: "var(--s2)", "Meta Llama": "var(--s3)", Other: "var(--s5)"};
const bnB = v => v == null ? "–" : "$" + (v >= 10 ? v.toFixed(1) : v.toFixed(1)) + "B";
async function loadMenlo() {
  const RD = Promise.all([api("/api/ramp").catch(() => null), api("/api/databricks").catch(() => null)]);  // slow on the hosted copy: fills the comparison table last
  const M = await api("/api/menlo");
  const X = M.metrics; if (!X.llm_api_share) { $("#mv-tiles").textContent = "No Menlo data - see menlo-enterprise-ai/menlo_points.csv."; return; }
  const st = M.status || {};
  $("#mv-status").textContent = st.not_in_data && st.not_in_data.length ? `New Menlo report not yet transcribed: ${st.not_in_data.map(n => n.title).join("; ")}.` : (st.checked ? `Checked for new reports ${st.checked.slice(0, 10)}: none missing.` : "");
  const get = (m, cat, per) => (X[m] || []).find(r => r.category === cat && String(r.period) === String(per))?.value;
  // tiles
  const host = $("#mv-tiles"); host.replaceChildren();
  const tile = (t, v, d, s, cls) => { const a = h("div", {class: "tile"}, host); h("div", {class: "t"}, a, t); h("div", {class: "v"}, a, v); if (d) { const dd = h("div", {class: "d"}, a); h("span", {class: cls || "up"}, dd, d[0]); dd.appendChild(document.createTextNode(" " + d[1])); } h("div", {class: "s"}, a, s); };
  tile("Enterprise AI deployment spend", bnB(get("deployment_spend", "Total", 2026)), [`▲ ${(get("deployment_spend", "Total", 2026) / get("deployment_spend", "Total", 2025)).toFixed(1)}×`, "vs 2025 (Menlo's multiple)"], "Annualised run rate at Sep 2026, not a full-year total. Menlo doesn't say whether 2025 is a run rate or full year, so treat 5.4× as an upper bound.");
  tile("Anthropic share of enterprise LLM API spend", get("llm_api_share", "Anthropic", 2026) + "%", ["▲ " + pp(get("llm_api_share", "Anthropic", 2026) - get("llm_api_share", "Anthropic", 2025)), `vs 2025 · OpenAI ${get("llm_api_share", "OpenAI", 2026)}%, Google ${get("llm_api_share", "Google", 2026)}%`], "2026 survey, spend-weighted");
  const fl = ["API", "First-party apps"].reduce((s, c) => s + get("frontier_lab_spend", c, 2026), 0), tot = fl + get("frontier_lab_spend", "Everyone else", 2026);
  tile("Frontier labs' share of deployment spend", Math.round(fl / tot * 100) + "%", ["▲ +19.0pp", "vs 2025 (50%)"], `Anthropic + OpenAI + Google: ${bnB(fl)} of ${bnB(tot)}`);
  tile("Open-source share of tokens vs spend", get("tier_token_share", "Open-source", "Q3 2026") + "% / " + get("tier_spend_share", "Open-source", "Q3 2026") + "%",
    ["▲ " + pp(get("tier_token_share", "Open-source", "Q3 2026") - get("tier_token_share", "Open-source", "Q3 2025")), "tokens vs Q3 2025"], `Avg price $${get("price_per_m", "Open-source", "Sep 2026")} vs $${get("price_per_m", "Closed-source", "Sep 2026")} per M (closed)`);

  // three sources side by side (Menlo now; Ramp and Databricks rows when they arrive)
  $("#mv-tri").textContent = "Loading Ramp and Databricks…";
  RD.then(([R, D]) => {
  const tri = [];
  tri.push({src: "Menlo Ventures", what: "Enterprise LLM API spend share (survey, spend-weighted)", when: "2026 survey (Sep)", a: get("llm_api_share", "Anthropic", 2026), o: get("llm_api_share", "OpenAI", 2026), g: get("llm_api_share", "Google", 2026)});
  if (R && R.weeks && R.weeks.length) {
    const i = R.weeks.length - 1, S = R.by.token_spend, V = R.by.token_volume, ts = sum(R.makers.map(m => S[m][i])), tv = sum(R.makers.map(m => V[m][i]));
    tri.push({src: "Ramp", what: "Billed API spend share (firms on Ramp Token Spend Management)", when: "Week ending " + wkEnd(T(R.weeks[i])), a: S.Anthropic[i] / ts * 100, o: S.OpenAI[i] / ts * 100, g: S.Google[i] / ts * 100});
    tri.push({src: "Ramp", what: "Token share, same firms", when: "Week ending " + wkEnd(T(R.weeks[i])), a: V.Anthropic[i] / tv * 100, o: V.OpenAI[i] / tv * 100, g: V.Google[i] / tv * 100});
  }
  if (D && D.weeks && D.weeks.length) {
    const i = D.weeks.length - 1, ms = (c, g) => sum((D.charts[c].groups.find(x => x.group === g)?.labels || []).map(l => l.values[i] || 0));
    tri.push({src: "Databricks", what: "Wallet share at list prices, proprietary models (Unity Gateway)", when: "Week of " + fmtDate(T(D.weeks[i])), a: ms("wallet_share_prop", "Anthropic"), o: ms("wallet_share_prop", "OpenAI"), g: null, gnote: `${ms("wallet_share_prop", "Other proprietary").toFixed(1)}% Gemini + Grok`});
    tri.push({src: "Databricks", what: "Token share, proprietary models", when: "Week of " + fmtDate(T(D.weeks[i])), a: ms("token_share_prop", "Anthropic"), o: ms("token_share_prop", "OpenAI"), g: null, gnote: `${ms("token_share_prop", "Other proprietary").toFixed(1)}% Gemini + Grok`});
  }
  table($("#mv-tri"), [{label: "Source", key: "src"}, {label: "Measure", key: "what"}, {label: "As of", key: "when"}, {label: "Anthropic", n: 1, get: r => p100(r.a)}, {label: "OpenAI", n: 1, get: r => p100(r.o)},
    {label: "Google", n: 1, get: r => r.g != null ? p100(r.g) : r.gnote || "–"}, {label: "Anthropic ÷ OpenAI", n: 1, get: r => (r.a / r.o).toFixed(2) + "×"}], tri);
  });

  // API share by year (stacked)
  const per = ["2023", "2024", "mid-2025", "2025", "2026"], labs = ["Anthropic", "OpenAI", "Google", "Meta Llama", "Other"];
  const L = labs.map(c => ({name: c, color: MV_COL[c], values: per.map(p => get("llm_api_share", c, p) ?? null)}));
  legend("lg-mv-api", L.map(l => ({name: l.name, color: l.color, kind: "dot"})));
  const rowsA = X.llm_api_share;
  view("c-mv-api", hst => stackCols(hst, per, L, {height: 300, yFmt: v => p100(v, 0), max: 100, xLab: p => p, tip: p => p === "mid-2025" ? "Mid-2025 (top three only)" : p}),
    hst => table(hst, [{label: "Period", key: "period"}, {label: "Lab", key: "category"}, {label: "Share", n: 1, get: r => r.value + "%"}, {label: "Report", key: "report"}, {label: "Where", key: "where"}], rowsA));
  const sp = X.deployment_spend.map(r => ({key: r.period, label: String(r.period) + (r.period == 2026 ? " (Sep run rate)" : ""), value: r.value, color: "var(--s1)", note: r.where}));
  view("c-mv-spend", hst => hbar(hst, sp, {fmt: bnB, valueLabel: "deployment spend"}),
    hst => table(hst, [{label: "Year", key: "period"}, {label: "USD bn", n: 1, key: "value"}, {label: "Where", key: "where"}], X.deployment_spend));
  // categories
  const cats = [...new Set(X.spend_by_category.map(r => r.category))];
  const cr = cats.map(c => ({key: c, label: c, value: get("spend_by_category", c, 2026), tick: get("spend_by_category", c, 2025),
    color: /Training/.test(c) ? "var(--s3)" : /Foundation|infrastructure/.test(c) ? "var(--s1)" : "var(--s2)", note: `2025 ${bnB(get("spend_by_category", c, 2025))} → 2026 ${bnB(get("spend_by_category", c, 2026))} (${(get("spend_by_category", c, 2026) / get("spend_by_category", c, 2025)).toFixed(1)}×)`}));
  view("c-mv-cat", hst => hbar(hst, cr, {fmt: bnB, tickLabel: "2025", valueLabel: "2026"}),
    hst => table(hst, [{label: "Category", key: "label"}, {label: "2025", n: 1, get: r => bnB(r.tick)}, {label: "2026", n: 1, get: r => bnB(r.value)}, {label: "Growth", n: 1, get: r => (r.value / r.tick).toFixed(1) + "×"}], cr));
  // tiers
  const tiers = ["Frontier", "Mid-tier", "Small", "Older models", "Specialized", "Open-source"], TC = ["var(--s4)", "var(--s2)", "var(--s5)", "var(--muted)", "var(--ink-2)", "var(--s3)"];
  const cols = ["Spend Q3 '25", "Spend Q3 '26", "Tokens Q3 '25", "Tokens Q3 '26"], src = [["tier_spend_share", "Q3 2025"], ["tier_spend_share", "Q3 2026"], ["tier_token_share", "Q3 2025"], ["tier_token_share", "Q3 2026"]];
  const TL = tiers.map((t, i) => ({name: t, color: TC[i], values: src.map(([m, p]) => get(m, t, p) ?? 0)}));
  legend("lg-mv-tier", TL.map(l => ({name: l.name, color: l.color, kind: "dot"})));
  view("c-mv-tier", hst => stackCols(hst, cols, TL, {height: 300, yFmt: v => p100(v, 0), max: 100, xLab: c => c, tip: c => c}),
    hst => table(hst, [{label: "Tier", key: "name"}].concat(cols.map((c, j) => ({label: c, n: 1, get: r => r.values[j] + "%"}))), TL));
  // apps
  const ar = X.app_spend.map(r => ({key: r.category, label: r.category, value: r.value, color: r.category === "Coding" ? "var(--s4)" : "var(--s1)",
    note: (get("app_growth", r.category, 2026) ? `+${get("app_growth", r.category, 2026)}× y/y` : "new in 2026")}));
  view("c-mv-app", hst => hbar(hst, ar, {fmt: bnB, valueLabel: "2026 spend"}),
    hst => table(hst, [{label: "Category", key: "label"}, {label: "USD bn", n: 1, get: r => r.value.toFixed(1)}, {label: "Growth", n: 1, key: "note"}], ar));
  // other readings
  const other = ["enterprise_adoption", "spend_vs_plan", "funding_source", "ai_native_share", "monthly_tokens", "price_per_m", "builder_adoption", "coding_spend", "coding_share", "development_spend"]
    .flatMap(m => (X[m] || []).map(r => ({...r, metric: m})));
  const unit = r => r.unit === "pct" ? r.value + "%" : r.unit === "x" ? r.value + "×" : r.unit === "usd_b" ? bnB(r.value) : r.unit === "usd" ? "$" + r.value.toFixed(2) : r.unit === "quadrillion" ? r.value + " quadrillion / month" : r.value;
  const nm = {enterprise_adoption: "Enterprise adoption", spend_vs_plan: "2026 spend vs 2025", funding_source: "Who funds incremental AI spend", ai_native_share: "AI-native vendors' share", monthly_tokens: "Monthly API tokens", price_per_m: "Avg price per M tokens", builder_adoption: "AI builders using", coding_spend: "Coding market split", coding_share: "Code-generation share (mid-2025)", development_spend: "Model development spend"};
  table($("#mv-other"), [{label: "Measure", get: r => nm[r.metric] || r.metric}, {label: "Item", key: "category"}, {label: "Period", key: "period"}, {label: "Value", n: 1, get: unit}, {label: "Where", key: "where"}], other);
}

/* ================================================================ Anthropic Economic Index: first-party API use */
async function loadAei() {
  const A = await api("/api/aei");
  if (!A.periods.length) { $("#aei-tiles").textContent = "No AEI data yet - run anthropic-economic-index/aei_update.py."; return; }
  const P = A.periods, n = P.length, last = n - 1, O = A.overall;
  const plab = p => p.schema === "monthly" ? MON[+p.period_start.slice(5, 7) - 1] + " " + p.period_start.slice(0, 4) : "Week of " + dShort(p.period_start) + " " + p.period_start.slice(0, 4);
  const pmid = p => T(p.period_start) + (p.schema === "monthly" ? 14 : 3) * 864e5;
  $("#aei-run").textContent = A.last_run ? "last checked " + A.last_run.replace("T", " ").slice(0, 16) : "";
  const v = (m, i) => (O[m] || [])[i];
  // tiles: latest vs previous period in the same regime
  const host = $("#aei-tiles"); host.replaceChildren();
  const tile = (t, val, m, fmtD, s) => {
    const a = h("div", {class: "tile"}, host); h("div", {class: "t"}, a, t); h("div", {class: "v"}, a, val);
    if (m && v(m, last - 1) != null && P[last - 1].schema === P[last].schema) { const d = v(m, last) - v(m, last - 1), dd = h("div", {class: "d"}, a); h("span", {class: Math.abs(d) < 0.05 ? "" : d > 0 ? "up" : "down"}, dd, fmtD(d)); dd.appendChild(document.createTextNode(" vs " + plab(P[last - 1]))); }
    h("div", {class: "s"}, a, s); const sp = m ? spark((O[m] || []).slice(-6), "var(--s1)") : null; if (sp) a.appendChild(sp);
  };
  const ppd = d => (d >= 0 ? "▲ " : "▼ ") + pp(d);
  tile("API use that is work", p100(v("use_case_work_pct", last)), "use_case_work_pct", ppd, plab(P[last]) + ` · personal ${p100(v("use_case_personal_pct", last))}`);
  tile("Automation share of API use", p100(v("automation_pct", last)), "automation_pct", ppd, plab(P[last]) + " · directive + feedback loop");
  const cm = A.occupations.find(o => o.group === "Computer and Mathematical");
  if (cm) tile("Computer & math occupations' share", p100(cm.values[last]), null, null, `${plab(P[last])} · ${p100(cm.values[last - 2])} in ${plab(P[last - 2])} incl. Claude Code`);
  tile("Task time: human alone vs with AI", (v("human_only_time_mean", last) || 0).toFixed(1) + " h → " + (v("human_with_ai_time_mean", last) || 0).toFixed(1) + " min", null, null, plab(P[last]) + ` · AI autonomy ${(v("ai_autonomy_mean", last) || 0).toFixed(2)} / 5`);

  // automation vs augmentation (break mark between regimes)
  const brk = P.findIndex((p, i) => i && p.schema !== P[i - 1].schema);
  const marks = brk > 0 ? [{x: (pmid(P[brk - 1]) + pmid(P[brk])) / 2, label: "Claude Code excluded →"}] : [];
  const line = (m, name, color) => ({name, color, markers: true, points: P.map((p, i) => ({x: pmid(p), y: v(m, i) ?? null}))});
  const AU = [line("automation_pct", "Automation", "var(--s4)"), line("augmentation_pct", "Augmentation", "var(--s1)")];
  $("#aei-auto-sub").textContent = A.notes.automation || "";
  legend("lg-aei-auto", AU.map(s => ({name: s.name, color: s.color})));
  const ptab = (cols) => hst => table(hst, [{label: "Period", get: i => plab(P[i])}, {label: "Release", get: i => P[i].release.replace("release_", "")}].concat(cols), P.map((_, i) => i).reverse());
  view("c-aei-auto", hst => lineChart(hst, AU, {height: 280, yFmt: v => p100(v, 0), yMin: 0, yMax: 100, mode: "cross", endLabels: false, marks, title: x => plab(P.find(p => pmid(p) === x) || P[0])}),
    ptab(AU.map(s => ({label: s.name, n: 1, get: i => p100(s.points[i].y)}))));
  const UC = [line("use_case_work_pct", "Work", "var(--s1)"), line("use_case_personal_pct", "Personal", "var(--s2)"), line("use_case_coursework_pct", "Coursework", "var(--s3)")];
  legend("lg-aei-use", UC.map(s => ({name: s.name, color: s.color})));
  view("c-aei-use", hst => lineChart(hst, UC, {height: 280, yFmt: v => p100(v, 0), yMin: 0, mode: "cross", endLabels: false, marks, title: x => plab(P.find(p => pmid(p) === x) || P[0])}),
    ptab(UC.map(s => ({label: s.name, n: 1, get: i => p100(s.points[i].y)}))));

  // occupations
  const sp = $("#aei-occ-p"), sc = $("#aei-occ-c");
  if (!sp.options.length) {
    P.forEach((p, i) => { h("option", {value: i}, sp, plab(p)); h("option", {value: i}, sc, plab(p)); });
    sp.value = last; sc.value = last - 1;
    [sp, sc].forEach(s => s.addEventListener("change", drawOcc));
  }
  function drawOcc() {
    const i = +sp.value, j = +sc.value, cross = P[i].schema !== P[j].schema;
    $("#aei-occ-sub").textContent = `Share of all sampled API records by SOC major group (unclassified records stay in the total). Bar = ${plab(P[i])}, tick = ${plab(P[j])}.` +
      (cross ? " These two periods straddle the Claude Code break, so the gap is mostly a definition change." : "") + " Older releases are derived from O*NET task shares; the latest release publishes the groups directly.";
    const rows = A.occupations.filter(o => o.values[i] != null).sort((a, b) => b.values[i] - a.values[i]).map(o => ({key: o.group, label: o.group, value: o.values[i], tick: o.values[j], color: "var(--s1)",
      note: `${plab(P[j])}: ${p100(o.values[j])}`}));
    view("c-aei-occ", hst => hbar(hst, rows, {fmt: v => p100(v, 1), tickLabel: plab(P[j]), valueLabel: plab(P[i])}),
      hst => table(hst, [{label: "Occupation group", key: "group"}].concat(P.map((p, k) => ({label: plab(p), n: 1, get: o => p100(o.values[k])}))), A.occupations));
  }
  drawOcc();

  // collaboration patterns
  const CP = [["directive", "Directive", "var(--s4)"], ["feedback_loop", "Feedback loop", "var(--s2)"], ["task_iteration", "Task iteration", "var(--s1)"], ["learning", "Learning", "var(--s3)"], ["validation", "Validation", "var(--s6)"], ["none", "None / unclear", "var(--muted)"]]
    .map(([k, nm, c]) => ({name: nm, color: c, values: P.map((_, i) => v(`collaboration_${k}_pct`, i) ?? 0)}));
  legend("lg-aei-collab", CP.map(l => ({name: l.name, color: l.color, kind: "dot"})));
  const lab = P.map(plab);
  view("c-aei-collab", hst => stackCols(hst, lab, CP, {height: 300, yFmt: v => p100(v, 0), max: 100, xLab: s => s.replace("Week of ", ""), tip: s => s}),
    hst => table(hst, [{label: "Pattern", key: "name"}].concat(lab.map((l, i) => ({label: l, n: 1, get: r => p100(r.values[i])}))), CP));
  // task size table + small chart
  const TM = [["human_only_time_mean", "Human alone (hours)", x => x.toFixed(2)], ["human_with_ai_time_mean", "Human with AI (minutes)", x => x.toFixed(1)], ["ai_autonomy_mean", "AI autonomy (1–5)", x => x.toFixed(2)],
    ["human_education_years_mean", "Education the task needs (years)", x => x.toFixed(1)], ["multitasking_pct", "Records with several tasks", x => p100(x)], ["task_success_pct", "Task judged successful", x => p100(x)]];
  const tsr = TM.map(([m, nm, f]) => ({nm, f, vals: P.map((_, i) => v(m, i))}));
  const tt = hst => table(hst, [{label: "Measure", key: "nm"}].concat(P.map((p, i) => ({label: plab(p), n: 1, get: r => r.vals[i] == null ? "–" : r.f(r.vals[i])}))), tsr);
  view("c-aei-time", tt, tt);
  // tasks + requests
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  $("#aei-task-sub").textContent = `Share of ${plab(P[last])} API records by O*NET task. Tick = ${plab(P[last - 1])}.`;
  const tr = A.tasks.slice(0, 15).map(t => ({key: t.task, label: cap(t.task), value: t.values[last], tick: t.values[last - 1], color: "var(--s1)", note: cap(t.task)}));
  view("c-aei-task", hst => hbar(hst, tr, {fmt: v => p100(v, 2), tickLabel: plab(P[last - 1]), valueLabel: "share of records"}),
    hst => table(hst, [{label: "Task", get: t => cap(t.task)}].concat(P.map((p, i) => ({label: plab(p), n: 1, get: t => p100(t.values[i], 2)}))), A.tasks));
  const rr = A.requests.map(r => ({key: r.request, label: r.request, value: r.pct, color: "var(--s2)"}));
  view("c-aei-req", hst => hbar(hst, rr, {fmt: v => p100(v, 1), valueLabel: "share of records"}),
    hst => table(hst, [{label: "Request topic", key: "request"}, {label: "Share", n: 1, get: r => p100(r.pct)}], A.requests));
}

/* ================================================================ token economics (fin, "AI Semiconductor Endgame IV") */
let TE = null;
const TE_CHIP = {B300: "var(--s1)", B200: "var(--s2)", "GB300 NVL72": "var(--s3)", "GB200 NVL72": "var(--s6)", H200: "var(--s4)", H100: "var(--ink-2)",
  MI355X: "var(--s5)", MI325X: "var(--axis)", MI300X: "var(--axis)", "Vera Rubin NVL72": "var(--ink)", TPU7x: "var(--ink-2)"};
const signPct = (v, d = 0) => v == null ? "–" : (v >= 0 ? "+" : "−") + Math.abs(v * 100).toFixed(d) + "%";
/* points [{d, vol, spend}] -> rolling log changes over `weeks` (base = latest point at least weeks*7-3 days earlier) */
function teRoll(pts, weeks) {
  return pts.map((p, i) => {
    const lim = T(p.d) - (weeks * 7 - 3) * 864e5, floor = T(p.d) - (weeks * 7 + 10) * 864e5;
    let b = null; for (let j = i - 1; j >= 0; j--) { const t = T(pts[j].d); if (t <= lim) { if (t >= floor) b = pts[j]; break; } }
    if (!b) return {d: p.d};
    const dv = Math.log(p.vol / b.vol), ds = Math.log(p.spend / b.spend), dp = ds - dv;
    return {d: p.d, base: b.d, dv, ds, dp, el: -dp >= Math.log(1 / 0.95) ? dv / -dp : null};
  });
}
function teSrc(src) {
  if (src === "orb") return (TE.or_billed || []).map(r => ({d: r[0], vol: r[1], spend: r[2]}));
  if (src === "ramp") return (TE.ramp || []).map(r => ({d: r[0], vol: r[1], spend: r[2]}));
  return (TE.openrouter || []).filter(r => r.spend_cached_usd && r.priced_token_share).map(r => ({d: r.as_of, vol: r.total_tokens * r.priced_token_share, spend: r.spend_cached_usd}));
}
function drawTeTiles() {
  const host = $("#te-tiles"); host.replaceChildren();
  const tile = (title, val, sub, extra) => { const a = h("div", {class: "tile"}, host); h("div", {class: "t"}, a, title); h("div", {class: "v"}, a, val); if (extra) a.appendChild(extra); h("div", {class: "s"}, a, sub); return a; };
  const rr = teRoll(teSrc("ramp"), 13).filter(r => r.dv != null), r = rr[rr.length - 1];
  if (r) {
    const d = h("div", {class: "d"}); h("span", {class: r.ds >= 0 ? "up" : "down"}, d, "spend " + signPct(Math.expm1(r.ds)));
    d.appendChild(document.createTextNode(` · tokens ${signPct(Math.expm1(r.dv))} · price ${signPct(Math.expm1(r.dp))}`));
    tile("Usage vs price, 13 weeks (Ramp)", r.el == null ? "–" : r.el.toFixed(2) + "×", `Elasticity, weeks of ${dShort(r.base)} → ${dShort(r.d)}. Above 1 = spend grows as prices fall.`, d);
  }
  const ob = teRoll(teSrc("orb"), 13).filter(r => r.dv != null), q = ob[ob.length - 1];
  if (q) {
    const d = h("div", {class: "d"}); h("span", {class: q.ds >= 0 ? "up" : "down"}, d, "spend " + signPct(Math.expm1(q.ds)));
    d.appendChild(document.createTextNode(` · paid tokens ${signPct(Math.expm1(q.dv))} · price ${signPct(Math.expm1(q.dp))}`));
    tile("Usage vs price, 13 weeks (OpenRouter billed)", q.el == null ? "–" : q.el.toFixed(2) + "×", `Weeks of ${dShort(q.base)} → ${dShort(q.d)}, State of AI 2026 Fig. V.11.`, d);
  }
  const o = (TE.openrouter || []).slice(-1)[0];
  if (o) {
    const d = h("div", {class: "d"}); d.appendChild(document.createTextNode(`${pct(+o.open_spend_share_cached, 0)} of spend (cache-adj.) · ${pct(+o.open_spend_share_list, 0)} at list`));
    tile("Open weights on OpenRouter", pct(o.open_token_share, 0) + " of tokens", `7 days to ${fmtDate(T(o.as_of))}`, d);
  }
  const m = (TE.margin || []).filter(x => x.model === "DeepSeek-V4-Pro" && x.hardware === "b300" && x.tier_tps === 50);
  const ml = m[m.length - 1];
  if (ml) {
    const d = h("div", {class: "d"}); d.appendChild(document.createTextNode(`${usd(ml.rev_per_gpu_hr)}/GPU-hr revenue vs ${usd(ml.tco_per_gpu_hr)} TCO · break-even at ${pct(ml.breakeven_util, 0)} utilisation`));
    tile("DeepSeek V4 Pro gross margin, B300", pct(ml.gm_at_60, 0), `At 60% utilisation, ≥50 tok/s per user · $${ml.rev_per_gw_yr_bn_at_60}B revenue per GW-year`, d);
  }
  if (o && o.prompt_per_completion) {
    const tp = (TE.tpr || []).slice(-1)[0], d = h("div", {class: "d"});
    d.appendChild(document.createTextNode(tp ? `${Math.round(tp[1]).toLocaleString()} tokens per request (week of ${dShort(tp[0])})` : ""));
    tile("Input tokens per output token", (+o.prompt_per_completion).toFixed(0) + " : 1", `OpenRouter, all models, 7 days to ${fmtDate(T(o.as_of))}`, d);
  }
}
function drawTeElastic() {
  const src = $("#te-src").value, win = +$("#te-win").value, P = teSrc(src), R = teRoll(P, win);
  if (!P.length) { $("#c-te-idx").textContent = "No data yet."; return; }
  const b = P[0], idx = P.map(p => ({d: p.d, v: p.vol / b.vol * 100, s: p.spend / b.spend * 100, p: (p.spend / p.vol) / (b.spend / b.vol) * 100}));
  const S1 = [["Tokens", "v", "var(--s1)"], ["Spend", "s", "var(--s4)"], ["Price per token", "p", "var(--s2)"]].map(([nm, k, c]) => ({name: nm, color: c, markers: false, points: idx.map(r => ({x: T(r.d), y: r[k]}))}));
  legend("lg-te-idx", S1.map(s => ({name: s.name, color: s.color})));
  const t0 = fmtDate(T(b.d));
  view("c-te-idx", hst => lineChart(hst, S1, {height: 300, log: true, yFmt: v => v >= 100 ? Math.round(v) : v.toFixed(v < 10 ? 1 : 0), mode: "cross", endLabels: false, title: x => (src === "ramp" ? "Week ending " + wkEnd(x) : src === "orb" ? "Week of " + fmtDate(x) : "7 days to " + fmtDate(x)) + ` (index, ${t0} = 100)`}),
    hst => table(hst, src === "orb"
      ? [{label: "Week of", key: "d"}, {label: "Paid tokens (Jan 5 = 1×)", n: 1, get: r => r.vol.toFixed(2) + "×"}, {label: "Paid spend (Jan 5 = 1×)", n: 1, get: r => r.spend.toFixed(2) + "×"}, {label: "Price per token (Jan 5 = 1×)", n: 1, get: r => (r.spend / r.vol).toFixed(3) + "×"}]
      : [{label: src === "ramp" ? "Week ending" : "7 days to", get: r => src === "ramp" ? wkEndIso(r.d) : r.d}, {label: "Tokens", n: 1, get: r => tokN(r.vol)}, {label: "Spend", n: 1, get: r => usdN(r.spend)}, {label: "$ / M tokens", n: 1, get: r => perM(r.spend / r.vol * 1e6)}], [...P].reverse()));
  const E = R.filter(r => r.dv != null), ys = E.map(r => r.el).filter(v => v != null);
  const S2 = [{name: "Elasticity", color: "var(--s1)", points: E.map(r => ({x: T(r.d), y: r.el, note: `tokens ${signPct(Math.expm1(r.dv))}, price ${signPct(Math.expm1(r.dp))}, spend ${signPct(Math.expm1(r.ds))} since ${r.base}`}))},
    {name: "1 = spend flat", color: "var(--axis)", dash: true, markers: false, points: E.map(r => ({x: T(r.d), y: 1}))}];
  legend("lg-te-el", S2.map(s => ({name: s.name, color: s.color, dash: s.dash})));
  view("c-te-el", hst => lineChart(hst, S2, {height: 300, yFmt: v => v.toFixed(1) + "×", yMin: Math.min(0, ...ys), mode: "cross", endLabels: false, title: x => `${win} weeks to ${fmtDate(x)}`}),
    hst => table(hst, [{label: "To", key: "d"}, {label: "From", key: "base"}, {label: "Tokens", n: 1, get: r => signPct(Math.expm1(r.dv), 1)}, {label: "Price", n: 1, get: r => signPct(Math.expm1(r.dp), 1)},
      {label: "Spend", n: 1, get: r => signPct(Math.expm1(r.ds), 1)}, {label: "Elasticity", n: 1, get: r => r.el == null ? "–" : r.el.toFixed(2)}], [...E].reverse()));
  $("#te-el-note").textContent = src === "orb"
    ? "OpenRouter billed (State of AI 2026, Fig. V.11): what users were actually billed on paid traffic, so caching discounts, provider discounts and fees are in the price. Excludes free models, BYOK, resellers and internal accounts. OpenRouter publishes only the index (week of 5 Jan 2026 = 1×), not levels, and the series stops at the week of 23 Nov 2026; it updates only when OpenRouter revises the report."
    : src === "ramp"
    ? "Ramp: only models with both billed spend and tokens in a week, so tokens and spend cover the same sample. Ramp's customer base grows every month, which inflates tokens and spend alike. The price change and elasticity are cleaner reads than the levels."
    : "OpenRouter: priced tokens only (free variants excluded), list prices with 80% of input billed at the cached rate. Weekly snapshots start in June 2026 (Wayback captures), so the 13-week window has few points yet.";
}
function drawTeOpen() {
  const O = TE.openrouter || [];
  const S = [["Share of tokens", r => r.open_token_share, "var(--s1)"], ["Share of spend, cache-adjusted", r => +r.open_spend_share_cached || null, "var(--s4)"],
    ["Share of spend, all input at list price", r => +r.open_spend_share_list || null, "var(--s4)", true]]
    .map(([nm, f, c, dash]) => ({name: nm, color: c, dash, points: O.map(r => ({x: T(r.as_of), y: f(r), note: `${tok(r.total_tokens)} tokens · ${pct(r.priced_token_share, 0)} priced · ${pct(r.free_tokens / r.total_tokens, 0)} free`}))}));
  legend("lg-te-open", S.map(s => ({name: s.name, color: s.color, dash: s.dash})));
  view("c-te-open", hst => lineChart(hst, S, {height: 320, yFmt: v => pct(v, 0), yMin: 0, yMax: 1, mode: "cross", title: x => "7 days to " + fmtDate(x)}),
    hst => table(hst, [{label: "7 days to", key: "as_of"}, {label: "Tokens", n: 1, get: r => tok(r.total_tokens)}, {label: "Open share of tokens", n: 1, get: r => pct(r.open_token_share)},
      {label: "Open share of spend (cache-adj.)", n: 1, get: r => pct(+r.open_spend_share_cached)}, {label: "Open share of spend (list)", n: 1, get: r => pct(+r.open_spend_share_list)},
      {label: "Spend (cache-adj.)", n: 1, get: r => usdN(r.spend_cached_usd)}, {label: "Priced tokens", n: 1, get: r => pct(r.priced_token_share, 0)}], [...O].reverse()));
}
function drawTeMargin() {
  const model = $("#te-m-model").value, tier = +$("#te-m-tier").value, U = +$("#te-m-util").value;
  const rows = (TE.margin || []).filter(r => r.model === model && r.tier_tps === tier);
  const gm = r => 1 - r.breakeven_util / U, FLOOR = -1;
  const chips = [...new Set(rows.map(r => r.chip))];
  const S = chips.map(c => ({name: c, color: TE_CHIP[c] || "var(--ink-2)", points: rows.filter(r => r.chip === c).map(r => ({x: T(r.as_of), y: Math.max(FLOOR, gm(r)),
    note: `${usd(r.rev_per_gpu_hr)}/GPU-hr vs ${usd(r.tco_per_gpu_hr)} TCO · ${r.framework}${r.disagg ? " disagg" : ""}, conc ${r.conc}, P90 ${r.p90_intvty} tok/s · run ${r.run_date}` + (gm(r) < FLOOR ? " · below −100%, drawn at the floor" : "")}))}));
  legend("lg-te-m", S.map(s => ({name: s.name, color: s.color})));
  const label = (rows[0] || {}).label || model;
  view("c-te-m", hst => lineChart(hst, S, {height: 340, yFmt: v => pct(v, 0), yMin: Math.max(FLOOR, Math.min(0, ...S.flatMap(s => s.points.map(p => p.y)))), yMax: 1, mode: "cross", title: x => `${label} · as of ${fmtDate(x)}`}),
    hst => table(hst, [{label: "As of", key: "as_of"}, {label: "Chip", key: "chip"}, {label: "Revenue / GPU-hr", n: 1, get: r => usd(r.rev_per_gpu_hr)}, {label: "Break-even util.", n: 1, get: r => pct(r.breakeven_util, 0)},
      {label: `GM at ${pct(U, 0)}`, n: 1, get: r => pct(gm(r), 0)}, {label: "Run", key: "run_date"}], [...rows].reverse()));
  const last = rows.length ? rows.map(r => r.as_of).sort().pop() : null, L = rows.filter(r => r.as_of === last).sort((a, b) => gm(b) - gm(a));
  $("#te-m-tbl-title").textContent = last ? `Latest (as of ${fmtDate(T(last))}), by chip, at ${pct(U, 0)} utilisation` : "No runs at this tier";
  table($("#te-m-latest"), [{label: "Chip", key: "chip"}, {label: "Best config", get: r => `${r.framework}${r.disagg ? " (disagg)" : ""}, ${r.precision}, conc ${r.conc}`},
    {label: "P90 tok/s per user", n: 1, key: "p90_intvty"}, {label: "Tok/s per GPU (in / out)", n: 1, get: r => `${Math.round(r.input_tps).toLocaleString()} / ${Math.round(r.output_tps).toLocaleString()}`},
    {label: "Revenue / GPU-hr", n: 1, get: r => usd(r.rev_per_gpu_hr)}, {label: "TCO / GPU-hr", n: 1, get: r => usd(r.tco_per_gpu_hr)}, {label: "Rental / GPU-hr", n: 1, get: r => usd(r.rent_per_gpu_hr)},
    {label: "Break-even util.", n: 1, get: r => pct(r.breakeven_util, 0)}, {label: "Gross margin", n: 1, get: r => pct(gm(r), 0)},
    {label: "Revenue per GW-yr", n: 1, get: r => "$" + (r.rev_per_gw_yr_bn_at_60 * U / 0.6).toFixed(0) + "B"}, {label: "Run date", key: "run_date"}], L);
  const p = L[0];
  $("#te-m-note").textContent = p ? `Prices: median of ${label}'s OpenRouter providers, ${perM(p.price_in_per_m)} in / ${perM(p.price_out_per_m)} out per M tokens` +
    (rows.some(r => r.price_held) ? `; months before ${(TE.margin_prices || []).filter(x => x.model === model).map(x => x.date).sort()[0]} use that first observed price, so the early history shows cost changes only.` : ".") +
    " Fin's reference: open models earn ~60–70% at list price on B300, about $50B of revenue per GW-year. A line that steps up on the same chip is software making the same hardware cheaper." : "";
}
function drawTeAgentic() {
  const tp = TE.tpr || [], O = (TE.openrouter || []).filter(r => r.prompt_per_completion);
  const S = [{name: "Tokens per request", color: "var(--s1)", markers: false, points: tp.map(r => ({x: T(r[0]) + 6 * 864e5, y: r[1]}))},
    {name: "Input per output token (right)", short: "Input ÷ output", color: "var(--s4)", axis: 2, points: O.map(r => ({x: T(r.as_of), y: +r.prompt_per_completion}))}];
  legend("lg-te-tpr", S.map(s => ({name: s.name, color: s.color})));
  view("c-te-tpr", hst => lineChart(hst, S, {height: 300, yFmt: v => v >= 1000 ? (v / 1000).toFixed(v >= 1e4 ? 0 : 1) + "K" : Math.round(v), right: {yFmt: v => Math.round(v) + "×", color: "var(--s4)"}, leftColor: "var(--s1)", mode: "near", endLabels: false}),
    hst => table(hst, [{label: "Week / 7 days to", key: 0}, {label: "Tokens per request", n: 1, get: r => r[1] == null ? "–" : Math.round(r[1]).toLocaleString()}, {label: "Input ÷ output", n: 1, get: r => r[2] == null ? "–" : r[2].toFixed(1)}],
      [...tp.map(r => [r[0], r[1], null]), ...O.map(r => [r.as_of, null, +r.prompt_per_completion])].sort((a, b) => a[0] < b[0] ? 1 : -1)));
  const A = TE.apps || [], B = [["Agents", "var(--s1)"], ["Coding tools", "var(--s2)"], ["Chat & other", "var(--ink-2)"]];
  const tot = r => B.reduce((s, [k]) => s + (r[k] || 0), 0);
  const S2 = B.map(([k, c]) => ({name: k, color: c, points: A.map(r => ({x: T(r.snapshot), y: tot(r) ? (r[k] || 0) / tot(r) : null, note: `${r.n} apps listed · ${tok(tot(r))} tokens`}))}));
  legend("lg-te-app", S2.map(s => ({name: s.name, color: s.color})));
  view("c-te-app", hst => lineChart(hst, S2, {height: 300, yFmt: v => pct(v, 0), yMin: 0, yMax: 1, mode: "cross", endLabels: false, title: x => "Week to " + fmtDate(x)}),
    hst => table(hst, [{label: "Rank", key: "rank"}, {label: "App", key: "app"}, {label: "Type", key: "bucket"}, {label: "Tokens (week)", n: 1, get: r => tok(+r.tokens)}, {label: "Categories", key: "categories"}], TE.apps_last || []));
}
function drawTokenEcon() { drawTeTiles(); drawTeElastic(); drawTeOpen(); drawTeMargin(); drawTeAgentic(); }
async function loadTokenEcon() {
  TE = await api("/api/tokenecon");
  const sel = $("#te-m-model"), seen = new Set();
  (TE.margin || []).forEach(r => { if (!seen.has(r.model)) { seen.add(r.model); h("option", {value: r.model}, sel, r.label); } });
  ["#te-src", "#te-win"].forEach(id => $(id).addEventListener("change", drawTeElastic));
  ["#te-m-model", "#te-m-tier", "#te-m-util"].forEach(id => $(id).addEventListener("change", drawTeMargin));
  drawTokenEcon();
}

/* ================================================================ Price of thought (Epoch AI replication + update) */
let POTD = null;
const potUsd = v => v == null ? "–" : v >= 100 ? "$" + Math.round(v).toLocaleString() : v >= 1 ? "$" + v.toFixed(2) : "$" + (+v.toPrecision(2)).toString();
const perQ = v => v == null ? "–" : v.toFixed(1) + "%";
const perYr = q => q == null ? "–" : (1 / (1 - q / 100) ** 4).toFixed(0) + "×";
const potName = b => (POTD.labels || {})[b] || b;
function drawPotTiles() {
  const host = $("#pot-tiles"); host.replaceChildren();
  const A = POTD.averages, S = POTD.post_sota_avg;
  const tile = (t, v, d, sub) => { const a = h("a", {class: "tile", href: "#pot"}, host); h("div", {class: "t"}, a, t); h("div", {class: "v"}, a, v);
    if (d) h("div", {class: "d"}, a, d); h("div", {class: "s"}, a, sub); };
  tile("Cost of a fixed score, fall per quarter", perQ(A.upd.model_free), `≈${perYr(A.upd.model_free)} cheaper per year · Epoch: ${perQ(A.rep.model_free)} (${perYr(A.rep.model_free)})`,
    `model-free, 5 main benchmarks, models to ${fmtDate(T(POTD.update_through))}`);
  tile("Fall per quarter when a score is first reached", perQ(S.upd[0]), `two years later ${perQ(S.upd[8])} · Epoch: ${perQ(S.rep[0])} → ${perQ(S.rep[8])}`, "Box-Tidwell fit, 5 main benchmarks");
  const lo = Math.min(A.half.model_free, A.double.model_free), hi = Math.max(A.half.model_free, A.double.model_free);
  tile("If the estimated costs are 2× off", `${perQ(lo)}–${perQ(hi)}`, "per quarter, with every new model's cost halved or doubled", "the update's result does not hinge on the cost estimate");
  const nr = (POTD.records || []).filter(r => r.source === "estimated");
  const last = nr.slice().sort((a, b) => a.date < b.date ? 1 : -1)[0];
  tile("New records since Epoch's data ends", String(nr.length), last ? `latest: ${last.model} (${last.effort}), ${potName(last.benchmark)} ${Math.round(last.level * 100)}% at ${potUsd(last.cost)}` : "",
    `at 25% / 75% scores, ${fmtDate(T(POTD.epoch_cutoff))} – ${fmtDate(T(POTD.update_through))}`);
}
function drawPotRec() {
  const b = $("#pot-bench").value, rec = (POTD.records || []).filter(r => r.benchmark === b);
  const end = T(b === "chess" ? POTD.epoch_cutoff : POTD.update_through), cut = T(POTD.epoch_cutoff);
  const mk = (lvl, color) => {
    const rows = rec.filter(r => r.level === lvl).sort((a, b) => a.date < b.date ? -1 : 1), pts = [];
    rows.forEach((r, i) => { const x = T(r.date);
      if (i) pts.push({x, y: rows[i - 1].cost, corner: true});
      pts.push({x, y: r.cost, hollow: r.source === "estimated", note: `${r.model} (${r.effort})${r.source === "estimated" ? " · estimated cost" : ""}`}); });
    if (rows.length && end > T(rows.at(-1).date)) pts.push({x: end, y: rows.at(-1).cost, corner: true});
    return {name: `${Math.round(lvl * 100)}% score`, color, points: pts, rows};
  };
  const ser = [mk(0.25, "var(--s1)"), mk(0.75, "var(--s2)")].filter(s => s.points.length);
  legend("lg-c-pot-rec", ser.map(s => ({name: s.name, color: s.color})));
  const trows = ser.flatMap(s => s.rows.map(r => Object.assign({lvl: s.name}, r))).sort((a, b) => a.date < b.date ? 1 : -1);
  view("c-pot-rec", hst => lineChart(hst, ser, {height: 360, log: true, yFmt: potUsd, mode: "near", marks: [{x: cut, label: "Epoch data ends"}], aria: "record cost per question"}),
    hst => table(hst, [{label: "Date", key: "date"}, {label: "Score", key: "lvl"}, {label: "Model", get: r => `${r.model} (${r.effort})`}, {label: "Cost per question", n: 1, get: r => potUsd(r.cost)}, {label: "Cost", get: r => r.source === "estimated" ? "estimated" : "Epoch"}], trows));
}
function drawPotT1() {
  const R = POTD.replication, U = POTD.updated, P = POTD.published, S = POTD.sensitivity, A = POTD.averages;
  const prim = new Set(POTD.primary);
  const rng = (a, b) => `${perQ(Math.min(a, b))}–${perQ(Math.max(a, b))}`;
  const sens = b => POTD.update_benches.includes(b) ? rng(S.half[b].model_free, S.double[b].model_free) : "–";
  const row = b => ({b, name: potName(b), start: R[b].start,
    pmf: P.model_free[b], rmf: R[b].model_free, umf: U[b].model_free, sens: sens(b), plin: P.linear[b], rlin: R[b].linear, ulin: U[b].linear, pbt: P.bt[b], rbt: R[b].bt, ubt: U[b].bt});
  const keys = Object.keys(R);
  const rows = keys.filter(b => prim.has(b)).map(row);
  rows.push({name: "Average, 5 main benchmarks", bold: true, start: "", pmf: 47.0, rmf: A.rep.model_free, umf: A.upd.model_free, sens: rng(A.half.model_free, A.double.model_free),
    plin: 41.0, rlin: A.rep.linear, ulin: A.upd.linear, pbt: 47.0, rbt: A.rep.bt, ubt: A.upd.bt});
  keys.filter(b => !prim.has(b)).forEach(b => rows.push(Object.assign(row(b), {name: potName(b) + " (secondary)", sens: "–", umf: null, ulin: null, ubt: null})));
  const f = (k, label) => ({label, n: 1, get: r => perQ(r[k])});
  const cols = [{label: "Benchmark", get: r => r.bold ? h("b", null, null, r.name) : r.name}, {label: "Data from", key: "start"},
    f("pmf", "Model-free: Epoch"), f("rmf", "replicated"), f("umf", "updated"), {label: "costs ½–2×", n: 1, key: "sens"},
    f("plin", "Linear: Epoch"), f("rlin", "replicated"), f("ulin", "updated"),
    f("pbt", "Box-Tidwell: Epoch"), f("rbt", "replicated"), f("ubt", "updated")];
  table($("#pot-t1"), cols, rows);
  $("#pot-t1-note").textContent = `Epoch's figures are from the report's Table 1. Secondary benchmarks replicate too (their Epoch values are in the same table) but are not updated and not in the average. Chess stays at Epoch's data. Updated data runs to ${POTD.update_through}. Built ${POTD.built.replace("T", " ")} from ${POTD.hub_file} and ${POTD.price_file}.`;
}
function drawPotSota() {
  const S = POTD.post_sota_avg, mk = (arr, name, color) => ({name, color, points: arr.map((v, q) => ({x: q, y: v == null ? null : v / 100}))});
  const ser = [mk(S.rep, "Epoch data (replicated)", "var(--s1)"), mk(S.upd, "Updated to " + fmtMonth(T(POTD.update_through)), "var(--s2)")];
  legend("lg-c-pot-sota", ser.map(s => ({name: s.name, color: s.color})));
  view("c-pot-sota", hst => lineChart(hst, ser, {height: 300, xType: "num", xFmt: v => v === 0 ? "When first reached" : `${v} quarter${v > 1 ? "s" : ""} later`,
      xTicks: [0, 2, 4, 6, 8].map(x => ({x, label: x === 0 ? "first reached" : `+${x}q`})), yFmt: v => pct(v, 0), yMin: 0, endLabels: false}),
    hst => table(hst, [{label: "Quarters after first reached", get: q => q}, {label: "Epoch (replicated)", n: 1, get: q => perQ(S.rep[q])}, {label: "Updated", n: 1, get: q => perQ(S.upd[q])}], [0, 1, 2, 3, 4, 5, 6, 7, 8]));
}
function drawPotRoll() {
  const qx = q => Date.UTC(+q.slice(0, 4), (+q.slice(-1) - 1) * 3, 15);
  const mk = (rows, name, color, dash) => ({name, color, dash, points: rows.filter(r => r.n >= 4).map(r => ({x: qx(r.quarter), y: r.avg / 100, note: `${r.n} benchmarks`}))});
  const ser = [mk(POTD.rolling_rep, "Epoch data (replicated)", "var(--s1)", true), mk(POTD.rolling_upd, "Updated", "var(--s2)", false)];
  legend("lg-c-pot-roll", ser.map(s => ({name: s.name, color: s.color, dash: s.dash})));
  const R = Object.fromEntries(POTD.rolling_rep.map(r => [r.quarter, r])), U = POTD.rolling_upd.filter(r => r.n >= 4);
  view("c-pot-roll", hst => lineChart(hst, ser, {height: 300, yFmt: v => pct(v, 0), yMin: 0, endLabels: false,
      title: x => { const d = new Date(x); return `${d.getUTCFullYear()} Q${Math.floor(d.getUTCMonth() / 3) + 1} → next quarter`; }}),
    hst => table(hst, [{label: "Start quarter", key: "quarter"}, {label: "Epoch data", n: 1, get: r => perQ((R[r.quarter] || {}).avg)}, {label: "Updated", n: 1, get: r => perQ(r.avg)}, {label: "Benchmarks", n: 1, key: "n"}], U.slice().reverse()));
}
function drawPotNew() {
  const fb = $("#pot-new-bench").value, recs = new Set((POTD.records || []).filter(r => r.source === "estimated").map(r => `${r.benchmark}|${r.model}|${r.effort}`));
  const rows = (POTD.points || []).filter(r => !fb || r.benchmark === fb).sort((a, b) => a.releasedate < b.releasedate ? 1 : a.releasedate > b.releasedate ? -1 : a.benchmark < b.benchmark ? -1 : 1);
  table($("#c-pot-new"), [{label: "Released", key: "releasedate"}, {label: "Model", get: r => `${r.model} (${r.effort})`}, {label: "Benchmark", get: r => potName(r.benchmark)},
    {label: "Score", n: 1, get: r => pct(r.acc_raw, 1)}, {label: "Est. cost / question", n: 1, get: r => potUsd(r.cost_est)}, {label: "Method", key: "method"},
    {label: "Predecessor", get: r => r.predecessor || "–"}, {label: "List price in / out ($/M)", n: 1, get: r => `${(+r.p_in).toFixed(2)} / ${(+r.p_out).toFixed(2)}`},
    {label: "Record", get: r => recs.has(`${r.benchmark}|${r.model}|${r.effort}`) ? "yes" : ""}], rows);
}
async function loadPot() {
  POTD = await api("/api/pot");
  if (!POTD.averages) { $("#pot-tiles").textContent = "No data yet: run epoch-price-of-thought/pot_update.py"; return; }
  $("#pot-cut").textContent = fmtDate(T(POTD.epoch_cutoff));
  const sel = $("#pot-bench"), nsel = $("#pot-new-bench");
  POTD.primary.forEach(b => h("option", {value: b}, sel, potName(b)));
  sel.value = "gpqa";
  POTD.update_benches.forEach(b => h("option", {value: b}, nsel, potName(b)));
  sel.addEventListener("change", drawPotRec); nsel.addEventListener("change", drawPotNew);
  drawPotTiles(); drawPotRec(); drawPotT1(); drawPotSota(); drawPotRoll(); drawPotNew();
}

/* ================================================================ Ramp AI Index: businesses paying for AI */
let RA = null;
const RA_VENDOR = {OpenAI: "var(--s1)", Anthropic: "var(--s4)", xAI: "var(--s3)", DeepSeek: "var(--s5)", "Mistral AI": "var(--s6)"};
const RA_PAL = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)", "var(--s6)", "var(--ink-2)"];
const raPts = rows => rows.map(r => ({x: T(r[0]), y: r[1] / 100}));
const raYago = (rows, i) => { const m = rows[i][0], y = (+m.slice(0, 4) - 1) + m.slice(4); return rows.find(r => r[0] === y); };
function raLines(id, series, opt) {
  legend("lg-" + id, series.map(s => ({name: s.name, color: s.color, dash: s.dash})));
  const xs = [...new Set(series.flatMap(s => s.points.map(p => p.x)))].sort((a, b) => b - a);
  const L = series.map(s => Object.fromEntries(s.points.map(p => [p.x, p.y])));
  view(id, hst => lineChart(hst, series, Object.assign({height: 320, yFmt: v => pct(v, 0), yMin: 0, mode: "cross", title: x => fmtMonth(x)}, opt || {})),
    hst => table(hst, [{label: "Month", get: x => fmtMonth(x)}].concat(series.map((s, i) => ({label: s.name, n: 1, get: x => (opt && opt.tblFmt || pct)(L[i][x])}))), xs));
}
function drawRampAdopt() {
  const G = RA.groups, ov = G.overall.All, n = ov.length;
  const host = $("#ra-tiles"); host.replaceChildren();
  const tile = (title, rows, sub, cmp) => {
    const i = rows.length - 1, a = h("a", {class: "tile", href: "#rampadopt"}, host);
    h("div", {class: "t"}, a, title); h("div", {class: "v"}, a, pct(rows[i][1] / 100));
    const base = cmp === "month" ? rows[i - 1] : raYago(rows, i);
    if (base) { const dl = rows[i][1] - base[1], dd = h("div", {class: "d"}, a); h("span", {class: dl >= 0 ? "up" : "down"}, dd, (dl >= 0 ? "▲ " : "▼ ") + pp(dl)); dd.appendChild(document.createTextNode(cmp === "month" ? " vs prior month" : " vs a year earlier")); }
    h("div", {class: "s"}, a, fmtMonth(T(rows[i][0])) + " · " + sub); const sp = spark(rows.map(r => r[1]), "var(--s1)"); if (sp) a.appendChild(sp);
  };
  tile("Businesses paying for AI", ov, "Ramp AI Index");
  if (G.vendor.OpenAI) tile("Businesses paying OpenAI", G.vendor.OpenAI, "share of all businesses");
  if (G.vendor.Anthropic) tile("Businesses paying Anthropic", G.vendor.Anthropic, "share of all businesses");
  const ce = (G.census || {}).All || [];
  if (ce.length > 1) tile("All US businesses (Ramp estimate)", ce.filter(r => r[4] === ce[ce.length - 1][4]), "Census BTOS based, new wording", "month");
  const pe = ((RA.spend.all || {}).All || []);
  if (pe.length > 12) {
    const i = pe.length - 1, base = pe.find(r => r.month === (+pe[i].month.slice(0, 4) - 1) + pe[i].month.slice(4)), a = h("a", {class: "tile", href: "#rampadopt"}, host);
    h("div", {class: "t"}, a, "Median AI spend per employee"); h("div", {class: "v"}, a, "$" + pe[i].median_pepm.toFixed(2) + " / mo");
    if (base) { const g = pe[i].median_pepm / base.median_pepm - 1, dd = h("div", {class: "d"}, a); h("span", {class: g >= 0 ? "up" : "down"}, dd, (g >= 0 ? "▲ " : "▼ ") + (Math.abs(g) * 100).toFixed(0) + "%"); dd.appendChild(document.createTextNode(" vs a year earlier")); }
    h("div", {class: "s"}, a, fmtMonth(T(pe[i].month)) + " · firms paying for AI, per full-time employee"); const sp = spark(pe.map(r => r.median_pepm), "var(--s1)"); if (sp) a.appendChild(sp);
  }

  // Ramp vs Census-based estimate (two wordings kept apart)
  const main = [{name: "Ramp AI Index (Ramp customers)", short: "Ramp customers", color: "var(--s1)", points: raPts(ov)}];
  [["pre_nov_2025_wording_change", "All US businesses, old BTOS wording", true], ["post_nov_2025_wording_change", "All US businesses, new BTOS wording", false]].forEach(([v, nm, dash]) => {
    const r = ce.filter(x => x[4] === v); if (r.length) main.push({name: nm, short: dash ? "US, old wording" : "US, new wording", color: "var(--s2)", dash, points: raPts(r)});
  });
  raLines("c-ra-main", main, {height: 340});
  raLines("c-ra-vendor", Object.keys(G.vendor).sort((a, b) => G.vendor[b].at(-1)[1] - G.vendor[a].at(-1)[1]).map(k => ({name: k, color: RA_VENDOR[k] || "var(--ink-2)", points: raPts(G.vendor[k])})));
  const sk = $("#ra-split").value, grp = G[sk] || {};
  $("#ra-split-title").textContent = sk === "size" ? "By business size" : "By industry";
  raLines("c-ra-split", Object.keys(grp).sort((a, b) => grp[b].at(-1)[1] - grp[a].at(-1)[1]).map((k, i) => ({name: k, color: RA_PAL[i % RA_PAL.length], points: raPts(grp[k])})));

  // spend per employee: distribution over time
  const PE = [["Median firm", "median_pepm", "var(--s1)"], ["p99-winsorised mean", "p99w_mean_pepm", "var(--s2)"], ["90th percentile firm", "p90_pepm", "var(--s3)"], ["Median of the top 10%", "top10_median_pepm", "var(--s4)"]]
    .map(([nm, k, col]) => ({name: nm, color: col, markers: false, points: pe.map(r => ({x: T(r.month), y: r[k]}))}));
  const dollars = v => v == null ? "–" : "$" + (v >= 100 ? Math.round(v).toLocaleString() : v.toFixed(v >= 10 ? 1 : 2));
  raLines("c-ra-pepm", PE, {yFmt: dollars, log: true, yMin: null, tblFmt: dollars});

  // spend per employee by group, latest month vs a year earlier
  const ck = $("#ra-cut").value, cut = (RA.spend[ck] || {});
  const lastM = Object.values(cut).flat().reduce((m, r) => r.month > m ? r.month : m, "");
  const yM = lastM ? (+lastM.slice(0, 4) - 1) + lastM.slice(4) : "";
  const crow = Object.entries(cut).map(([k, rows]) => { const c = rows.find(r => r.month === lastM), y = rows.find(r => r.month === yM);
    return c && c.median_pepm != null ? {key: k, label: k, value: c.median_pepm, tick: y ? y.median_pepm : null, color: "var(--s1)", note: `p99-winsorised mean ${dollars(c.p99w_mean_pepm)}` + (y ? ` · a year earlier ${dollars(y.median_pepm)}` : "")} : null; })
    .filter(Boolean).sort((a, b) => b.value - a.value);
  $("#ra-cut-title").textContent = `Median AI spend per employee per month, ${lastM ? fmtMonth(T(lastM)) : ""}`;
  view("c-ra-cut", hst => hbar(hst, crow, {fmt: dollars, tickLabel: "A year earlier", valueLabel: "median per employee"}),
    hst => table(hst, [{label: "Group", key: "label"}, {label: "Median", n: 1, get: r => dollars(r.value)}, {label: "A year earlier", n: 1, get: r => dollars(r.tick)}], crow));

  // states, latest month, enough firms to be meaningful
  const st = G.state || {}, MINF = 150;
  const sl = Object.values(st).flat().reduce((m, r) => r[0] > m ? r[0] : m, ""), sy = sl ? (+sl.slice(0, 4) - 1) + sl.slice(4) : "";
  const srow = Object.entries(st).map(([k, rows]) => { const c = rows.find(r => r[0] === sl), y = rows.find(r => r[0] === sy);
    return c && c[2] >= MINF ? {key: k, label: k, value: c[1] / 100, tick: y ? y[1] / 100 : null, color: "var(--s1)", n: c[2], ai: c[3], note: `${c[3]} of ${c[2]} businesses in Ramp's sample`} : null; })
    .filter(Boolean).sort((a, b) => b.value - a.value);
  $("#ra-state-title").textContent = `Share of businesses paying for AI, by state, ${sl ? fmtMonth(T(sl)) : ""}`;
  $("#ra-state-sub").textContent = `States with at least ${MINF} businesses in Ramp's sample that month (${srow.length} of ${Object.keys(st).length}). Tick = the same state a year earlier. Small states swing a lot from month to month.`;
  view("c-ra-state", hst => hbar(hst, srow, {fmt: v => pct(v, 0), tickLabel: "A year earlier", valueLabel: "paying for AI", max: 1}),
    hst => table(hst, [{label: "State", key: "label"}, {label: "Paying for AI", n: 1, get: r => pct(r.value)}, {label: "A year earlier", n: 1, get: r => pct(r.tick)},
      {label: "Businesses", n: 1, get: r => r.n.toLocaleString()}, {label: "Paying", n: 1, get: r => r.ai.toLocaleString()}], srow));
}
async function loadRampAdopt() {
  RA = await api("/api/ramp-adoption");
  if (!RA.groups.overall) { $("#ra-tiles").textContent = "No Ramp adoption data yet - run ramp-ai-index/ramp_update.py."; return; }
  ["#ra-split", "#ra-cut"].forEach(id => $(id).addEventListener("change", drawRampAdopt));
  drawRampAdopt();
}

/* ================================================================ BofA Exhibit 2: capex cycles */
const CX_COL = {rail1870: "#6b7fb8", rail: "#1f3a7a", og70s: "#c41230", telecom: "#e66100", shale: "#269e00", hyperLA: "#33b5f0", hyper: "#00808f", dotcom: "#b5179e", housing: "#9a7b2f"};
const CX_SHORT = {rail1870: "Railroads 1871", rail: "Railroads 1900s", og70s: "O&G 70s-80s", telecom: "Telecoms", shale: "Shale", hyperLA: "Hyperscalers (LA)", hyper: "Hyperscalers", dotcom: "Dot-com IT", housing: "Housing"};
/* cycles BofA leaves out (BEA, annual, true calendar dates in every view) */
const CX_EXTRA = new Set(["rail1870", "dotcom", "housing"]);
/* railroads (1871-1920) are drawn left of the axis break at 1/4 scale: 1919 sits 10 years before 1970 */
const cxPos = (k, p) => k.startsWith("rail") ? 1960 - (1919 - p) / 4 : p;
/* BofA: every post-1970 point is drawn three quarters before the end of its four-quarter window (half a year before the start of its final quarter): position P = the four quarters ending P+0.75 */
const cxQ = p => { const e = p + 0.5, y = Math.floor(e + 1e-9); return `TTM to Q${Math.round((e - y) * 4) + 1} ${y}`; };
const cxPosOfQ = q => +q.slice(0, 4) + (+q.slice(-1) - 1) / 4 - 0.5;  /* "2026Q2" -> chart position */
/* hyperscaler capex by company, calendar quarters (SEC filings; Oracle calendarised) */
let CXQ = null;
const CXQ_TK = [["AMZN", "Amazon", "var(--s1)"], ["GOOGL", "Alphabet", "var(--s2)"], ["MSFT", "Microsoft", "var(--s3)"], ["META", "Meta", "var(--s4)"], ["ORCL", "Oracle (calendarised)", "var(--s5)"]];
const CXQ_NEO = [["CoreWeave", "CoreWeave", "var(--s6)"], ["Nebius", "Nebius", "#d6a700"], ["SpaceX AI", "SpaceX AI segment", "#8a5cd6"]];
const NEO_KEY = {CoreWeave: "coreweave_bn", Nebius: "nebius_bn", "SpaceX AI": "spacex_ai_bn"};
/* CoreWeave / Nebius / SpaceX AI: single-quarter periods only (multi-quarter FY / 9M / H2 periods are not split) */
const neoQ = (comp, q) => { const r = (CXQ.neo_periods || []).find(p => p.company === comp && p.first_quarter === q && p.last_quarter === q); return r ? r.capex_bn : null; };
function drawCxQ() {
  const Q = CXQ.quarterly, n = Q.length, mode = $("#cxq-mode").value;
  const tot = Q.map(r => CXQ_TK.reduce((a, [k]) => a + r[k], 0));
  const ttm = (arr, i) => i >= 3 ? arr[i] + arr[i - 1] + arr[i - 2] + arr[i - 3] : null;
  const qx = q => +q.slice(0, 4) + (+q.slice(-1) - 1) / 4 + 0.125;
  const val = (k, i) => {
    const s = Q.map(r => r[k]);
    if (mode === "q") return s[i];
    if (mode === "ttm") return ttm(s, i);
    if (mode === "share") { const t = ttm(tot, i); return t ? ttm(s, i) / t : null; }
    return i >= 4 && s[i - 4] > 0 ? s[i] / s[i - 4] - 1 : null;
  };
  const fmt = mode === "share" || mode === "yoy" ? (v => pct(v, 0)) : (v => "$" + v.toFixed(v >= 100 ? 0 : 1) + "bn");
  const S = CXQ_TK.map(([k, nm, col]) => ({name: nm, color: col, points: Q.map((r, i) => ({x: qx(r.cal_quarter), y: val(k, i), note: r.cal_quarter}))}));
  /* quarters only some of the five have reported (Oracle's calendarised quarter trails ~3 months): per-company points, q / y/y only */
  if (mode === "q" || mode === "yoy") (CXQ.partial || []).forEach(p => {
    const s = S[CXQ_TK.findIndex(t => t[0] === p.ticker)], y0r = Q.find(r => r.cal_quarter === `${+p.cal_quarter.slice(0, 4) - 1}${p.cal_quarter.slice(4)}`);
    const y = mode === "q" ? p.capex_bn : (y0r && y0r[p.ticker] > 0 ? p.capex_bn / y0r[p.ticker] - 1 : null);
    s.points.push({x: qx(p.cal_quarter), y, note: `${p.cal_quarter} (not all five reported yet)`});
  });
  const E7 = Object.fromEntries((CXQ.expanded7 || []).map(r => [r.ttm_ending, r]));
  /* quarters a neocloud / SpaceX has reported before the five have (earnings releases land first) */
  const lastQ = n ? Q[n - 1].cal_quarter : "";
  const extraQ = mode === "q" || mode === "yoy" ? [...new Set((CXQ.neo_periods || []).filter(p => p.first_quarter === p.last_quarter && p.first_quarter > lastQ).map(p => p.first_quarter)
    .concat((CXQ.partial || []).map(p => p.cal_quarter)))].sort() : [];
  const yearAgo = q => `${+q.slice(0, 4) - 1}${q.slice(4)}`;
  CXQ_NEO.forEach(([comp, nm, col]) => {
    const key = NEO_KEY[comp];
    const pts = Q.map(r => r.cal_quarter).concat(extraQ).map(q => {
      const v = neoQ(comp, q);
      if (mode === "q") return {x: qx(q), y: v, note: q};
      if (mode === "ttm") return {x: qx(q), y: E7[q] ? E7[q][key] : null, note: `TTM to ${q}`};
      if (mode === "share") return {x: qx(q), y: E7[q] ? E7[q][key] / E7[q].total_bn : null, note: `TTM to ${q}, share of the eight`};
      const y0 = neoQ(comp, yearAgo(q));
      return {x: qx(q), y: v != null && y0 ? v / y0 - 1 : null, note: q};
    });
    S.push({name: nm, color: col, dash: true, points: pts});
    /* next-quarter capex guide (quarterly view only): dotted from the last actual to the guided midpoint, shaded low-high */
    (CXQ.neo_guidance || []).filter(g => g.company === comp && mode === "q").forEach(g => {
      const q0 = [...Q.map(r => r.cal_quarter), ...extraQ].filter(q => q < g.quarter && neoQ(comp, q) != null).pop();
      if (!q0) return;
      const v0 = neoQ(comp, q0), lo = g.ai_low, hi = g.ai_high;
      S.push({name: `${nm}, ${g.quarter.slice(-2)}'${g.quarter.slice(2, 4)} guide (implied)`, short: `SpaceX AI ${g.quarter.slice(-2)} guide`, color: col, dash: true, guide: true,
        points: [{x: qx(q0), y: v0, lo: v0, hi: v0, note: q0},
                 {x: qx(g.quarter), y: (lo + hi) / 2, lo, hi, hollow: true,
                  note: `${g.quarter} guide: company capex $${g.company_low}-${g.company_high}bn; AI implied $${lo.toFixed(1)}-${hi.toFixed(1)}bn (Space + Connectivity held at ${g.non_ai_base_quarter} $${g.non_ai_bn.toFixed(1)}bn)`}]});
    });
  });
  if (mode === "ttm") S.unshift({name: "Total, eight (with CoreWeave, Nebius and SpaceX AI)", short: "Total, eight", color: "var(--ink-2)", dash: true,
    points: Q.map(r => ({x: qx(r.cal_quarter), y: E7[r.cal_quarter] ? E7[r.cal_quarter].total_bn : null, note: `TTM to ${r.cal_quarter}`}))});
  if (mode === "share") S.forEach(s => { if (!s.dash) s.points.forEach((p, i) => { const q = Q[i].cal_quarter; p.y = E7[q] ? ttm(Q.map(r => r[CXQ_TK.find(t => t[1] === s.name)[0]]), i) / E7[q].total_bn : null; }); });  /* share of all eight, only where the eight-name TTM exists */
  if (mode === "q" || mode === "ttm") S.unshift({name: "Total, five companies", short: "Total", color: "var(--ink)", points: Q.map((r, i) => ({x: qx(r.cal_quarter), y: mode === "q" ? tot[i] : ttm(tot, i), note: r.cal_quarter}))});
  legend("lg-cx-q", S.filter(s => !s.guide).map(s => ({name: s.name, color: s.color})));
  const qt = x => { const y = Math.floor(x), q = Math.floor((x - y) * 4) + 1; return `Q${q} ${y}`; };
  view("c-cx-q", hst => lineChart(hst, S, {height: 340, xType: "num", band: mode === "q", yMin: mode === "yoy" ? null : 0, yFmt: fmt, mode: "cross", xFmt: qt,
      xTicks: [2020, 2021, 2022, 2023, 2024, 2025, 2026].map(y => ({x: y + 0.125, label: "Q1 " + y}))}),
    hst => table(hst, [{label: "Quarter", key: "cal_quarter"}].concat(CXQ_TK.map(([k, nm]) => ({label: nm, n: 1, get: r => "$" + r[k].toFixed(2)})),
      CXQ_NEO.map(([comp, nm]) => ({label: nm, n: 1, get: r => { const v = neoQ(comp, r.cal_quarter); if (v != null) return "$" + v.toFixed(2);
        const p = (CXQ.neo_periods || []).find(x => x.company === comp && x.last_quarter === r.cal_quarter); return p ? `$${p.capex_bn.toFixed(2)} (${p.period})` : "–"; }})),
      [{label: "Total", n: 1, get: r => "$" + CXQ_TK.reduce((a, [k]) => a + r[k], 0).toFixed(1)}, {label: "GDP (SAAR, $bn)", n: 1, get: r => Math.round(r.gdp_saar_bn).toLocaleString()},
       {label: "TTM % of GDP", n: 1, get: r => { const i = Q.indexOf(r), t = ttm(tot, i); return t ? (t / ((Q[i].gdp_saar_bn + Q[i - 1].gdp_saar_bn + Q[i - 2].gdp_saar_bn + Q[i - 3].gdp_saar_bn) / 4) * 100).toFixed(2) + "%" : "–"; }}]), [...Q].reverse()));
  // tiles: latest quarter, y/y, TTM
  const host = $("#cx-q-tiles"); host.replaceChildren();
  const last = Q[n - 1], yago = Q[n - 5];
  const tile = (t, v, dlt, s) => { const a = h("div", {class: "tile"}, host); h("div", {class: "t"}, a, t); h("div", {class: "v"}, a, v); if (dlt != null) { const dd = h("div", {class: "d"}, a); h("span", {class: dlt >= 0 ? "up" : "down"}, dd, (dlt >= 0 ? "▲ " : "▼ ") + (Math.abs(dlt) * 100).toFixed(0) + "%"); dd.appendChild(document.createTextNode(" vs a year earlier")); } h("div", {class: "s"}, a, s); };
  tile(`Five hyperscalers, ${last.cal_quarter}`, "$" + tot[n - 1].toFixed(0) + "bn", yago ? tot[n - 1] / tot[n - 5] - 1 : null, "latest quarter all five have reported · SEC filings");
  /* company tiles show each company's own latest quarter, which can be past the last quarter all five have reported */
  const qOf = q => Q.find(r => r.cal_quarter === q), yearBack = q => `${+q.slice(0, 4) - 1}${q.slice(4)}`;
  CXQ_TK.forEach(([k, nm]) => {
    const p = (CXQ.partial || []).filter(r => r.ticker === k).sort((a, b) => a.cal_quarter < b.cal_quarter ? -1 : 1).pop();
    const q = p ? p.cal_quarter : last.cal_quarter, v = p ? p.capex_bn : last[k], r0 = qOf(yearBack(q));
    tile(nm, "$" + v.toFixed(1) + "bn", r0 && r0[k] > 0 ? v / r0[k] - 1 : null, `${q} capex`);
  });
  CXQ_NEO.forEach(([comp, nm]) => {
    const q = (CXQ.neo_periods || []).filter(p => p.company === comp && p.first_quarter === p.last_quarter).map(p => p.first_quarter).sort().pop();
    if (!q) return;
    const v = neoQ(comp, q), v0 = neoQ(comp, yearBack(q));
    tile(nm, "$" + v.toFixed(1) + "bn", v0 ? v / v0 - 1 : null, `${q} capex`);
  });
  const e7 = (CXQ.expanded7 || []).slice(-1)[0];
  if (e7) tile(`Eight names, TTM to ${e7.ttm_ending}`, `${e7.total_pct.toFixed(2)}% of GDP`, null, `$${Math.round(e7.total_bn)}bn: the five + CoreWeave $${e7.coreweave_bn.toFixed(1)}bn + Nebius $${e7.nebius_bn.toFixed(1)}bn + SpaceX AI $${e7.spacex_ai_bn.toFixed(1)}bn`);
  table($("#cx-of"), [{label: "Fiscal quarter ends", key: "fiscal_quarter_end"}, {label: "Oracle capex ($bn)", n: 1, get: r => "$" + r.capex_bn.toFixed(2)}], [...CXQ.oracle_fiscal].reverse());
}
/* RPO (contracted backlog) vs trailing-four-quarter capex; "ALL" sums the four only in quarters where all four report */
const RPO_TK = [["MSFT", "Microsoft"], ["GOOGL", "Alphabet"], ["AMZN", "Amazon"], ["ORCL", "Oracle"], ["CRWV", "CoreWeave"], ["NBIS", "Nebius"]];
const RPO_SETS = {ALL: ["MSFT", "GOOGL", "AMZN", "ORCL"], ALL6: ["MSFT", "GOOGL", "AMZN", "ORCL", "CRWV", "NBIS"]};
function drawRpo() {
  const co = $("#rpo-co").value, mode = $("#rpo-mode").value, R = CXQ.rpo;
  const qx = q => +q.slice(0, 4) + (+q.slice(-1) - 1) / 4 + 0.125, qt = x => { const y = Math.floor(x); return `Q${Math.floor((x - y) * 4) + 1} ${y}`; };
  const qs = [...new Set(R.map(r => r.cal_quarter))].sort();
  const rows = qs.map(q => {
    const g = Object.fromEntries(R.filter(r => r.cal_quarter === q).map(r => [r.ticker, r]));
    const pick = (RPO_SETS[co] || [co]).map(k => g[k]);
    if (pick.some(r => !r)) return null;
    const cap = pick.every(r => r.capex_ttm_bn != null) ? pick.reduce((a, r) => a + r.capex_ttm_bn, 0) : null;
    return {q, rpo: pick.reduce((a, r) => a + r.rpo_bn, 0), cap, end: pick.map(r => r.period_end).sort().at(-1)};
  }).filter(Boolean);
  const nm = co === "ALL" ? "four hyperscalers" : co === "ALL6" ? "four + CoreWeave + Nebius" : RPO_TK.find(t => t[0] === co)[1];
  const bnF = v => "$" + (v >= 100 ? Math.round(v).toLocaleString("en-US") : v.toFixed(1)) + "bn";
  /* RPO on its own: one line per company, each to its own latest quarter (no need to wait for the others), plus the combined total */
  const cols = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)", "var(--s6)"];
  const byCo = (RPO_SETS[co] || [co]).map((k, i) => {
    const g = R.filter(r => r.ticker === k).sort((a, b) => a.cal_quarter.localeCompare(b.cal_quarter)), at = q => g.find(r => r.cal_quarter === q);
    return {name: RPO_TK.find(t => t[0] === k)[1], color: cols[i % cols.length], points: g.map(r => {
      const y0 = at(qadd(r.cal_quarter, -4));
      return {x: qx(r.cal_quarter), y: mode === "yoy" ? (y0 && y0.rpo_bn > 0 ? r.rpo_bn / y0.rpo_bn - 1 : null) : r.rpo_bn, note: `as of ${r.period_end}`};
    })};
  });
  if (RPO_SETS[co]) byCo.unshift({name: `Total, ${nm}`, short: "Total", color: "var(--ink)", points: rows.map((r, i) => {
    const y0 = rows.find(x => x.q === qadd(r.q, -4));
    return {x: qx(r.q), y: mode === "yoy" ? (y0 ? r.rpo / y0.rpo - 1 : null) : r.rpo, note: `quarters where all report`};
  })});
  const S = mode === "co" || mode === "yoy" ? byCo : mode === "bn"
    ? [{name: `RPO, ${nm} (quarter end)`, short: "RPO", color: "var(--s1)", points: rows.map(r => ({x: qx(r.q), y: r.rpo, note: `as of ${r.end}`}))},
       {name: `Capex, trailing four quarters, ${nm}`, short: "TTM capex", color: "var(--s2)", points: rows.map(r => ({x: qx(r.q), y: r.cap}))}]
    : [{name: `RPO ÷ TTM capex, ${nm}`, short: "RPO ÷ capex", color: "var(--s1)", points: rows.map(r => ({x: qx(r.q), y: r.cap ? r.rpo / r.cap : null}))}];
  legend("lg-cx-rpo", S.map(s => ({name: s.name, color: s.color})));
  const yrs = [...new Set(rows.map(r => +r.q.slice(0, 4)))];
  view("c-cx-rpo", hst => lineChart(hst, S, {height: 320, xType: "num", yMin: mode === "yoy" ? null : 0, yFmt: mode === "yoy" ? (v => pct(v, 0)) : mode === "x" ? (v => v.toFixed(1) + "×") : bnF, mode: "cross", xFmt: qt,
      xTicks: yrs.map(y => ({x: y + 0.125, label: "Q1 " + y}))}),
    hst => table(hst, [{label: "Quarter", key: "q"}, {label: "Period end", key: "end"}, {label: "RPO ($bn)", n: 1, get: r => "$" + r.rpo.toFixed(1)},
      {label: "TTM capex ($bn)", n: 1, get: r => r.cap == null ? "–" : "$" + r.cap.toFixed(1)}, {label: "RPO ÷ capex", n: 1, get: r => r.cap ? (r.rpo / r.cap).toFixed(2) + "×" : "–"}], [...rows].reverse()));
  // tiles: latest RPO per company with y/y growth, and coverage
  const host = $("#rpo-tiles"); host.replaceChildren();
  RPO_TK.forEach(([k, label]) => {
    const g = R.filter(r => r.ticker === k).sort((a, b) => a.cal_quarter.localeCompare(b.cal_quarter)), l = g.at(-1); if (!l) return;
    const ya = g.find(r => r.cal_quarter === qadd(l.cal_quarter, -4)), wc = [...g].reverse().find(r => r.capex_ttm_bn);
    const a = h("div", {class: "tile"}, host); h("div", {class: "t"}, a, `${label} RPO`); h("div", {class: "v"}, a, bnF(l.rpo_bn));
    if (ya) { const gr = l.rpo_bn / ya.rpo_bn - 1, dd = h("div", {class: "d"}, a); h("span", {class: gr >= 0 ? "up" : "down"}, dd, (gr >= 0 ? "▲ " : "▼ ") + (Math.abs(gr) * 100).toFixed(0) + "%"); dd.appendChild(document.createTextNode(" vs a year earlier")); }
    h("div", {class: "s"}, a, `as of ${l.period_end}` + (wc ? ` · ${(wc.rpo_bn / wc.capex_ttm_bn).toFixed(1)}× TTM capex (${wc.cal_quarter})` : ""));
  });
}
/* Construction in progress (assets not yet in service) vs trailing-four-quarter capex; "GM" sums Alphabet + Meta */
const CIP_TK = [["GOOGL", "Alphabet"], ["META", "Meta"], ["AMZN", "Amazon"], ["ORCL", "Oracle"], ["CRWV", "CoreWeave"], ["NBIS", "Nebius"]];
const CIP_SETS = {GM: ["GOOGL", "META"]};
function drawCip() {
  const co = $("#cip-co").value, mode = $("#cip-mode").value, R = CXQ.cip;
  const qx = q => +q.slice(0, 4) + (+q.slice(-1) - 1) / 4 + 0.125, qt = x => { const y = Math.floor(x); return `Q${Math.floor((x - y) * 4) + 1} ${y}`; };
  const rows = [...new Set(R.map(r => r.cal_quarter))].sort().map(q => {
    const g = Object.fromEntries(R.filter(r => r.cal_quarter === q).map(r => [r.ticker, r]));
    const pick = (CIP_SETS[co] || [co]).map(k => g[k]);
    if (pick.some(r => !r)) return null;
    const sum = k => pick.every(r => r[k] != null) ? pick.reduce((a, r) => a + r[k], 0) : null;
    return {q, cip: sum("cip_bn"), cap: sum("capex_ttm_bn"), gross: sum("gross_ppe_bn"), end: pick.map(r => r.period_end).sort().at(-1)};
  }).filter(Boolean);
  const nm = co === "GM" ? "Alphabet + Meta" : CIP_TK.find(t => t[0] === co)[1];
  const bnF = v => "$" + (v >= 100 ? Math.round(v).toLocaleString("en-US") : v.toFixed(1)) + "bn";
  const S = mode === "bn"
    ? [{name: `Construction in progress, ${nm} (period end)`, short: "CIP", color: "var(--s1)", points: rows.map(r => ({x: qx(r.q), y: r.cip, note: `as of ${r.end}`}))},
       {name: `Capex, trailing four quarters, ${nm}`, short: "TTM capex", color: "var(--s2)", points: rows.map(r => ({x: qx(r.q), y: r.cap}))}]
    : mode === "x"
      ? [{name: `CIP ÷ TTM capex, ${nm}`, short: "CIP ÷ capex", color: "var(--s1)", points: rows.map(r => ({x: qx(r.q), y: r.cap ? r.cip / r.cap : null}))}]
      : [{name: `CIP as % of gross PP&E, ${nm}`, short: "CIP % gross", color: "var(--s1)", points: rows.map(r => ({x: qx(r.q), y: r.gross ? r.cip / r.gross * 100 : null}))}];
  legend("lg-cx-cip", S.map(s => ({name: s.name, color: s.color})));
  const yrs = [...new Set(rows.map(r => +r.q.slice(0, 4)))];
  view("c-cx-cip", hst => lineChart(hst, S, {height: 320, xType: "num", yMin: 0, mode: "cross", xFmt: qt,
      yFmt: mode === "bn" ? bnF : mode === "x" ? (v => v.toFixed(1) + "×") : (v => v.toFixed(0) + "%"),
      xTicks: yrs.map(y => ({x: y + 0.125, label: "Q1 " + y}))}),
    hst => table(hst, [{label: "Quarter", key: "q"}, {label: "Period end", key: "end"}, {label: "CIP ($bn)", n: 1, get: r => "$" + r.cip.toFixed(1)},
      {label: "TTM capex ($bn)", n: 1, get: r => r.cap == null ? "–" : "$" + r.cap.toFixed(1)}, {label: "CIP ÷ capex", n: 1, get: r => r.cap ? (r.cip / r.cap).toFixed(2) + "×" : "–"},
      {label: "% of gross PP&E", n: 1, get: r => r.gross ? (r.cip / r.gross * 100).toFixed(1) + "%" : "–"}], [...rows].reverse()));
  const host = $("#cip-tiles"); host.replaceChildren();
  let tot = 0, n = 0;
  CIP_TK.forEach(([k, label]) => {
    const g = R.filter(r => r.ticker === k).sort((a, b) => a.period_end.localeCompare(b.period_end)), l = g.at(-1); if (!l) return;
    tot += l.cip_bn; n++;
    const ya = g.find(r => r.cal_quarter === qadd(l.cal_quarter, -4)), wc = [...g].reverse().find(r => r.capex_ttm_bn);
    const a = h("div", {class: "tile"}, host); h("div", {class: "t"}, a, `${label} CIP`); h("div", {class: "v"}, a, bnF(l.cip_bn));
    if (ya) { const gr = l.cip_bn / ya.cip_bn - 1, dd = h("div", {class: "d"}, a); h("span", {class: gr >= 0 ? "up" : "down"}, dd, (gr >= 0 ? "▲ " : "▼ ") + (Math.abs(gr) * 100).toFixed(0) + "%"); dd.appendChild(document.createTextNode(" vs a year earlier")); }
    h("div", {class: "s"}, a, `as of ${l.period_end}` + (l.gross_ppe_bn ? ` · ${(l.cip_bn / l.gross_ppe_bn * 100).toFixed(0)}% of gross PP&E` : "") + (wc ? ` · ${(wc.cip_bn / wc.capex_ttm_bn).toFixed(2)}× TTM capex (${wc.cal_quarter})` : ""));
  });
  const a = h("div", {class: "tile"}, host); h("div", {class: "t"}, a, `Total, latest of each (${n} names)`); h("div", {class: "v"}, a, bnF(tot));
  h("div", {class: "s"}, a, "mixed balance dates (Amazon Dec, Oracle Aug); excludes Microsoft (no CIP disclosed)");
}
function qadd(q, k) { const n = +q.slice(-1) - 1 + k, y = +q.slice(0, 4) + Math.floor(n / 4); return `${y}Q${((n % 4) + 4) % 4 + 1}`; }
/* Capex cycles (Macro) and Hyperscaler capex (Infrastructure) are drawn from one API call */
let CAPEX_ONCE = null;
async function capexTab() {
  CAPEX_ONCE = CAPEX_ONCE || loadCapex();
  await CAPEX_ONCE;
  Object.keys(VIEWS).forEach(id => { const n = document.getElementById(id); if (n && n.offsetParent && VIEWS[id].mode === "chart") render(id); });
}
async function loadCapex() {
  const d = await api("/api/capex-cycles");
  if (!d.series.length) { $("#cx-tiles").textContent = "No data - run bofa-capex-cycles/extract_pdf.py."; return; }
  const S = d.series, by = Object.fromEntries(S.map(s => [s.key, s]));
  const fx = v => v.toFixed(2) + "%";
  /* First-hand rebuild in the same shape as d.series: points [true calendar position, value, label].
     Annual series = calendar-year steps (Y..Y+1); hyperscalers = TTM at the real quarter end, from the TTM to 2022Q1
     (BofA's first point) to the latest filing; the expanded line adds CoreWeave, Nebius and SpaceX AI. */
  const qEnd = q => +q.slice(0, 4) + +q.slice(-1) / 4;
  const XC = d.extra_cycles || [], dotNow = XC.find(r => r.series === "dotcom_now");
  const EXTRA = [...CX_EXTRA].map(k => XC.filter(r => r.series === k)).filter(g => g.length).map(g => ({key: g[0].series, label: g[0].label,
    points: g[0].series === "rail1870" ? g.map(r => [r.year, r.pct_gdp, String(r.year), /^ESTIMATE/.test(r.source || "")])
      : g.flatMap(r => [[r.year, r.pct_gdp, String(r.year)], [r.year + 1, r.pct_gdp, String(r.year)]])}));
  S.push(...EXTRA);
  const FHS = [];
  ["rail", "og70s", "telecom", "shale"].forEach(k => {
    const rowsK = (d.detail || []).filter(r => r.series === k).map(r => [+r.period, r.firsthand_pct]).sort((a, b) => a[0] - b[0]);
    if (!rowsK.length) return;
    const pts = k === "rail" ? rowsK.map(([y, v]) => [y, v, String(y)]) : rowsK.flatMap(([y, v]) => [[y, v, String(y)], [y + 1, v, String(y)]]);
    FHS.push({key: k, label: by[k] ? by[k].label : k, points: pts});
  });
  FHS.push({key: "hyper", label: "Five hyperscalers (first-hand)", points: (d.extended || []).filter(r => r.ttm_ending >= "2022Q1").map(r => [qEnd(r.ttm_ending), r.pct, `TTM to ${r.ttm_ending}`])});
  FHS.push(...EXTRA);
  if ((d.expanded7 || []).length) FHS.push({key: "exp", label: "Five + CoreWeave + Nebius + SpaceX AI (first-hand)", points: d.expanded7.map(r => [qEnd(r.ttm_ending), r.total_pct, `TTM to ${r.ttm_ending}`])});
  /* BofA view: continue the hyperscaler line past BofA's last point with the first-hand TTM (same definition; fits
     BofA within ~0.02pp). Kept in PDF placement (TTM end - 0.75) so the Dating switch moves it with BofA's points;
     it starts at BofA's own last point so the line doesn't jump. */
  const bofaHy = by.hyper ? by.hyper.points.at(-1) : null;
  const EXT = bofaHy ? (d.extended || []).filter(r => qEnd(r.ttm_ending) > bofaHy[0] + 0.75 + 1e-6)
    .map(r => [qEnd(r.ttm_ending) - 0.75, r.pct, `TTM to ${r.ttm_ending} (first-hand, SEC filings)`]) : [];
  if (EXT.length) EXT.unshift([bofaHy[0], bofaHy[1], "BofA's last point"]);
  const colOf = k => k === "exp" ? "#8a5cd6" : k === "hyperExt" ? CX_COL.hyper : CX_COL[k];
  const shortOf = (k, fh) => k === "exp" ? "Eight names" : fh && k === "hyper" ? "Five (first-hand)" : CX_SHORT[k];
  const renderMain = (SS, fhMode) => {
    /* BofA data re-dated to the true period end (+0.75 year) unless the PDF placement is asked for; railroads have no shift */
    const shift = !fhMode && $("#cx-date").value === "end" ? 0.75 : 0, trueDates = fhMode || shift > 0;
    $("#cx-date").disabled = fhMode;
    /* 1865-69 railroad values are estimates from miles built: drawn as a separate dashed piece that joins at 1870 */
    const isEst = (s, p) => s.key === "rail1870" && p[3];
    const series = SS.map(s => ({name: s.label, short: shortOf(s.key, fhMode), color: colOf(s.key), markers: s.key === "exp", dash: s.key === "exp",
      points: s.points.filter(p => !isEst(s, p)).map(p => ({x: s.key.startsWith("rail") ? cxPos(s.key, p[0]) : CX_EXTRA.has(s.key) ? p[0] : p[0] + shift, y: p[1],
        note: fhMode || CX_EXTRA.has(s.key) ? `${p[2]} (annual)` : s.key === "rail" ? null : p[2] != null ? `${p[2]} annual value` : cxQ(p[0])}))}));
    const rE = SS.find(s => s.key === "rail1870");
    if (rE && rE.points.some(p => p[3])) series.push({name: "US railroads 1865-69, estimated from miles built", short: "Est.", endLabel: false, color: colOf("rail1870"),
      markers: false, dash: true, points: rE.points.filter((p, i, a) => p[3] || (i > 0 && a[i - 1][3])).map(p => ({x: cxPos("rail1870", p[0]), y: p[1],
        note: p[3] ? `${p[2]} estimate: miles built × Ulmer's 1870-73 spend per mile` : `${p[2]} (annual)`}))});
    if (!fhMode && EXT.length) series.push({name: "Hyperscalers, first-hand after BofA's last point", short: "First-hand", color: colOf("hyperExt"),
      markers: true, dash: true, points: EXT.map(p => ({x: p[0] + shift, y: p[1], note: p[2]}))});
    legend("lg-cx", series.map(s => ({name: s.name, color: s.color, dash: s.dash})));
    const ticks = [{x: 1946.5, label: "1865"}, {x: 1955, label: "1899"}, {x: 1960, label: "1919"}, {x: 1965, label: "//"}].concat([1970, 1975, 1980, 1985, 1990, 1995, 2000, 2005, 2010, 2015, 2020, 2025].map(y => ({x: y, label: String(y)})));
    const title = x => x < 1965 ? String(Math.round((x - 1960) * 4 + 1919)) : trueDates ? (x > 2020 ? `Four quarters to Q${Math.round((x % 1) * 4) || 4} ${Math.round((x % 1) * 4) ? Math.floor(x) : Math.floor(x) - 1}` : String(Math.floor(x))) : x > 2020 ? cxQ(x) : "Drawn at " + x.toFixed(2);
    view("c-cx", hst => lineChart(hst, series, {height: 380, xType: "num", xTicks: ticks, x0: 1946, x1: trueDates ? 2027 : 2026, yMin: 0, yMax: 7, yFmt: (v, t) => t ? v.toFixed(1) + "%" : fx(v), mode: "near", xFmt: title}),
      hst => table(hst, [{label: "Series", key: "label"}, {label: fhMode ? "Year / four quarters to" : "Year / chart point", get: r => r.year ?? cxQ(r.pos)}, {label: "% of US GDP", n: 1, get: r => fx(r.v)}],
        fhMode ? SS.flatMap(s => s.points.filter((p, i, a) => i === a.findIndex(q => q[2] === p[2])).map(p => ({label: s.label, year: p[2], v: p[1]})))
        : SS.flatMap(s => s.key === "rail" ? s.points.map(p => ({label: s.label, year: p[0], v: p[1]}))
          : s.key.startsWith("hyper") ? s.points.map(p => ({label: s.label, pos: p[0], v: p[1]}))
          : s.points.filter((p, i, a) => i === a.findIndex(q => q[2] === p[2])).map(p => ({label: s.label, year: p[2], v: p[1]})))));

    const hyperStart = (SS.find(s => s.key === "hyper") || {points: [[0]]}).points[0][0];
    const al = SS.map(s => ({name: s.label, short: shortOf(s.key, fhMode), color: colOf(s.key), markers: s.key === "exp", dash: s.key === "exp",
      points: s.points.map(p => ({x: p[0] - (s.key === "exp" ? hyperStart : s.points[0][0]), y: p[1], note: fhMode ? p[2] : s.key === "rail" ? String(p[0]) : p[2] != null ? String(p[2]) : cxQ(p[0])}))}));
    if (!fhMode && EXT.length) { const hs = (SS.find(s => s.key === "hyper") || {points: [[0]]}).points[0][0];
      al.push({name: "Hyperscalers, first-hand after BofA's last point", short: "First-hand", color: colOf("hyperExt"), markers: true, dash: true,
        points: EXT.map(p => ({x: p[0] - hs, y: p[1], note: p[2]}))}); }
    legend("lg-cx-al", al.map(s => ({name: s.name, color: s.color, dash: s.dash})));
    view("c-cx-al", hst => lineChart(hst, al, {height: 340, xType: "num", x0: 0, x1: 22, yMin: 0, yMax: 7, yFmt: (v, t) => t ? v.toFixed(1) + "%" : fx(v), mode: "near", xFmt: v => `Year ${(+v).toFixed(v % 1 ? 2 : 0)} of the cycle`}),
      hst => table(hst, [{label: "Series", key: "s"}, {label: "Years since start", n: 1, get: r => r.x.toFixed(2)}, {label: "% of US GDP", n: 1, get: r => fx(r.y)}],
        al.flatMap(s => s.points.map(p => ({s: s.name, x: p.x, y: p.y})))));

    // summary: one row per cycle
    const rws = SS.map(s => {
      const P = s.points, pk = P.reduce((a, b) => b[1] > a[1] ? b : a);
      const lab = p => fhMode ? p[2] : s.key === "rail" ? String(p[0]) : p[2] != null ? String(p[2]) : cxQ(p[0]);
      return {key: s.key, label: s.label, start: lab(P[0]), end: lab(P[P.length - 1]), v0: P[0][1], peak: pk[1], pkAt: lab(pk), last: P[P.length - 1][1],
        yrs: fhMode || s.key === "rail" ? pk[0] - P[0][0] : (pk[2] ?? pk[0]) - (P[0][2] ?? P[0][0])};
    });
    table($("#cx-sum"), [{label: "Cycle", key: "label"}, {label: "From", key: "start"}, {label: "To", key: "end"}, {label: "Start", n: 1, get: r => fx(r.v0)},
      {label: "Peak", n: 1, get: r => fx(r.peak)}, {label: "Peak at", key: "pkAt"}, {label: "Years to peak", n: 1, get: r => r.yrs.toFixed(r.yrs % 1 ? 2 : 0)},
      {label: "Last", n: 1, get: r => fx(r.last)}, {label: "Peak ÷ start", n: 1, get: r => (r.peak / r.v0).toFixed(1) + "×"},
      {label: "Peak to last", n: 1, get: r => r.last < r.peak ? "−" + Math.round((1 - r.last / r.peak) * 100) + "%" : "still rising"}],
      fhMode ? rws : rws.concat(FHS.filter(s => s.key === "hyper" && s.points.length).map(s => {
        const P = s.points, pk = P.reduce((a, b) => b[1] > a[1] ? b : a);
        return {key: "hyperFH", label: "Hyperscalers (first-hand, SEC filings)", start: P[0][2], end: P.at(-1)[2], v0: P[0][1], peak: pk[1], pkAt: pk[2],
          last: P.at(-1)[1], yrs: pk[0] - P[0][0]};
      })));
    $("#cx-src-note").textContent = fhMode
      ? "First-hand rebuild: NBER tables, BEA Fixed Assets and GDP, SEC filings and SpaceX's prospectus / earnings releases - no BofA input. Annual series are calendar-year steps; hyperscalers are the four quarters to each real quarter end. BofA's lease-adjusted line can't be rebuilt; the dashed line adds CoreWeave, Nebius and SpaceX AI instead."
      : shift ? "BofA's exhibit values (PDF vector), re-dated: each post-1970 point moved to the true end of the period it measures (+3 quarters), so BofA's last hyperscaler point sits at Q1 2026; the dashed line with dots continues it with the first-hand TTM from SEC filings. Railroads are unchanged. Switch Dating to see the placement in the original PDF."
      : "BofA's exhibit exactly as drawn in the PDF: each post-1970 point sits three quarters before the end of its four-quarter window (half a year before the start of its final quarter).";
    return rws;
  };
  const rows = renderMain(S, false);
  const rerenderMain = () => renderMain($("#cx-src").value === "fh" ? FHS : S, $("#cx-src").value === "fh");
  $("#cx-src").addEventListener("change", rerenderMain);
  $("#cx-date").addEventListener("change", rerenderMain);

  const host = $("#cx-tiles"); host.replaceChildren();
  const hy = rows.find(r => r.key === "hyper"), hla = rows.find(r => r.key === "hyperLA");
  const prior = rows.filter(r => !r.key.startsWith("hyper")).sort((a, b) => b.peak - a.peak), og = rows.find(r => r.key === "og70s");
  const tile = (t, v, d, s) => { const a = h("div", {class: "tile"}, host); h("div", {class: "t"}, a, t); h("div", {class: "v"}, a, v); if (d) h("div", {class: "d"}, a, d); h("div", {class: "s"}, a, s); };
  const xl = (d.extended || []).slice(-1)[0];
  tile("Hyperscaler capex, % of US GDP", fx(hy.last), `${(hy.last / hy.v0).toFixed(1)}× in four years`, `${hy.end} (BofA) · lease-adjusted ${fx(hla.last)}`);
  if (xl) tile(`First-hand, TTM to ${xl.ttm_ending}`, fx(xl.pct), `$${Math.round(xl.capex_bn)}bn of capex · ${(xl.pct >= og.peak ? "above" : "below")} the O&G 1981 peak`, `SEC filings of the five ÷ BEA GDP, ${EXT.length - 1} quarter${EXT.length === 2 ? "" : "s"} past BofA`);
  const x7 = (d.expanded7 || []).slice(-1)[0];
  if (x7) tile(`+ CoreWeave + Nebius + SpaceX AI, TTM to ${x7.ttm_ending}`, fx(x7.total_pct), `$${Math.round(x7.total_bn)}bn · ${Math.abs(Math.round((x7.total_pct - og.peak) * 100)) === 0 ? "level with" : x7.total_pct > og.peak ? "above" : "below"} the O&G 1981 peak (${fx(og.peak)})`, "eight names, SEC filings + SpaceX prospectus ÷ BEA GDP");
  /* compare each past peak with the latest reading: first-hand TTM when it runs past BofA (no lease adjustment, so
     conservative), else BofA's lease-adjusted last point */
  const cur = xl && EXT.length > 1 ? {v: xl.pct, who: "hyperscalers", at: ` (TTM to ${xl.ttm_ending})`} : {v: hla.last, who: "hyperscalers (LA)", at: ""};
  prior.forEach(r => tile(`${CX_SHORT[r.key]} peak`, fx(r.peak), (cur.v >= r.peak ? `▲ ${cur.who} already above` : `▼ ${cur.who} still below`) + ` by ${Math.abs(Math.round((cur.v - r.peak) * 100))}bp${cur.at}`, `${r.pkAt} · ${r.yrs} years after ${r.start}` + (r.key === "rail1870" ? " (1865-69 estimated from miles built)" : "") + (r.key === "dotcom" && dotNow ? ` · ${fx(dotNow.pct_gdp)} in ${dotNow.year}` : r.key === "rail1870" ? " · NBER, not in BofA's exhibit" : CX_EXTRA.has(r.key) ? " · BEA, not in BofA's exhibit" : "")));
  // first-hand check: table per panel + hyperscaler line, BofA vs first-hand extended
  const VERD = {rail: "Exact", og70s: "Exact", shale: "Exact", telecom: "Exact", hyper: "Matches"};
  const chk = (d.check || []).map(c => ({...c, label: by[c.key] ? by[c.key].label : c.key, verdict: VERD[c.key] || ""}));
  chk.push({key: "hyperLA", label: by.hyperLA ? by.hyperLA.label : "Hyperscalers (lease adjusted)", n: null, max: null, mean: null, rmse: null, verdict: "Not reproducible",
    source: "BofA's lease adjustment is 1–2.5× the finance-lease additions the companies tag; finance + principal repayments or operating-lease additions don't fit either. Treat it as BofA's own estimate."});
  const pp3 = v => v == null ? "–" : v.toFixed(3) + "pp";
  table($("#cx-fh"), [{label: "Panel", key: "label"}, {label: "First-hand definition", key: "source"}, {label: "Points", n: 1, get: r => r.n ?? "–"},
    {label: "Max |diff|", n: 1, get: r => pp3(r.max)}, {label: "Mean |diff|", n: 1, get: r => pp3(r.mean)}, {label: "Verdict", key: "verdict"}], chk);
  if (by.hyper && (d.extended || []).length) {
    const FH = [{name: "BofA exhibit (PDF vector)", color: CX_COL.hyper, points: by.hyper.points.map(p => ({x: p[0] + 0.75, y: p[1], note: cxQ(p[0])}))},
      {name: "First-hand: SEC capex of the five ÷ BEA GDP", short: "First-hand", color: "var(--s2)", dash: true,
       points: d.extended.map(r => ({x: cxPosOfQ(r.ttm_ending) + 0.75, y: r.pct, note: `TTM to ${r.ttm_ending}: $${Math.round(r.capex_bn)}bn`}))}];
    if ((d.expanded7 || []).length) FH.push({name: "Eight: the five + CoreWeave + Nebius + SpaceX AI (where reported periods allow)", short: "Eight names", color: "#8a5cd6",
       points: d.expanded7.map(r => ({x: cxPosOfQ(r.ttm_ending) + 0.75, y: r.total_pct, note: `TTM to ${r.ttm_ending}: $${Math.round(r.total_bn)}bn`}))});
    legend("lg-cx-fh", FH.map(s => ({name: s.name, color: s.color, dash: s.dash})));
    const qlab = x => { const y = Math.floor(x - 0.25 + 1e-9), q = Math.round((x - 0.25 - y) * 4) + 1; return `Four quarters to Q${q} ${y}`; };
    view("c-cx-fh", hst => lineChart(hst, FH, {height: 300, xType: "num", yMin: 0, yFmt: (v, t) => t ? v.toFixed(1) + "%" : fx(v), mode: "cross", xFmt: qlab,
        xTicks: [2021, 2022, 2023, 2024, 2025, 2026, 2027].map(y => ({x: y + 0.25, label: "Q1 " + y}))}),
      hst => table(hst, [{label: "Series", key: "s"}, {label: "Four quarters to", key: "q"}, {label: "BofA (PDF)", n: 1, get: r => r.v == null ? "–" : fx(r.v)}, {label: "First-hand", n: 1, get: r => fx(r.f)}, {label: "Diff", n: 1, get: r => r.v == null ? "–" : (r.v - r.f >= 0 ? "+" : "−") + Math.abs(r.v - r.f).toFixed(3) + "pp"}],
        d.extended.map(r => { const m = by.hyper.points.find(p => Math.abs(cxPosOfQ(r.ttm_ending) - p[0]) < 0.01); return {s: "Hyperscalers", q: r.ttm_ending, v: m ? m[1] : null, f: r.pct}; }).reverse()));
  }
  if ((d.quarterly || []).length) { CXQ = d; drawCxQ(); $("#cxq-mode").addEventListener("change", drawCxQ); }
  if ((d.rpo || []).length) { drawRpo(); ["#rpo-co", "#rpo-mode"].forEach(s => $(s).addEventListener("change", drawRpo)); }
  if ((d.cip || []).length) { drawCip(); ["#cip-co", "#cip-mode"].forEach(s => $(s).addEventListener("change", drawCip)); }
  if ((d.extended || []).length) {
    const drawOwn = () => {
      const pctMode = $("#cx-own-mode").value === "pct", qx = q => +q.slice(0, 4) + (+q.slice(-1) - 1) / 4 + 0.125;
      const f = pctMode ? (v, t) => t ? v.toFixed(1) + "%" : fx(v) : v => "$" + Math.round(v) + "bn";
      const S = [{name: "Five hyperscalers", color: CX_COL.hyper, markers: false, points: d.extended.map(r => ({x: qx(r.ttm_ending), y: pctMode ? r.pct : r.capex_bn, note: `TTM to ${r.ttm_ending}: $${Math.round(r.capex_bn)}bn, ${fx(r.pct)} of GDP`}))},
        {name: "Five + CoreWeave + Nebius + SpaceX AI", short: "Eight names", color: "#8a5cd6", dash: true, points: (d.expanded7 || []).map(r => ({x: qx(r.ttm_ending), y: pctMode ? r.total_pct : r.total_bn,
          note: `TTM to ${r.ttm_ending}: $${Math.round(r.total_bn)}bn (CoreWeave $${r.coreweave_bn.toFixed(1)}bn, Nebius $${r.nebius_bn.toFixed(1)}bn, SpaceX AI $${r.spacex_ai_bn.toFixed(1)}bn), ${fx(r.total_pct)} of GDP`}))}];
      const marks = [];
      if (pctMode) prior.forEach(r => S.push({name: `${CX_SHORT[r.key]} peak ${r.pkAt}`, short: `${CX_SHORT[r.key]} ${r.pkAt}`, color: CX_COL[r.key], dash: true, markers: false,
        points: [{x: qx(d.extended[0].ttm_ending), y: r.peak}, {x: qx(d.extended[d.extended.length - 1].ttm_ending), y: r.peak}]}));
      legend("lg-cx-own", S.map(s => ({name: s.name, color: s.color, dash: s.dash})));
      const y0 = +d.extended[0].ttm_ending.slice(0, 4);
      view("c-cx-own", hst => lineChart(hst, S, {height: 360, xType: "num", yMin: 0, yMax: pctMode ? 2.5 : null, yFmt: f, mode: "near", xFmt: x => { const y = Math.floor(x), q = Math.floor((x - y) * 4) + 1; return `Four quarters to Q${q} ${y}`; },
          xTicks: Array.from({length: 8}, (_, i) => y0 + i).map(y => ({x: y + 0.125, label: "Q1 " + y}))}),
        hst => { const E7 = Object.fromEntries((d.expanded7 || []).map(r => [r.ttm_ending, r]));
          table(hst, [{label: "Four quarters to", key: "ttm_ending"}, {label: "Five ($bn)", n: 1, get: r => Math.round(r.capex_bn)}, {label: "Five, % GDP", n: 1, get: r => fx(r.pct)},
            {label: "CoreWeave ($bn)", n: 1, get: r => E7[r.ttm_ending] ? E7[r.ttm_ending].coreweave_bn.toFixed(1) : "–"}, {label: "Nebius ($bn)", n: 1, get: r => E7[r.ttm_ending] ? E7[r.ttm_ending].nebius_bn.toFixed(1) : "–"}, {label: "SpaceX AI ($bn)", n: 1, get: r => E7[r.ttm_ending] ? E7[r.ttm_ending].spacex_ai_bn.toFixed(1) : "–"},
            {label: "Eight ($bn)", n: 1, get: r => E7[r.ttm_ending] ? Math.round(E7[r.ttm_ending].total_bn) : "–"}, {label: "Eight, % GDP", n: 1, get: r => E7[r.ttm_ending] ? fx(E7[r.ttm_ending].total_pct) : "–"}], [...d.extended].reverse()); });
    };
    drawOwn();
    $("#cx-own-mode").addEventListener("change", drawOwn);
  }
  if (d.xlsx) $("#cx-xlsx").href = "/download-capex/" + encodeURIComponent(d.xlsx);
}

/* ================================================================ credit spreads */
let HY = null;
const NBER = [["2001-03-01", "2001-11-30"], ["2007-12-01", "2009-06-30"], ["2020-02-01", "2020-04-30"]];
const bp = v => v == null ? "–" : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(Math.round(v * 100)) + "bp";
const ord = v => { const n = Math.round(v * 100), s = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({1: "st", 2: "nd", 3: "rd"})[n % 10] || "th"; return n + s; };
function hyPts(key, start) {
  // long ranges: keep the last close of each week so the chart stays light
  const pts = HY.series[key].points.filter(p => !start || T(p[0]) >= start);
  const thin = pts.length > 1500 ? pts.filter((p, i) => i === pts.length - 1 || new Date(T(pts[i + 1][0])).getUTCDay() < new Date(T(p[0])).getUTCDay()) : pts;
  return thin.map(p => ({x: T(p[0]), y: p[1]}));
}
function median(a) { const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; }
function drawCredit() {
  const st = HY.stats, host = $("#hy-tiles"); host.replaceChildren();
  [["DFII10", "10-year real yield"], ["THREEFYTP10", "10-year term premium"], ["BAMLH0A1HYBB", "BB spread (OAS)"], ["BAMLH0A3HYC", "CCC & lower spread (OAS)"], ["gap", "CCC minus BB"]].forEach(([k, title]) => {
    const r = st[k]; if (!r) return;
    const a = h("div", {class: "tile"}, host);
    h("div", {class: "t"}, a, title);
    h("div", {class: "v"}, a, k === "gap" ? r.value.toFixed(2) + "pp" : r.value.toFixed(2) + "%");
    if (r.d7 != null) { const g = r.value - r.d7, dd = h("div", {class: "d"}, a); h("span", {class: g > 0.004 ? "down" : g < -0.004 ? "up" : ""}, dd, (g > 0.004 ? "▲ " : g < -0.004 ? "▼ " : "● ") + bp(g)); dd.appendChild(document.createTextNode(` vs a week earlier · ${bp(r.value - r.d365)} vs a year`)); }
    h("div", {class: "s"}, a, `${fmtDate(T(r.date))} · ${ord(r.pctile_all)} percentile since ${r.first.slice(0, 4)} (${ord(r.pctile_2010)} since 2010)`);
    const sp = spark(HY.series[k].points.slice(-260).map(p => p[1]), "var(--s1)"); if (sp) a.appendChild(sp);
  });

  const marks = NBER.map(([a, b]) => ({x0: T(a), x1: T(b), label: "Recession"}));
  if (HY.series.DFII10) {
    const rd = +$("#rt-range").value, rend = Math.max(...["DFII10", "DGS10"].filter(k => st[k]).map(k => T(st[k].date))), rstart = rd ? rend - rd * 864e5 : T("2003-01-01");
    const R = [["DGS10", "var(--ink-2)", $("#rt-nominal").checked], ["DFII10", "var(--s1)", true], ["THREEFYTP10", "var(--s2)", true], ["breakeven", "var(--s3)", $("#rt-be").checked]]
      .filter(([k, , on]) => on && HY.series[k]).map(([k, col]) => ({name: HY.series[k].label, short: HY.series[k].short, color: col, dash: k === "DGS10", markers: false, points: hyPts(k, rstart)}));
    legend("lg-rates", R.map(s => ({name: s.name, color: s.color, dash: s.dash})));
    const lo = Math.min(0, ...R.flatMap(s => s.points.map(p => p.y)));
    view("c-rates", hst => lineChart(hst, R, {height: 340, yFmt: (v, tick) => tick ? +v.toFixed(1) + "%" : v.toFixed(2) + "%", yMin: Math.floor(lo), mode: "cross", title: x => fmtDate(x), marks}),
      hst => { const L = Object.fromEntries(R.map(s => [s.short, Object.fromEntries(s.points.map(p => [p.x, p.y]))])), dates = [...new Set(R.flatMap(s => s.points.map(p => p.x)))].sort((a, b) => b - a);
        table(hst, [{label: "Date", get: x => new Date(x).toISOString().slice(0, 10)}].concat(R.map(s => ({label: s.short, n: 1, get: x => L[s.short][x] == null ? "–" : L[s.short][x].toFixed(2) + "%"}))), dates); });
  }
  const days = +$("#hy-range").value, end = T(st.BAMLH0A3HYC.date), start = days ? end - days * 864e5 : null;
  const S = [["BAMLH0A3HYC", "var(--s2)"], ["BAMLH0A1HYBB", "var(--s1)"]].filter(([k]) => HY.series[k]).map(([k, col]) => ({name: HY.series[k].label, short: HY.series[k].short, color: col, markers: false, points: hyPts(k, start)}));
  legend("lg-hy", S.map(s => ({name: s.name, color: s.color})));
  const log = $("#hy-scale").value === "log";
  view("c-hy", hst => lineChart(hst, S, {height: 360, yFmt: (v, tick) => tick ? +v.toFixed(1) + "%" : v.toFixed(2) + "%", log, yMin: log ? null : 0, mode: "cross", title: x => fmtDate(x), marks}),
    hst => { const L = Object.fromEntries(S.map(s => [s.short, Object.fromEntries(s.points.map(p => [p.x, p.y]))])), dates = [...new Set(S.flatMap(s => s.points.map(p => p.x)))].sort((a, b) => b - a);
      table(hst, [{label: "Date", get: r => new Date(r).toISOString().slice(0, 10)}].concat(S.map(s => ({label: s.short + " OAS", n: 1, get: r => L[s.short][r] == null ? "–" : L[s.short][r].toFixed(2) + "%"})), [{label: "CCC − BB", n: 1, get: r => L["CCC & lower"][r] != null && L.BB[r] != null ? (L["CCC & lower"][r] - L.BB[r]).toFixed(2) + "pp" : "–"}]), dates); });

  [["gap", "c-hy-gap", v => v.toFixed(1) + "pp", "var(--s3)"], ["ratio", "c-hy-ratio", v => v.toFixed(1) + "×", "var(--s4)"]].forEach(([k, id, f, col]) => {
    if (!HY.series[k]) return;
    const pts = hyPts(k, start), med = median(HY.series[k].points.map(p => p[1]));
    const S2 = [{name: HY.series[k].label, color: col, markers: false, points: pts},
      {name: "Median since 1996", short: "1996+ median", color: "var(--axis)", dash: true, markers: false, points: [{x: pts[0].x, y: med}, {x: pts[pts.length - 1].x, y: med}]}];
    view(id, hst => lineChart(hst, S2, {height: 260, yFmt: (v, tick) => tick ? f(v) : (k === "gap" ? v.toFixed(2) + "pp" : v.toFixed(2) + "×"), yMin: 0, mode: "cross", title: x => fmtDate(x), marks}),
      hst => table(hst, [{label: "Date", get: r => new Date(r.x).toISOString().slice(0, 10)}, {label: HY.series[k].label, n: 1, get: r => f(r.y)}], [...pts].reverse()));
  });

  const rows = ["DFII10", "THREEFYTP10", "DGS10", "breakeven", "BAMLH0A1HYBB", "BAMLH0A3HYC", "gap", "ratio"].map(k => st[k] && {k, ...st[k]}).filter(Boolean);
  const fv = r => r.k === "ratio" ? r.value.toFixed(2) + "×" : r.value.toFixed(2) + (r.k === "gap" ? "pp" : "%");
  const fx = (r, v) => r.k === "ratio" ? v.toFixed(2) + "×" : v.toFixed(2) + (r.k === "gap" ? "pp" : "%");
  const ch = (r, b) => b == null ? "–" : r.k === "ratio" ? (r.value - b >= 0 ? "+" : "−") + Math.abs(r.value - b).toFixed(2) + "×" : bp(r.value - b);
  table($("#hy-latest"), [{label: "Series", get: r => r.label + (/^[A-Z0-9]+$/.test(r.k) ? ` (${r.k})` : "")}, {label: "Latest", n: 1, get: fv}, {label: "As of", key: "date"},
    {label: "1 week", n: 1, get: r => ch(r, r.d7)}, {label: "1 month", n: 1, get: r => ch(r, r.d30)}, {label: "1 year", n: 1, get: r => ch(r, r.d365)}, {label: "YTD", n: 1, get: r => ch(r, r.ytd_base)},
    {label: "Pctile, full history", n: 1, get: r => ord(r.pctile_all) + " (" + r.first.slice(0, 4) + "+)"}, {label: "Pctile since 2010", n: 1, get: r => ord(r.pctile_2010)},
    {label: "Low", n: 1, get: r => `${fx(r, r.min)} (${r.min_date.slice(0, 7)})`}, {label: "High", n: 1, get: r => `${fx(r, r.max)} (${r.max_date.slice(0, 7)})`}], rows);
  const ck = $("#hy-checks"); ck.replaceChildren();
  if (HY.checks.length) { h("h3", null, ck, "Revisions found (FRED now reports a different value for a stored day; FRED's value was kept)"); const box = h("div", {class: "tblwrap"}, ck);
    table(box, [{label: "Checked", key: "checked"}, {label: "Series", key: "series"}, {label: "Date", key: "date"}, {label: "Stored", key: "stored", n: 1}, {label: "FRED", key: "fred", n: 1}], HY.checks); }
}
async function loadCredit() {
  HY = await api("/api/spreads");
  if (!HY.stats.BAMLH0A3HYC) { $("#hy-tiles").textContent = "No spread data yet - run credit-spreads/spreads_update.py."; return; }
  $("#hy-range").addEventListener("change", drawCredit);
  $("#hy-scale").addEventListener("change", drawCredit);
  ["#rt-range", "#rt-nominal", "#rt-be"].forEach(id => $(id).addEventListener("change", drawCredit));
  drawCredit();
}

/* ================================================================ data */
let poll = null;
async function refreshStatus(d) {
  d = d || await api("/api/update");
  const st = d.state || {}, kv = $("#d-state"); kv.replaceChildren();
  [["Latest BTOS period", st.latest_smpdt + (st.published ? ` (published ${st.published})` : "")], ["Tracker data", META.tracker_wave ? fmtMonth(T(META.tracker_wave)) + " survey" : "–"], ["Workbook built", (st.built || "–").replace("T", " ")],
   ["Update job", d.running ? "running since " + d.started.replace("T", " ") : d.finished ? `finished ${d.finished.replace("T", " ")} (exit ${d.rc})` : "idle"]].forEach(([k, v]) => { h("dt", null, kv, k); h("dd", null, kv, v); });
  $("#d-log").textContent = (d.log || []).join("\n");
  $("#d-run").disabled = $("#d-force").disabled = d.running;
  const fl = $("#d-files"); fl.replaceChildren();
  (d.workbooks || []).forEach((w, i) => { const li = h("li", null, fl); h("a", {href: "/download/" + encodeURIComponent(w)}, li, w); if (!i) li.appendChild(document.createTextNode("  (latest)")); });
  [["history.csv", "BTOS AI history, long format (all levels, answers, SEs)"], ["tracker.csv", "GenAI Adoption Tracker history, long format"]].forEach(([f, n]) => { const li = h("li", null, fl); h("a", {href: "/download/" + f}, li, n); });
  if (d.running && !poll) poll = setInterval(refreshStatus, 3000);
  if (!d.running && poll) { clearInterval(poll); poll = null; if (d.rc === 0) setTimeout(() => location.reload(), 800); }
}
function loadData() {
  const go = force => fetch(`/api/update${force ? "?force=1" : ""}`, {method: "POST"}).then(r => r.json()).then(refreshStatus);
  $("#d-run").addEventListener("click", () => go(false));
  $("#d-force").addEventListener("click", () => go(true));
  refreshStatus();
}

const LOADERS = {overview: loadOverview, firms: loadFirms, workers: loadWorkers, compare: loadCompare, fed: loadFed, assistants: loadAssistants, tokens: loadTokens, soa: loadSoa, gpu: loadGpu, credit: loadCredit, capex: capexTab, hcapex: capexTab, ramp: loadRamp, databricks: loadDatabricks, vercel: loadVercel, opencode: loadOpencode, menlo: loadMenlo, aei: loadAei, tokenecon: loadTokenEcon, pot: loadPot, rampadopt: loadRampAdopt, arr: loadArr, circular: loadCircular, population: loadPopulation, coverage: loadCoverage, data: loadData};
async function boot(again) {
  META = await api("/api/meta");
  document.body.classList.toggle("hosted", !!META.hosted);
  $("#asof").textContent = `BTOS to ${fmtDate(T(META.btos_ref_end))} · tracker ${META.tracker_wave ? fmtMonth(T(META.tracker_wave)) : "–"}`;
  badge();
  if (!again) showTab(location.hash.slice(1) || "overview");
}
boot().catch(e => { document.querySelector("main").prepend(h("p", {class: "bad"}, null, "Could not load data: " + e.message)); });
