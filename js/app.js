const DATA_URL = 'data/TestMap.csv';
const DAYS_PER_MONTH = 30;
const TOP_COUNT = 8;
const INPUTS = ['traffic', 'avgTicket', 'expenses', 'satisfaction'];
const TYPE_ORDER = ['Cafe', 'Quick service', 'Food court', 'Dining hall', 'Market', 'Beverage/snack'];
// Light to dark, one hue: darker always means a higher value.
const RAMP = ['#fbd0c9', '#f29a8e', '#e0574d', '#be0000', '#6b0000'];
const METRICS = {
  traffic: { label: 'Daily traffic', kind: 'count' },
  monthlyRevenue: { label: 'Monthly revenue', kind: 'money' },
  monthlyProfit: { label: 'Monthly profit', kind: 'money' },
  profitMargin: { label: 'Profit margin', kind: 'percent' },
  satisfaction: { label: 'Satisfaction', kind: 'score' }
};
const COLUMNS = [
  { key: 'name', label: 'Location', text: true },
  { key: 'building', label: 'Building', text: true },
  { key: 'type', label: 'Type', text: true },
  { key: 'traffic', label: 'Daily traffic', kind: 'count' },
  { key: 'avgTicket', label: 'Avg ticket', kind: 'ticket' },
  { key: 'monthlyRevenue', label: 'Monthly revenue', kind: 'money' },
  { key: 'expenses', label: 'Monthly expenses', kind: 'money' },
  { key: 'monthlyProfit', label: 'Monthly profit', kind: 'money' },
  { key: 'profitMargin', label: 'Margin', kind: 'percent' },
  { key: 'satisfaction', label: 'Satisfaction', kind: 'score' }
];
const DEFAULTS = { metric: 'traffic', group: 'building', display: 'color', type: 'all', q: '', sel: '' };

const $ = id => document.getElementById(id);
const state = { ...DEFAULTS, sort: 'monthlyRevenue', desc: true };
let locations = [];
let imported = false;

/* ---------- Data ---------- */

// Blank or unreadable cells become NaN so they show as "–" instead of a false zero.
function toNumber(v) {
  const s = String(v ?? '').replace(/[,$%\s]/g, '');
  return s === '' ? NaN : Number(s);
}
function canonicalType(raw) {
  const t = String(raw || '').trim();
  const known = TYPE_ORDER.find(x => x.toLowerCase() === t.toLowerCase().replace('-', ' '));
  return known || t || 'Other';
}
function recalc(d) {
  d.monthlyRevenue = d.traffic * d.avgTicket * DAYS_PER_MONTH;
  d.monthlyProfit = d.monthlyRevenue - d.expenses;
  d.profitMargin = d.monthlyRevenue ? d.monthlyProfit / d.monthlyRevenue : NaN;
  return d;
}
function buildLocations(rows) {
  const used = {};
  return rows.filter(r => r.name).map(r => {
    let id = `${r.name} | ${r.building || ''}`;
    used[id] = (used[id] || 0) + 1;
    if (used[id] > 1) id += ` | ${used[id]}`;
    const d = { id, name: r.name, building: r.building || 'No building listed', type: canonicalType(r.type), lat: toNumber(r.lat), lng: toNumber(r.lng) };
    INPUTS.forEach(k => d[k] = toNumber(r[k]));
    d.original = Object.fromEntries(INPUTS.map(k => [k, d[k]]));
    return recalc(d);
  });
}
function parseCSV(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  row.push(cell); rows.push(row);
  const head = rows.shift().map(h => h.trim());
  const missing = ['name', 'building', 'type', 'lat', 'lng', ...INPUTS].filter(h => !head.includes(h));
  if (missing.length) throw new Error(`Missing columns: ${missing.join(', ')}.`);
  return rows.filter(r => r.some(x => x.trim())).map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] || '').trim()])));
}
const isEdited = d => INPUTS.some(k => !Object.is(d[k], d.original[k]));
const hasCoords = d => Number.isFinite(d.lat) && Number.isFinite(d.lng);

/* ---------- Totals and formatting ---------- */

const sum = (rows, key) => {
  const v = rows.map(d => d[key]).filter(Number.isFinite);
  return v.length ? v.reduce((a, b) => a + b, 0) : NaN;
};
function totals(rows) {
  const scored = rows.filter(d => Number.isFinite(d.satisfaction));
  // Rates only use locations that have every figure, so a gap in the data can't skew them.
  const priced = rows.filter(d => Number.isFinite(d.monthlyRevenue));
  const complete = rows.filter(d => Number.isFinite(d.monthlyProfit));
  const base = sum(complete, 'monthlyRevenue');
  const visits = sum(priced, 'traffic');
  return {
    traffic: sum(rows, 'traffic'),
    monthlyRevenue: sum(rows, 'monthlyRevenue'),
    expenses: sum(rows, 'expenses'),
    monthlyProfit: sum(rows, 'monthlyProfit'),
    profitMargin: base ? sum(complete, 'monthlyProfit') / base : NaN,
    avgTicket: visits ? sum(priced, 'monthlyRevenue') / (visits * DAYS_PER_MONTH) : NaN,
    satisfaction: scored.length ? sum(scored, 'satisfaction') / scored.length : NaN
  };
}
function format(v, kind) {
  if (!Number.isFinite(v)) return '–';
  const sign = v < 0 ? '−' : '', a = Math.abs(v);
  if (kind === 'money') return `${sign}$${Math.round(a).toLocaleString()}`;
  if (kind === 'ticket') return `${sign}$${a.toFixed(2)}`;
  if (kind === 'percent') return `${sign}${(a * 100).toFixed(1)}%`;
  if (kind === 'score') return `${v.toFixed(1)} / 5`;
  return Math.round(v).toLocaleString();
}
const metricText = (v, metric = state.metric) => format(v, METRICS[metric].kind);
const esc = s => String(s).replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const fold = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const byValue = (key, desc = true) => (a, b) => {
  const x = a[key], y = b[key];
  if (typeof x === 'string') return (desc ? -1 : 1) * x.localeCompare(y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return Number.isFinite(y) - Number.isFinite(x);
  return desc ? y - x : x - y;
};

/* ---------- Filtering and grouping ---------- */

function visibleLocations() {
  const q = fold(state.q.trim());
  return locations.filter(d =>
    (state.type === 'all' || d.type === state.type) &&
    (!q || fold(`${d.name} ${d.building} ${d.type}`).includes(q)));
}
function buildingsOf(rows) {
  const groups = new Map();
  rows.forEach(d => groups.has(d.building) ? groups.get(d.building).push(d) : groups.set(d.building, [d]));
  return [...groups].map(([name, members]) => {
    const placed = members.filter(hasCoords);
    return {
      id: `building:${name}`, name, members, ...totals(members),
      lat: placed.length ? sum(placed, 'lat') / placed.length : NaN,
      lng: placed.length ? sum(placed, 'lng') / placed.length : NaN
    };
  });
}

/* ---------- Map ---------- */

const map = L.map('map').setView([40.7648, -111.8427], 16);
map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
let tileLoaded = false;
L.tileLayer('https://fmagsdr.fm.utah.edu/arcgis/rest/services/mapservices/public_basemap_2014/MapServer/tile/{z}/{y}/{x}', {
  maxZoom: 20,
  attribution: 'Map tiles: University of Utah Facilities GIS'
}).on('tileload', () => { tileLoaded = true; $('tileNotice').hidden = true; })
  .on('tileerror', () => { if (!tileLoaded) $('tileNotice').hidden = false; })
  .addTo(map);
const markerLayer = L.layerGroup().addTo(map);

function fitCampus() {
  const placed = locations.filter(hasCoords);
  if (placed.length) map.fitBounds(L.latLngBounds(placed.map(d => [d.lat, d.lng])), { padding: [36, 36], maxZoom: 18 });
}
// Splits the markers into five groups of roughly equal count; equal values always share a group.
function colorScale(items) {
  // Scores are grouped as displayed (one decimal), so legend ranges never appear to overlap.
  const shown = v => state.metric === 'satisfaction' ? Number(v.toFixed(1)) : v;
  const values = items.map(d => d[state.metric]).filter(Number.isFinite).map(shown).sort((a, b) => a - b);
  const classOf = v => !Number.isFinite(v) ? -1 : values.length < 2 ? 3 : Math.floor(values.indexOf(shown(v)) * RAMP.length / values.length);
  const ranges = RAMP.map(() => []);
  values.forEach(v => ranges[classOf(v)].push(v));
  return { classOf, ranges };
}
function sizeScale(items) {
  const max = Math.max(...items.map(d => d[state.metric]).filter(Number.isFinite), 0);
  return v => max > 0 && v > 0 ? Math.max(14, Math.sqrt(v / max) * 54) : 14;
}
function drawMarkers(rows) {
  const hadFocus = document.activeElement?.dataset?.marker;
  const items = (state.group === 'building' ? buildingsOf(rows) : rows).filter(hasCoords);
  const scale = colorScale(items), size = sizeScale(items);
  const selected = locations.find(d => d.id === state.sel);
  markerLayer.clearLayers();
  // Largest first, so small bubbles stay on top and clickable.
  [...items].sort(byValue(state.metric)).forEach((d, i) => {
    const v = d[state.metric], known = Number.isFinite(v);
    const count = d.members?.length > 1 ? d.members.length : '';
    const byColor = state.display === 'color';
    const px = byColor ? (count ? 30 : 22) : Math.round(size(v));
    const cls = scale.classOf(v);
    const fill = !known ? '#c9cdd3' : byColor ? RAMP[cls] : '#e0574d';
    const isSelected = d.id === state.sel || (d.members && selected && d.members.includes(selected));
    const marker = L.marker([d.lat, d.lng], {
      zIndexOffset: isSelected ? 10000 : state.display === 'color' && count ? 5000 : i * 10,
      riseOnHover: true,
      icon: L.divIcon({ className: `pin${isSelected ? ' selected' : ''}`, iconSize: [px, px], html: px >= 20 ? String(count) : '' })
    });
    const single = d.members?.length === 1 ? d.members[0] : d;
    const place = single.building && single.building !== single.name ? single.building : '';
    const sub = count ? plural(count, 'location') : place;
    marker.bindTooltip(`<b>${esc(single.name)}</b>${sub ? `<br>${esc(sub)}` : ''}<br>${METRICS[state.metric].label}: ${metricText(v)}`, { direction: 'top', offset: [0, -px / 2] });
    const open = () => select(count ? d.id : single.id, { fromMap: true });
    marker.on('click', open);
    markerLayer.addLayer(marker);
    const el = marker.getElement();
    el.style.background = fill;
    el.style.color = byColor && cls >= 3 && known ? '#fff' : '#1c1c1e';
    el.dataset.marker = d.id;
    el.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      open();
    });
    el.setAttribute('aria-label', [single.name, sub, `${METRICS[state.metric].label} ${metricText(v)}`].filter(Boolean).join(', '));
    if (hadFocus === d.id) el.focus({ preventScroll: true });
  });
  drawLegend(items, scale, size);
}
function drawLegend(items, scale, size) {
  const title = `<b>${METRICS[state.metric].label}</b> per ${state.group}`;
  const values = items.map(d => d[state.metric]).filter(Number.isFinite);
  let keys = '';
  if (!values.length) keys = '<li>No values to show</li>';
  else if (state.display === 'color') {
    keys = scale.ranges.map((r, i) => {
      if (!r.length) return '';
      const lo = metricText(r[0]), hi = metricText(r[r.length - 1]);
      return `<li><span class="swatch" style="background:${RAMP[i]}"></span>${lo === hi ? lo : `${lo} to ${hi}`}</li>`;
    }).reverse().join('');
  } else {
    keys = [...new Set([Math.max(...values), Math.min(...values)])].map(v =>
      `<li><span class="bubble"><i style="width:${size(v)}px;height:${size(v)}px"></i></span>${metricText(v)}</li>`).join('');
  }
  if (items.length > values.length) keys += '<li><span class="swatch" style="background:#c9cdd3"></span>No data</li>';
  const note = items.some(d => d.members?.length > 1) ? '<p class="muted">Numbers count the locations inside.</p>' : '';
  $('legend').innerHTML = `${title}<ul>${keys}</ul>${note}`;
}

/* ---------- Side panel ---------- */

function rankList(items, showWhere) {
  const max = Math.max(...items.map(d => d[state.metric]).filter(Number.isFinite), 0);
  return `<ol class="rank-list">${items.map(d => {
    const v = d[state.metric];
    const width = max > 0 && v > 0 ? v / max * 100 : 0;
    const where = d.members ? plural(d.members.length, 'location') : d.building;
    return `<li><button type="button" class="linkrow" data-select="${esc(d.members?.length === 1 ? d.members[0].id : d.id)}"><span class="line"><b>${esc(d.name)}</b><span>${metricText(v)}</span></span>${showWhere ? `<span class="where">${esc(where)}</span>` : ''}<span class="track"><span class="fill" style="width:${width}%"></span></span></button></li>`;
  }).join('')}</ol>`;
}
function insights(rows) {
  const out = [];
  const total = totals(rows);
  const add = (id, html) => out.push(`<li><button type="button" class="linkrow" data-select="${esc(id)}">${html}</button></li>`);
  const lead = buildingsOf(rows).filter(b => b.members.length > 1 && b.monthlyRevenue > 0).sort(byValue('monthlyRevenue'))[0];
  if (lead && lead.members.length < rows.length) {
    add(lead.id, `<strong>${esc(lead.name)}</strong> brings in ${Math.round(lead.monthlyRevenue / total.monthlyRevenue * 100)}% of monthly revenue from ${plural(lead.members.length, 'location')}.`);
  }
  // Among the busiest quarter of locations, the one with the lowest score.
  const busy = rows.filter(d => Number.isFinite(d.traffic) && Number.isFinite(d.satisfaction)).sort(byValue('traffic')).slice(0, Math.ceil(rows.length / 4));
  const strained = [...busy].sort(byValue('satisfaction', false))[0];
  if (strained && strained.satisfaction < total.satisfaction - 0.05) {
    add(strained.id, `<strong>${esc(strained.name)}</strong> is busy at ${metricText(strained.traffic, 'traffic')} visits a day but scores ${metricText(strained.satisfaction, 'satisfaction')}, below the ${metricText(total.satisfaction, 'satisfaction')} average.`);
  }
  const margins = rows.filter(d => Number.isFinite(d.profitMargin)).sort(byValue('profitMargin'));
  const best = margins[0], worst = margins[margins.length - 1];
  if (best && best.profitMargin > worst.profitMargin) {
    add(best.id, `<strong>${esc(best.name)}</strong> in ${esc(best.building)} has the highest margin at ${metricText(best.profitMargin, 'profitMargin')}.`);
    add(worst.id, `<strong>${esc(worst.name)}</strong> in ${esc(worst.building)} has the lowest margin at ${metricText(worst.profitMargin, 'profitMargin')}.`);
  }
  return out.join('');
}
function overviewPanel(rows) {
  if (!rows.length) return '<h2>No matching locations</h2><p class="muted">Try another name, building or location type, or reset the view.</p>';
  const label = METRICS[state.metric].label.toLowerCase();
  if (state.q.trim()) {
    return `<h2>${plural(rows.length, 'match').replace('matchs', 'matches')}</h2>${rankList([...rows].sort(byValue(state.metric)), true)}`;
  }
  const items = state.group === 'building' ? buildingsOf(rows) : rows;
  const points = rows.length > 2 ? insights(rows) : '';
  return `${points ? `<div class="panel-section"><h2>What stands out</h2><ul class="insights">${points}</ul></div>` : ''}
    <div class="panel-section"><h2>Top ${state.group}s by ${label}</h2>${rankList([...items].sort(byValue(state.metric)).slice(0, TOP_COUNT), true)}</div>`;
}
function statRows(d, peers, peerWord) {
  const row = (label, key, kind) => {
    const known = peers.map(p => p[key]).filter(Number.isFinite);
    const rank = METRICS[key] && Number.isFinite(d[key]) && known.length > 1 ? `#${known.filter(v => v > d[key]).length + 1} of ${known.length}` : '';
    return `<tr><th scope="row">${label}</th><td class="${d[key] < 0 ? 'negative' : ''}">${format(d[key], kind)}</td><td class="rank">${rank}</td></tr>`;
  };
  return `<table class="stats">${row('Daily traffic', 'traffic', 'count')}${row('Average ticket', 'avgTicket', 'ticket')}${row('Monthly revenue', 'monthlyRevenue', 'money')}${row('Monthly expenses', 'expenses', 'money')}${row('Monthly profit', 'monthlyProfit', 'money')}${row('Profit margin', 'profitMargin', 'percent')}${row('Satisfaction', 'satisfaction', 'score')}</table>
    <p class="muted">Ranked highest to lowest among the ${peerWord} shown.</p>`;
}
function buildingPanel(b, rows) {
  const all = locations.filter(d => d.building === b.name).length;
  const count = b.members.length < all ? `${b.members.length} of ${all} locations shown` : plural(all, 'location');
  return `<button type="button" class="back" data-select="">← Campus overview</button>
    <h2 class="panel-title">${esc(b.name)}</h2><p class="panel-meta">${count}</p>
    ${statRows(b, buildingsOf(rows), 'buildings')}
    <div class="panel-section"><h3>Locations by ${METRICS[state.metric].label.toLowerCase()}</h3>${rankList([...b.members].sort(byValue(state.metric)), false)}</div>`;
}
function locationPanel(d, rows) {
  const siblings = rows.filter(x => x.building === d.building).length;
  const back = siblings > 1 ? [`building:${d.building}`, d.building] : ['', 'Campus overview'];
  const field = (key, label) => `<label>${label}<input name="${key}" inputmode="decimal" value="${Number.isFinite(d[key]) ? d[key] : ''}" /></label>`;
  return `<button type="button" class="back" data-select="${esc(back[0])}">← ${esc(back[1])}</button>
    <h2 class="panel-title">${esc(d.name)}</h2><p class="panel-meta">${esc(d.building)} · ${esc(d.type)}${hasCoords(d) ? '' : ' · Not on the map (no coordinates)'}</p>
    ${statRows(d, rows, 'locations')}
    <details${isEdited(d) ? ' open' : ''}><summary>Try different figures</summary>
      <form id="editForm" data-id="${esc(d.id)}">
        <div class="edit-grid">${field('traffic', 'Daily traffic')}${field('avgTicket', 'Average ticket ($)')}${field('expenses', 'Monthly expenses ($)')}${field('satisfaction', 'Satisfaction (0 to 5)')}</div>
        <button class="btn primary" type="submit">Apply</button>
        <p id="editError" class="error" role="alert"></p>
        <p class="muted">Changes stay in this browser tab. Export a CSV to keep them.</p>
      </form>
    </details>`;
}
function drawPanel(rows) {
  const d = rows.find(x => x.id === state.sel);
  const b = !d && buildingsOf(rows).find(x => x.id === state.sel);
  $('panel').innerHTML = d ? locationPanel(d, rows) : b ? buildingPanel(b, rows) : overviewPanel(rows);
}

/* ---------- Totals, table, controls ---------- */

function drawTotals(rows) {
  const t = totals(rows);
  $('kpiLocations').textContent = rows.length === locations.length ? rows.length : `${rows.length} of ${locations.length}`;
  $('kpiTraffic').textContent = metricText(t.traffic, 'traffic');
  $('kpiRevenue').textContent = metricText(t.monthlyRevenue, 'monthlyRevenue');
  $('kpiProfit').textContent = metricText(t.monthlyProfit, 'monthlyProfit');
  $('kpiMargin').textContent = metricText(t.profitMargin, 'profitMargin');
  $('kpiSatisfaction').textContent = metricText(t.satisfaction, 'satisfaction');
}
function drawTable(rows) {
  const t = totals(rows);
  const head = COLUMNS.map(c => {
    const on = state.sort === c.key;
    return `<th scope="col" class="${c.text ? 'text' : ''}"${on ? ` aria-sort="${state.desc ? 'descending' : 'ascending'}"` : ''}><button type="button" data-sort="${c.key}">${c.label}${on ? (state.desc ? ' ↓' : ' ↑') : ''}</button></th>`;
  }).join('');
  const body = [...rows].sort(byValue(state.sort, state.desc)).map(d =>
    `<tr class="${d.id === state.sel ? 'selected' : ''}">${COLUMNS.map(c =>
      c.key === 'name' ? `<th scope="row" class="text"><button type="button" data-select="${esc(d.id)}">${esc(d.name)}</button></th>`
        : `<td class="${c.text ? 'text' : d[c.key] < 0 ? 'negative' : ''}">${c.text ? esc(d[c.key]) : format(d[c.key], c.kind)}</td>`).join('')}</tr>`).join('');
  const foot = COLUMNS.map((c, i) => i === 0 ? '<th scope="row" class="text">Total or average</th>' : `<td>${c.text ? '' : format(t[c.key], c.kind)}</td>`).join('');
  const box = $('locationTable'), focusKey = box.contains(document.activeElement) ? document.activeElement.dataset.sort : null;
  box.innerHTML = `<table class="locations"><thead><tr>${head}</tr></thead><tbody>${body}</tbody><tfoot><tr>${foot}</tr></tfoot></table>`;
  if (focusKey) box.querySelector(`[data-sort="${focusKey}"]`).focus({ preventScroll: true });
}
function drawControls() {
  const counts = {};
  locations.forEach(d => counts[d.type] = (counts[d.type] || 0) + 1);
  const types = Object.keys(counts).sort((a, b) => (TYPE_ORDER.indexOf(a) + 1 || 99) - (TYPE_ORDER.indexOf(b) + 1 || 99) || a.localeCompare(b));
  const wrap = $('typeButtons'), hadFocus = wrap.contains(document.activeElement);
  wrap.innerHTML = ['all', ...types].map(t =>
    `<button type="button" class="type-chip" data-type="${esc(t)}" aria-pressed="${state.type === t}">${t === 'all' ? 'All' : esc(t)}<span>${t === 'all' ? locations.length : counts[t]}</span></button>`).join('');
  if (hadFocus) wrap.querySelector('[aria-pressed=true]')?.focus();
  $('metricSelect').value = state.metric;
  if ($('searchBox').value !== state.q) $('searchBox').value = state.q;
  [['groupToggle', 'group'], ['displayToggle', 'display']].forEach(([id, key]) =>
    $(id).querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.value === state[key])));
}
function drawNotice() {
  const edited = locations.filter(isEdited).length;
  const unplaced = locations.filter(d => !hasCoords(d)).length;
  const parts = [];
  if (imported) parts.push('<span>Showing your imported CSV, in this browser tab only.</span>');
  if (unplaced) parts.push(`<span>${plural(unplaced, 'location')} without coordinates ${unplaced === 1 ? 'is' : 'are'} in the table but not on the map.</span>`);
  if (edited) parts.push(`<span>Totals include your changed figures for ${plural(edited, 'location')}.</span><button type="button" class="btn" id="undoEdits">Undo changes</button>`);
  $('notice').innerHTML = parts.join('');
  $('notice').hidden = !parts.length;
}
function draw() {
  let rows = visibleLocations();
  if (state.sel && !rows.some(d => d.id === state.sel || `building:${d.building}` === state.sel)) state.sel = '';
  drawControls(); drawNotice(); drawTotals(rows); drawMarkers(rows); drawPanel(rows); drawTable(rows);
  saveToUrl();
}
function select(id, { fromMap = false } = {}) {
  state.sel = id;
  draw();
  $('panel').scrollTop = 0;
  const narrow = matchMedia('(max-width:800px)').matches;
  if (!id) { fitCampus(); return; }
  const placed = locations.filter(d => (d.id === id || `building:${d.building}` === id) && hasCoords(d));
  if (!fromMap && placed.length) {
    const target = [sum(placed, 'lat') / placed.length, sum(placed, 'lng') / placed.length];
    map.setView(target, Math.max(map.getZoom(), 17));
    const box = $('workspace').getBoundingClientRect();
    if (box.top < 0 || box.top > innerHeight / 2) $('workspace').scrollIntoView({ block: 'start' });
  } else if (narrow) $('panel').scrollIntoView({ block: 'start' });
}

/* ---------- Shareable link ---------- */

function saveToUrl() {
  const p = new URLSearchParams();
  Object.keys(DEFAULTS).forEach(k => { if (state[k] !== DEFAULTS[k]) p.set(k, state[k]); });
  const hash = p.toString();
  history.replaceState(null, '', hash ? `#${hash}` : location.pathname + location.search);
}
function readFromUrl() {
  const p = new URLSearchParams(location.hash.slice(1));
  Object.keys(DEFAULTS).forEach(k => state[k] = p.get(k) ?? DEFAULTS[k]);
  if (!Object.hasOwn(METRICS, state.metric)) state.metric = DEFAULTS.metric;
  if (!['building', 'location'].includes(state.group)) state.group = DEFAULTS.group;
  if (!['color', 'size'].includes(state.display)) state.display = DEFAULTS.display;
  if (state.type !== 'all' && !locations.some(d => d.type === state.type)) state.type = 'all';
}

/* ---------- Events ---------- */

$('metricSelect').innerHTML = Object.entries(METRICS).map(([k, m]) => `<option value="${k}">${m.label}</option>`).join('');
$('metricSelect').addEventListener('change', e => { state.metric = e.target.value; draw(); });
$('searchBox').addEventListener('input', e => { state.q = e.target.value; state.sel = ''; draw(); });
$('searchBox').addEventListener('keydown', e => {
  if (e.key !== 'Enter' || !state.q.trim()) return;
  const first = visibleLocations().sort(byValue(state.metric))[0];
  if (first) select(first.id);
});
$('groupToggle').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { state.group = b.dataset.value; draw(); } });
$('displayToggle').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { state.display = b.dataset.value; draw(); } });
$('typeButtons').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { state.type = b.dataset.type; draw(); } });
$('resetBtn').addEventListener('click', () => { Object.assign(state, DEFAULTS); draw(); fitCampus(); });
$('notice').addEventListener('click', e => {
  if (e.target.id !== 'undoEdits') return;
  locations.forEach(d => recalc(Object.assign(d, d.original)));
  draw();
});
$('panel').addEventListener('click', e => {
  const b = e.target.closest('[data-select]');
  if (!b) return;
  select(b.dataset.select);
  $('panel').querySelector('.back, .linkrow')?.focus({ preventScroll: true });
});
$('panel').addEventListener('submit', e => {
  e.preventDefault();
  const d = locations.find(x => x.id === e.target.dataset.id);
  const next = Object.fromEntries(INPUTS.map(k => [k, toNumber(e.target.elements[k].value)]));
  // A figure that was already blank may stay blank; anything typed must be a valid number.
  const bad = INPUTS.some(k => Number.isFinite(next[k]) ? next[k] < 0 : e.target.elements[k].value.trim() || Number.isFinite(d.original[k]));
  if (bad || next.satisfaction > 5) {
    $('editError').textContent = 'Enter numbers of zero or more, with satisfaction no higher than 5.';
    return;
  }
  recalc(Object.assign(d, next));
  draw();
});
$('locationTable').addEventListener('click', e => {
  const sort = e.target.closest('[data-sort]'), row = e.target.closest('[data-select]');
  if (sort) {
    const key = sort.dataset.sort;
    state.desc = state.sort === key ? !state.desc : !COLUMNS.find(c => c.key === key).text;
    state.sort = key;
    drawTable(visibleLocations());
  } else if (row) {
    select(row.dataset.select);
    $('panel').querySelector('.back')?.focus({ preventScroll: true });
  }
});
$('linkBtn').addEventListener('click', async () => {
  let text = 'Link copied';
  try { await navigator.clipboard.writeText(location.href); } catch { text = 'Copy the address bar instead'; }
  $('linkBtn').textContent = text;
  setTimeout(() => $('linkBtn').textContent = 'Copy link to this view', 2500);
});
$('exportBtn').addEventListener('click', () => {
  const headers = ['name', 'building', 'type', 'lat', 'lng', ...INPUTS, 'monthlyRevenue', 'monthlyProfit', 'profitMargin'];
  const cell = v => { const s = typeof v === 'number' && !Number.isFinite(v) ? '' : String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = '\uFEFF' + [headers.join(','), ...locations.map(d => headers.map(h => cell(d[h])).join(','))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = 'dining_data.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('csvInput').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const next = buildLocations(parseCSV(await file.text()));
    if (!next.length) throw new Error('No locations found in the file.');
    locations = next; imported = true;
    Object.assign(state, { type: 'all', q: '', sel: '' });
    draw(); fitCampus();
  } catch (err) {
    $('notice').textContent = `That CSV could not be imported. ${err.message}`;
    $('notice').hidden = false;
  }
});
addEventListener('hashchange', () => { readFromUrl(); draw(); });

async function loadData() {
  try {
    const response = await fetch(DATA_URL, { cache: 'no-store' });
    if (!response.ok) throw new Error(`Could not load ${DATA_URL}`);
    locations = buildLocations(parseCSV(await response.text()));
    readFromUrl();
    fitCampus();
    draw();
  } catch (err) {
    console.error(err);
    $('panel').innerHTML = `<h2>Data could not load</h2><p class="muted">Check that ${DATA_URL} is in the repository and that the page is opened through GitHub Pages.</p>`;
  }
}
loadData();
