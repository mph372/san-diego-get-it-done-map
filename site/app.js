/* What San Diego reports — interactive Get It Done map.
   Data comes from data/ (built by data-prep/build_data.py). No build step. */
(() => {
  'use strict';

  // ---------- design tokens ----------
  const BG = '#E4EDF0', INK = '#16283A', NONE = '#F4F7F8', RING = '#6E7F8B';
  // Fixed color per complaint (color follows the complaint, never its rank).
  const COLORS = {
    'Illegal dumping': '#C81E5E', 'Parked over 72 hours': '#1583C4', 'Missed trash pickup': '#F2A100',
    'Encampments': '#5B3A9E', 'Illegal parking': '#4E9A2E', 'Graffiti': '#16283A', 'Potholes': '#9AA3A9',
  };
  // Complaints that get their own dot color when zoomed in; everything else is a hollow ring.
  const DOT = ['Illegal dumping', 'Parked over 72 hours', 'Missed trash pickup', 'Encampments', 'Illegal parking', 'Graffiti'];
  // Light-to-dark ramps (validated against the page background) for single-complaint maps.
  const RAMPS = {
    'Illegal dumping': ['#EC7A95', '#D84A74', '#B91C57', '#8A123F', '#5E0828'],
    'Parked over 72 hours': ['#6CAAD9', '#388CC6', '#056EA7', '#02507C', '#003554'],
    'Missed trash pickup': ['#CE974A', '#B2770B', '#8D5C00', '#684300', '#462B00'],
    'Encampments': ['#A795E0', '#8B72CE', '#6E52B1', '#513B84', '#35265A'],
    'Illegal parking': ['#7FB46D', '#56983D', '#347A10', '#245A09', '#163C03'],
    'Graffiti': ['#8BA6C2', '#6C88A4', '#4E6A87', '#314E6B', '#153350'],
    _slate: ['#87A8C0', '#6889A2', '#496C85', '#2C5069', '#0D354E'],
  };
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const MSTART = [1, 32, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335, 366]; // day of year, 2026
  const X0 = -117.3, Y0 = 32.5;
  const CITY = [[-117.29, 32.53], [-116.9, 33.12]];
  const SHARE_MIN = 100; // neighborhoods need this many requests to be ranked by share

  const state = { cat: -1, measure: 'count', m0: 0, m1: 11, nb: -1 };
  let S, GEO, LABELS, map, OTHER, CITYM, BBOX = [], hasGlyphs = true;
  let ptsCache = new Map(), playing = null, showAllCats = false, lastCalc = null, hovered = -1, popup = null, panelKey = '';

  const $ = (id) => document.getElementById(id);
  const fmt = (n) => n.toLocaleString('en-US');
  const pct = (v) => { const p = v * 100; return (p >= 10 || p === 0 ? Math.round(p) : p.toFixed(1)) + '%'; };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const catName = (c) => S.categories[c];
  const colorOf = (c) => COLORS[catName(c)];
  const rampOf = (c) => RAMPS[catName(c)] || RAMPS._slate;
  const lastDay = () => +S.through.slice(8, 10);
  const monthLabel = (m) => (m === 11 ? `Dec 1–${lastDay()}` : LONG[m]);
  function rangeText() {
    const { m0, m1 } = state;
    if (m0 === 0 && m1 === 11) return 'all of 2026';
    if (m0 === m1) return m0 === 11 ? `Dec 1–${lastDay()}, 2026` : `${LONG[m0]} 2026`;
    return `${MONTHS[m0]}–${m1 === 11 ? `Dec ${lastDay()}` : MONTHS[m1]} 2026`;
  }

  // ---------- numbers for the current filters ----------
  function calc() {
    const n = S.counts.length, k = S.categories.length;
    const cc = [], tot = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      const row = new Array(k);
      for (let c = 0; c < k; c++) {
        let s = 0; const a = S.counts[i][c];
        for (let m = state.m0; m <= state.m1; m++) s += a[m];
        row[c] = s; tot[i] += s;
      }
      cc.push(row);
    }
    const win = cc.map((row) => {
      let best = -1, bv = 0;
      // exact ties go to the alphabetically first complaint, matching the poster
      row.forEach((v, c) => { if (c !== OTHER && v > 0 && (v > bv || (v === bv && catName(c) < catName(best)))) { bv = v; best = c; } });
      return best;
    });
    let vals = null, breaks = null;
    if (state.cat >= 0) {
      vals = cc.map((row, i) => (state.measure === 'share' ? (tot[i] ? row[state.cat] / tot[i] : 0) : row[state.cat]));
      breaks = breaksFor(vals, state.measure === 'share');
    }
    return (lastCalc = { cc, tot, win, vals, breaks });
  }
  function niceRound(x, share) {
    if (share) { const p = x * 100, step = p < 2 ? 0.5 : p < 10 ? 1 : 5; return Math.max(step, Math.round(p / step) * step) / 100; }
    if (x < 10) return Math.max(1, Math.round(x));
    const step = Math.pow(10, Math.floor(Math.log10(x))) / 2;
    return Math.max(step, Math.round(x / step) * step);
  }
  function breaksFor(vals, share) {
    const s = vals.filter((v) => v > 0).sort((a, b) => a - b);
    if (!s.length) return [];
    const out = [];
    [0.2, 0.4, 0.6, 0.8].forEach((p) => {
      const r = niceRound(s[Math.min(s.length - 1, Math.floor(p * s.length))], share);
      if (r > 0 && (!out.length || r > out[out.length - 1])) out.push(r);
    });
    return out;
  }
  function classOf(v, breaks) { let j = 0; while (j < breaks.length && v >= breaks[j]) j++; return j; }
  function classColor(j, nClasses, ramp) { return ramp[nClasses <= 1 ? 4 : Math.round((j * 4) / (nClasses - 1))]; }
  function classLabels(breaks, share) {
    const f = (v) => (share ? pct(v) : fmt(v));
    const out = [];
    for (let j = 0; j <= breaks.length; j++) {
      if (j === 0) out.push(breaks.length ? `Under ${f(breaks[0])}` : 'Any');
      else if (j === breaks.length) out.push(`${f(breaks[j - 1])}+`);
      else out.push(share ? `${f(breaks[j - 1])}–${f(breaks[j])}` : `${f(breaks[j - 1])}–${fmt(breaks[j] - 1)}`);
    }
    return out;
  }
  function rankOf(i, vals) { let r = 1; vals.forEach((v) => { if (v > vals[i]) r++; }); return r; }

  // ---------- map ----------
  async function loadStyle() {
    try {
      const r = await fetch('https://tiles.openfreemap.org/styles/positron');
      if (!r.ok) throw new Error('style');
      return await r.json();
    } catch (e) {
      hasGlyphs = false; // offline or blocked: plain background, no street map
      return { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': BG } }] };
    }
  }
  function restyle(style) {
    const set = (id, prop, v) => { try { map.setPaintProperty(id, prop, v); } catch (e) { /* layer missing in this style */ } };
    style.layers.forEach((l) => {
      const id = l.id;
      if (/^(label_country|label_state|label_city|highway-shield|road_shield|boundary)/.test(id)) { map.setLayoutProperty(id, 'visibility', 'none'); return; }
      if (l.type === 'background') set(id, 'background-color', BG);
      else if (id === 'water') set(id, 'fill-color', '#C6D9E1');
      else if (/^(park|landuse|landcover)/.test(id)) set(id, 'fill-color', '#DBE5E8');
      else if (id === 'building') { set(id, 'fill-color', '#D6E0E4'); set(id, 'fill-outline-color', '#CCD7DC'); }
      else if (l.type === 'line' && /casing/.test(id)) set(id, 'line-color', '#CBD7DD');
      else if (l.type === 'line' && /^(highway|road)/.test(id)) set(id, 'line-color', '#FFFFFF');
      else if (l.type === 'symbol' && /^label_/.test(id)) { set(id, 'text-color', '#4A5D6C'); set(id, 'text-halo-color', BG); }
      else if (l.type === 'symbol' && /name/.test(id)) { set(id, 'text-color', '#5C6E7B'); set(id, 'text-halo-color', '#FFFFFF'); }
    });
  }
  function hatchImage() {
    const c = document.createElement('canvas'); c.width = c.height = 8;
    const g = c.getContext('2d');
    g.fillStyle = NONE; g.fillRect(0, 0, 8, 8);
    g.strokeStyle = INK; g.lineWidth = 1.5; g.beginPath();
    g.moveTo(0, 8); g.lineTo(8, 0); g.moveTo(-2, 2); g.lineTo(2, -2); g.moveTo(6, 10); g.lineTo(10, 6); g.stroke();
    return g.getImageData(0, 0, 8, 8);
  }
  function addLayers(style) {
    const firstSymbol = (style.layers.find((l) => l.type === 'symbol') || {}).id;
    map.addImage('hatch', hatchImage());
    map.addSource('nb', { type: 'geojson', data: GEO, promoteId: 'i' });
    map.addSource('pts', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    const sel = ['boolean', ['feature-state', 'sel'], false], dim = ['boolean', ['feature-state', 'dim'], false];
    map.addLayer({ id: 'nb-fill', type: 'fill', source: 'nb', paint: {
      'fill-color': ['to-color', ['coalesce', ['feature-state', 'fill'], '#D5DEE3']],
      'fill-opacity': ['interpolate', ['linear'], ['zoom'], 10, ['case', sel, 0.1, dim, 0.42, 0.94], 14, ['case', sel, 0.03, dim, 0.16, 0.62]],
      'fill-color-transition': { duration: 300 },
    } }, firstSymbol);
    map.addLayer({ id: 'nb-hatch', type: 'fill', source: 'nb', paint: {
      'fill-pattern': 'hatch',
      'fill-opacity': ['case', ['boolean', ['feature-state', 'hatch'], false], ['case', sel, 0.1, dim, 0.4, 0.9], 0],
    } }, firstSymbol);
    map.addLayer({ id: 'nb-line', type: 'line', source: 'nb', paint: {
      'line-color': '#FFFFFF', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 14, 1.6],
    } }, firstSymbol);
    map.addLayer({ id: 'nb-hover', type: 'line', source: 'nb', filter: ['==', ['get', 'i'], -1], paint: { 'line-color': INK, 'line-width': 2 } });
    map.addLayer({ id: 'nb-sel', type: 'line', source: 'nb', filter: ['==', ['get', 'i'], -1], paint: { 'line-color': INK, 'line-width': 3 } });
    map.addLayer({ id: 'pts', type: 'circle', source: 'pts', layout: { 'circle-sort-key': ['get', 'z'] }, paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 1.8, 14, 3.4, 17, 7],
      'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 11, 0.4, 15, 1.1],
      'circle-color': '#FFFFFF', 'circle-stroke-color': RING,
    } });
    if (hasGlyphs) {
      map.addSource('labels', { type: 'geojson', data: LABELS });
      map.addLayer({ id: 'nb-labels', type: 'symbol', source: 'labels', minzoom: 11.3, layout: {
        'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 11.3, 11, 15, 15],
        'text-max-width': 7, 'text-padding': 4,
      }, paint: { 'text-color': INK, 'text-halo-color': 'rgba(244,248,249,0.92)', 'text-halo-width': 1.6 } });
    }
  }
  function paintMap(r) {
    if (!map || !map.getSource('nb')) return;
    const top = state.cat < 0;
    const ramp = top ? null : rampOf(state.cat);
    const nClasses = top ? 0 : r.breaks.length + 1;
    r.tot.forEach((t, i) => {
      let fill = NONE, hatch = false;
      if (top) {
        const w = r.win[i];
        if (w >= 0) { fill = colorOf(w) || NONE; hatch = !colorOf(w); }
      } else if (r.vals[i] > 0) fill = classColor(classOf(r.vals[i], r.breaks), nClasses, ramp);
      map.setFeatureState({ source: 'nb', id: i }, { fill, hatch, sel: i === state.nb, dim: state.nb >= 0 && i !== state.nb });
    });
    map.setFilter('nb-sel', ['==', ['get', 'i'], state.nb]);
    paintPoints();
  }
  function paintPoints() {
    if (!map || !map.getLayer('pts')) return;
    const f = ['all', ['>=', ['get', 't'], MSTART[state.m0]], ['<', ['get', 't'], MSTART[state.m1 + 1]]];
    if (state.cat >= 0) f.push(['==', ['get', 'c'], state.cat]);
    map.setFilter('pts', f);
    if (state.cat >= 0) {
      map.setPaintProperty('pts', 'circle-color', colorOf(state.cat) || INK);
      map.setPaintProperty('pts', 'circle-stroke-color', '#FFFFFF');
    } else {
      const m = []; DOT.forEach((name) => { const c = S.categories.indexOf(name); if (c >= 0) m.push(c, COLORS[name]); });
      const w = []; DOT.forEach((name) => { const c = S.categories.indexOf(name); if (c >= 0) w.push(c, '#FFFFFF'); });
      map.setPaintProperty('pts', 'circle-color', ['match', ['get', 'c'], ...m, '#FFFFFF']);
      map.setPaintProperty('pts', 'circle-stroke-color', ['match', ['get', 'c'], ...w, RING]);
    }
  }
  async function loadPoints(i) {
    if (ptsCache.has(i)) return ptsCache.get(i);
    const r = await fetch(`data/points/${S.neighborhoods[i].slug}.json`, { cache: 'no-cache' });
    const p = await r.json();
    // the data is rebuilt daily: if this page was opened before the latest rebuild, its lists may not match the dots
    if (p.sig !== S.sig) {
      const key = 'reloaded-for';
      if (sessionStorage.getItem(key) !== p.sig) { sessionStorage.setItem(key, p.sig); location.reload(); }
      throw new Error('The data was updated. Reload the page.');
    }
    const dotIdx = new Set(DOT.map((n) => S.categories.indexOf(n)));
    const features = p.x.map((x, j) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [X0 + x / 1e5, Y0 + p.y[j] / 1e5] },
      properties: { c: p.c[j], t: p.t[j], s: p.s[j], k: p.k[j], z: dotIdx.has(p.c[j]) ? 1 : 0 },
    }));
    const fc = { type: 'FeatureCollection', features };
    ptsCache.set(i, fc);
    return fc;
  }

  // ---------- selection ----------
  async function selectNb(i, fly = true) {
    stopPlay();
    state.nb = i; showAllCats = false;
    hideTip();
    $('back').hidden = i < 0;
    if (i < 0) {
      map.getSource('pts').setData({ type: 'FeatureCollection', features: [] });
      if (fly) map.fitBounds(CITY, { padding: 24, duration: 900 });
      render();
      return;
    }
    if (fly) map.fitBounds(BBOX[i], { padding: 48, maxZoom: 15.5, duration: 900 });
    render();
    const fc = await loadPoints(i);
    if (state.nb === i) map.getSource('pts').setData(fc);
  }

  // ---------- tooltip & popups ----------
  function showTip(i, pt) {
    const r = lastCalc, tip = $('tip');
    const name = S.neighborhoods[i].name;
    let html = `<h3>${esc(name)}</h3>`;
    if (state.cat < 0) {
      html += `<div class="sub">${fmt(r.tot[i])} requests · ${esc(rangeText())}</div>`;
      r.cc[i].map((v, c) => [v, c]).filter(([v, c]) => c !== OTHER && v > 0).sort((a, b) => b[0] - a[0]).slice(0, 3)
        .forEach(([v, c]) => { html += `<div class="row"><span>${esc(catName(c))}</span><b>${fmt(v)}</b></div>`; });
    } else {
      const v = r.cc[i][state.cat], sh = r.tot[i] ? v / r.tot[i] : 0;
      html += `<div class="sub">${esc(rangeText())}</div>`;
      html += `<div class="row"><span>${esc(catName(state.cat))}</span><b>${fmt(v)}</b></div>`;
      html += `<div class="row"><span>Share of all requests here</span><b>${pct(sh)}</b></div>`;
      html += `<div class="row"><span>Rank (${state.measure === 'share' ? 'by share' : 'by reports'})</span><b>#${rankOf(i, r.vals)} of ${r.vals.length}</b></div>`;
    }
    if (state.nb >= 0 && i !== state.nb) html += `<div class="sub" style="margin: 6px 0 0">Click to switch to ${esc(name)}</div>`;
    else if (state.nb < 0) html += `<div class="sub" style="margin: 6px 0 0">Click to zoom in and see every request</div>`;
    tip.innerHTML = html; tip.hidden = false;
    const wrap = tip.parentElement.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = `${pt.x + 16 + w > wrap.width ? pt.x - w - 12 : pt.x + 16}px`;
    tip.style.top = `${Math.max(8, Math.min(pt.y + 16, wrap.height - h - 8))}px`;
  }
  function hideTip() { $('tip').hidden = true; if (map && map.getLayer('nb-hover')) map.setFilter('nb-hover', ['==', ['get', 'i'], -1]); hovered = -1; }
  function dateOf(t) { return new Date(Date.UTC(2026, 0, t)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }); }
  function pointPopup(features, lngLat) {
    const sorted = features.slice().sort((a, b) => b.properties.t - a.properties.t); // newest first
    const rows = sorted.slice(0, 6).map((f) => {
      const p = f.properties, detail = S.details[p.k] || '';
      return `<div style="margin-bottom: 6px"><b>${esc(catName(p.c))}</b><br>${detail ? esc(detail) + '<br>' : ''}${dateOf(p.t)} · ${esc(S.status[p.s] || '')}</div>`;
    }).join('');
    const more = features.length > 6 ? `<div style="color: #4A5D6C">+ ${features.length - 6} more at this spot</div>` : '';
    const head = features.length > 1 ? `<div style="color: #4A5D6C; margin-bottom: 6px">${features.length} requests here</div>` : '';
    closePopup();
    popup = new maplibregl.Popup({ maxWidth: '280px' }).setLngLat(lngLat).setHTML(head + rows + more).addTo(map);
  }
  function closePopup() { if (popup) { popup.remove(); popup = null; } }
  function wireMap() {
    map.on('mousemove', 'nb-fill', (e) => {
      const f = e.features[0]; if (!f) return;
      const i = f.properties.i;
      if (state.nb === i) { hideTip(); map.getCanvas().style.cursor = ''; return; }
      map.getCanvas().style.cursor = 'pointer';
      if (hovered !== i) { hovered = i; map.setFilter('nb-hover', ['==', ['get', 'i'], i]); }
      showTip(i, e.point);
    });
    map.on('mouseleave', 'nb-fill', () => { map.getCanvas().style.cursor = ''; hideTip(); });
    map.on('mouseenter', 'pts', () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('click', (e) => {
      const b = [[e.point.x - 4, e.point.y - 4], [e.point.x + 4, e.point.y + 4]];
      const p = map.getLayer('pts') ? map.queryRenderedFeatures(b, { layers: ['pts'] }) : [];
      if (p.length) { pointPopup(p, e.lngLat); return; }
      const n = map.queryRenderedFeatures(e.point, { layers: ['nb-fill'] });
      if (n.length && n[0].properties.i !== state.nb) { selectNb(n[0].properties.i); syncHash(); }
    });
  }

  // ---------- timeline ----------
  function buildMonths() {
    const box = $('months');
    box.innerHTML = MONTHS.map((m, j) => `<button type="button" class="month" data-m="${j}" aria-pressed="true"><span class="bar"></span><span class="m">${m}</span></button>`).join('');
    let start = -1;
    const idxAt = (x) => { const r = box.getBoundingClientRect(); return Math.max(0, Math.min(11, Math.floor(((x - r.left) / r.width) * 12))); };
    box.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault(); stopPlay();
      start = idxAt(e.clientX); box.setPointerCapture(e.pointerId);
      setRange(start, start);
    });
    box.addEventListener('pointermove', (e) => {
      if (start < 0) return;
      const j = idxAt(e.clientX);
      setRange(Math.min(start, j), Math.max(start, j));
    });
    const end = () => { if (start >= 0) { start = -1; syncHash(); } };
    box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
    box.addEventListener('click', (e) => {
      // keyboard activation (Enter/Space) arrives as a click with detail 0
      const b = e.target.closest('.month'); if (!b || e.detail !== 0) return;
      const j = +b.dataset.m; stopPlay();
      if (e.shiftKey) setRange(Math.min(state.m0, j), Math.max(state.m1, j)); else setRange(j, j);
      syncHash();
    });
  }
  function setRange(a, b) { if (a === state.m0 && b === state.m1) return; state.m0 = a; state.m1 = b; render(); }
  function paintTimeline() {
    const vals = MONTHS.map((_, m) => {
      if (state.nb >= 0) {
        const row = S.counts[state.nb];
        return state.cat >= 0 ? row[state.cat][m] : row.reduce((s, a) => s + a[m], 0);
      }
      return state.cat >= 0 ? CITYM[state.cat][m] : CITYM.reduce((s, a) => s + a[m], 0);
    });
    const mx = Math.max(1, ...vals);
    const sel = state.cat >= 0 ? (colorOf(state.cat) || rampOf(state.cat)[2]) : INK;
    $('months').style.setProperty('--sel', sel);
    const where = state.nb >= 0 ? S.neighborhoods[state.nb].name : 'San Diego';
    const what = state.cat >= 0 ? `${catName(state.cat)} reports` : 'requests';
    [...$('months').children].forEach((b, m) => {
      const on = m >= state.m0 && m <= state.m1;
      b.setAttribute('aria-pressed', on);
      b.querySelector('.bar').style.height = `${Math.round((vals[m] / mx) * 50)}px`;
      const lbl = `${monthLabel(m)}: ${fmt(vals[m])} ${what} in ${where}`;
      b.title = lbl; b.setAttribute('aria-label', lbl);
    });
    $('range-label').textContent = `${state.m0 === 0 && state.m1 === 11 ? 'All of 2026' : rangeText().replace(/^./, (c) => c.toUpperCase())} · ${fmt(vals.slice(state.m0, state.m1 + 1).reduce((a, b) => a + b, 0))} ${what}`;
  }
  function stopPlay() {
    if (!playing) return;
    clearInterval(playing); playing = null;
    $('play').setAttribute('aria-pressed', 'false');
    $('play-text').textContent = 'Play by month';
    $('play-icon').setAttribute('d', 'M2 1l9 5-9 5z');
  }
  function togglePlay() {
    if (playing) { stopPlay(); return; }
    $('play').setAttribute('aria-pressed', 'true');
    $('play-text').textContent = 'Pause';
    $('play-icon').setAttribute('d', 'M2 1h3v10H2zM7 1h3v10H7z');
    const step = () => {
      const next = state.m0 === state.m1 && state.m0 < 11 ? state.m0 + 1 : 0;
      setRange(next, next); syncHash();
      if (next === 11) stopPlay();
    };
    if (state.m0 === state.m1 && state.m0 === 11) setRange(0, 0); else step();
    playing = setInterval(step, 1300);
  }

  // ---------- side panel ----------
  function swatchFor(c, dots) {
    const name = catName(c);
    if (dots) return DOT.includes(name) ? `<span class="dot" style="background: ${COLORS[name]}"></span>` : '<span class="sw ring"></span>';
    if (COLORS[name]) return `<span class="sw" style="background: ${COLORS[name]}"></span>`;
    return '<span class="sw hatch"></span>';
  }
  function barredItem(label, value, frac, color, data, pressed) {
    return `<li><button type="button" class="item barred" ${data} aria-pressed="${pressed}"><span>${esc(label)}</span><span class="n">${value}</span><span class="track"><span class="fill" style="display: block; width: ${Math.max(2, Math.round(frac * 100))}%; background: ${color}"></span></span></button></li>`;
  }
  function paintPanel(r) {
    const P = $('panel'), share = state.measure === 'share';
    let h = '';
    if (state.nb < 0 && state.cat < 0) {
      const tally = new Map();
      r.win.forEach((w) => { if (w >= 0) tally.set(w, (tally.get(w) || 0) + 1); });
      const rows = [...tally.entries()].sort((a, b) => b[1] - a[1]);
      h += `<p class="eyebrow">All 125 neighborhoods · ${esc(rangeText())}</p><h2>Top complaint in each neighborhood</h2>`;
      h += `<h3>Neighborhoods where it leads</h3><ul class="list">`;
      rows.forEach(([c, n]) => { h += `<li><button type="button" class="item" data-cat="${c}" aria-pressed="false">${swatchFor(c)}<span>${esc(catName(c))}</span><span class="n">${n}</span></button></li>`; });
      h += `</ul>`;
      const city = S.categories.map((_, c) => [r.cc.reduce((s, row) => s + row[c], 0), c]).sort((a, b) => b[0] - a[0]);
      const mx = city[0][0] || 1;
      h += `<h3>Most common requests citywide</h3><ul class="list">`;
      city.slice(0, 8).forEach(([v, c]) => { h += barredItem(catName(c), fmt(v), v / mx, colorOf(c) || rampOf(c)[2], `data-cat="${c}"`, false); });
      h += `</ul><p class="note">Pick a complaint to see where it’s reported most. Click any neighborhood to zoom in and see every request on the street map. “Other” isn’t ranked as a top complaint.</p>`;
    } else if (state.nb < 0) {
      const c = state.cat, total = r.cc.reduce((s, row) => s + row[c], 0), all = r.tot.reduce((a, b) => a + b, 0);
      h += `<p class="eyebrow">${esc(catName(c))} · ${esc(rangeText())}</p>`;
      h += `<p class="hero">${fmt(total)}</p><p class="hero-sub">reports citywide, ${pct(all ? total / all : 0)} of all requests</p>`;
      let idx = r.vals.map((v, i) => i).filter((i) => !share || r.tot[i] >= SHARE_MIN);
      idx.sort((a, b) => r.vals[b] - r.vals[a]); idx = idx.slice(0, 10);
      const mx = r.vals[idx[0]] || 1, ramp = rampOf(c);
      h += `<h3>${share ? 'Biggest share of a neighborhood’s requests' : 'Most reports'}</h3><ul class="list">`;
      idx.forEach((i) => { h += barredItem(S.neighborhoods[i].name, share ? pct(r.vals[i]) : fmt(r.vals[i]), r.vals[i] / mx, colorOf(c) || ramp[2], `data-nb="${i}"`, false); });
      h += `</ul>`;
      const labels = classLabels(r.breaks, share), n = r.breaks.length + 1;
      h += `<h3>Map shading: ${share ? 'share of each neighborhood’s requests' : 'reports per neighborhood'}</h3><div class="keyrow">`;
      h += `<div><div class="swatch" style="background: ${NONE}; box-shadow: inset 0 0 0 1px #C7D4DA"></div><span>None</span></div>`;
      labels.forEach((l, j) => { h += `<div><div class="swatch" style="background: ${classColor(j, n, ramp)}"></div><span>${esc(l)}</span></div>`; });
      h += `</div>`;
      if (share) h += `<p class="note">Share means this complaint’s portion of all requests in a neighborhood. Neighborhoods with fewer than ${SHARE_MIN} requests in this period are left out of the ranking.</p>`;
    } else {
      const i = state.nb, nm = S.neighborhoods[i].name;
      h += `<p class="eyebrow">Neighborhood · ${esc(rangeText())}</p><h2>${esc(nm)}</h2>`;
      h += `<p class="hero">${fmt(r.tot[i])}</p><p class="hero-sub">requests`;
      if (state.cat >= 0) {
        const v = r.cc[i][state.cat];
        h += `, including ${fmt(v)} for ${esc(catName(state.cat).toLowerCase())} (${pct(r.tot[i] ? v / r.tot[i] : 0)}, #${rankOf(i, r.vals)} of 125)`;
      }
      h += `</p>`;
      const rows = r.cc[i].map((v, c) => [v, c]).filter(([v]) => v > 0).sort((a, b) => b[0] - a[0]);
      const shown = showAllCats ? rows : rows.slice(0, 10);
      h += `<h3>What people report here${state.cat >= 0 ? '' : ' · click one to show only it'}</h3>`;
      if (state.cat >= 0) h += `<button type="button" class="more" data-cat="-1" style="margin: -4px 0 6px">← Show all requests</button>`;
      h += `<ul class="list">`;
      shown.forEach(([v, c]) => { h += `<li><button type="button" class="item" data-cat="${c}" aria-pressed="${c === state.cat}">${swatchFor(c, true)}<span>${esc(catName(c))}</span><span class="n">${fmt(v)}</span></button></li>`; });
      h += `</ul>`;
      if (rows.length > 10) h += `<button type="button" class="more" id="toggle-cats">${showAllCats ? 'Show fewer' : `Show all ${rows.length}`}</button>`;
      h += `<p class="note">Each dot on the map is one request. Colored dots are the six most common complaints citywide; rings are everything else. Requests at the same spot overlap, so click a dot for details.</p>`;
    }
    P.innerHTML = h;
    const key = `${state.nb}|${state.cat}`; // a new view starts at the top; timeline changes keep the scroll
    if (key !== panelKey) { P.scrollTop = 0; panelKey = key; }
    updateFade();
  }
  // fade the panel's bottom edge only while more content sits below
  function updateFade() { const P = $('panel'); $('panel-wrap').classList.toggle('more-below', P.scrollHeight - P.scrollTop - P.clientHeight > 6); }

  // ---------- controls ----------
  function paintControls() {
    $('cat').value = String(state.cat);
    const top = state.cat < 0;
    [...$('measure').children].forEach((b) => { b.disabled = top; b.setAttribute('aria-pressed', !top && b.dataset.v === state.measure); });
    $('dek').textContent = `${fmt(S.mapped)} requests filed with the City’s Get It Done app from Jan 1 to Dec ${lastDay()}, 2026, mapped to 125 neighborhoods.`;
  }
  function render() {
    closePopup(); // a popup could list requests the new filters hide
    const r = calc();
    paintControls(); paintTimeline(); paintPanel(r); paintMap(r);
  }
  function wireControls() {
    const sel = $('cat');
    const order = S.categories.map((_, c) => c);
    sel.innerHTML = `<option value="-1">Top complaint in each neighborhood</option>` + order.map((c) => `<option value="${c}">${esc(catName(c) === 'Other' ? 'Other requests' : catName(c))}</option>`).join('');
    sel.addEventListener('change', () => { state.cat = +sel.value; render(); syncHash(); });
    $('measure').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b || b.disabled) return; state.measure = b.dataset.v; render(); syncHash(); });
    $('nb-list').innerHTML = S.neighborhoods.map((n) => `<option value="${esc(n.name)}"></option>`).join('');
    $('search').addEventListener('change', (e) => {
      const q = e.target.value.trim().toLowerCase();
      const i = S.neighborhoods.findIndex((n) => n.name.toLowerCase() === q) >= 0 ? S.neighborhoods.findIndex((n) => n.name.toLowerCase() === q) : S.neighborhoods.findIndex((n) => n.name.toLowerCase().startsWith(q));
      if (q && i >= 0) { selectNb(i); syncHash(); e.target.value = ''; e.target.blur(); }
    });
    $('play').addEventListener('click', togglePlay);
    $('all-year').addEventListener('click', () => { stopPlay(); setRange(0, 11); syncHash(); });
    $('back').addEventListener('click', () => { selectNb(-1); syncHash(); });
    $('panel').addEventListener('click', (e) => {
      if (e.target.id === 'toggle-cats') { showAllCats = !showAllCats; paintPanel(lastCalc); return; }
      const b = e.target.closest('[data-cat],[data-nb]'); if (!b) return;
      if (b.dataset.nb !== undefined) { selectNb(+b.dataset.nb); syncHash(); return; }
      const c = +b.dataset.cat;
      state.cat = state.nb >= 0 && c === state.cat ? -1 : c;
      render(); syncHash();
    });
    $('csv').addEventListener('click', downloadCsv);
    $('panel').addEventListener('scroll', updateFade, { passive: true });
    window.addEventListener('resize', updateFade);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closePopup(); hideTip(); } });
  }
  function downloadCsv() {
    const r = lastCalc, q = (s) => `"${String(s).replace(/"/g, '""')}"`;
    const lines = [];
    if (state.cat < 0) {
      lines.push(['neighborhood', 'all_requests', 'top_complaint', 'top_complaint_requests'].join(','));
      S.neighborhoods.forEach((n, i) => lines.push([q(n.name), r.tot[i], q(r.win[i] >= 0 ? catName(r.win[i]) : ''), r.win[i] >= 0 ? r.cc[i][r.win[i]] : 0].join(',')));
    } else {
      lines.push(['neighborhood', 'all_requests', `${slugify(catName(state.cat))}_requests`, 'share_of_requests'].join(','));
      S.neighborhoods.forEach((n, i) => lines.push([q(n.name), r.tot[i], r.cc[i][state.cat], (r.tot[i] ? r.cc[i][state.cat] / r.tot[i] : 0).toFixed(4)].join(',')));
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
    a.download = `san-diego-get-it-done-${state.cat < 0 ? 'top-complaint' : slugify(catName(state.cat))}-${MONTHS[state.m0].toLowerCase()}-${MONTHS[state.m1].toLowerCase()}-2026.csv`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- shareable links ----------
  function syncHash() {
    const p = new URLSearchParams();
    if (state.cat >= 0) p.set('c', slugify(catName(state.cat)));
    if (state.measure === 'share' && state.cat >= 0) p.set('v', 'share');
    if (!(state.m0 === 0 && state.m1 === 11)) p.set('m', `${state.m0 + 1}-${state.m1 + 1}`);
    if (state.nb >= 0) p.set('n', S.neighborhoods[state.nb].slug);
    const h = p.toString();
    history.replaceState(null, '', h ? `#${h}` : location.pathname + location.search);
  }
  function readHash() {
    const p = new URLSearchParams(location.hash.slice(1));
    const c = S.categories.findIndex((name) => slugify(name) === p.get('c'));
    state.cat = c;
    state.m0 = 0; state.m1 = 11;
    state.measure = p.get('v') === 'share' ? 'share' : 'count';
    const m = (p.get('m') || '').split('-').map(Number);
    if (m.length === 2 && m[0] >= 1 && m[1] <= 12 && m[0] <= m[1]) { state.m0 = m[0] - 1; state.m1 = m[1] - 1; }
    return S.neighborhoods.findIndex((n) => n.slug === p.get('n'));
  }

  // ---------- start ----------
  async function init() {
    const [s, geo, labels, style] = await Promise.all([
      fetch('data/summary.json', { cache: 'no-cache' }).then((r) => r.json()), fetch('data/neighborhoods.geojson').then((r) => r.json()),
      fetch('data/labels.geojson').then((r) => r.json()), loadStyle(),
    ]);
    S = s; GEO = geo; LABELS = labels;
    OTHER = S.categories.indexOf('Other');
    CITYM = S.categories.map((_, c) => MONTHS.map((__, m) => S.counts.reduce((sum, row) => sum + row[c][m], 0)));
    GEO.features.forEach((f) => {
      let a = 180, b = 90, c = -180, d = -90;
      const walk = (x) => { if (typeof x[0] === 'number') { a = Math.min(a, x[0]); b = Math.min(b, x[1]); c = Math.max(c, x[0]); d = Math.max(d, x[1]); } else x.forEach(walk); };
      walk(f.geometry.coordinates);
      BBOX[f.properties.i] = [[a, b], [c, d]];
    });
    $('through').textContent = `Dec ${lastDay()}`;
    buildMonths(); wireControls();
    const startNb = readHash();
    state.nb = startNb; $('back').hidden = startNb < 0; // the panel shows a linked neighborhood before the map is ready
    map = new maplibregl.Map({
      container: 'map', style, bounds: startNb >= 0 ? BBOX[startNb] : CITY, fitBoundsOptions: { padding: startNb >= 0 ? 48 : 24, maxZoom: 15.5 },
      attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, minZoom: 9, maxZoom: 18,
      cooperativeGestures: true, // page scroll stays page scroll; Ctrl/⌘ + scroll or two fingers zooms the map
    });
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    render(); // panel and timeline can draw before the map is ready
    map.on('load', () => {
      restyle(style); addLayers(style); wireMap();
      // start the credits collapsed (the ⓘ button opens them) so they don't cover the map on phones
      document.querySelectorAll('.maplibregl-ctrl-attrib.maplibregl-compact-show').forEach((el) => el.classList.remove('maplibregl-compact-show'));
      if (startNb >= 0) selectNb(startNb, false); else paintMap(lastCalc);
      // a pasted or edited link (replaceState never fires this)
      window.addEventListener('hashchange', () => {
        stopPlay();
        const n = readHash();
        if (n !== state.nb) selectNb(n); else render();
      });
    });
    window.__app = { state, map, render, selectNb, setRange }; // handy for debugging in the console
  }
  init().catch((e) => {
    $('panel').innerHTML = `<p class="note">The data didn’t load (${esc(e.message)}). If you opened this file directly, serve the folder with a local web server instead.</p>`;
    console.error(e);
  });
})();
