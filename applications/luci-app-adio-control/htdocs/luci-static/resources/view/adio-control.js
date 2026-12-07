'use strict';
'require view';
'require ui';
'require poll';
'require request';

/* ============================================================================
   ADIO Control — приборная консоль для LuCI
   Тема (светлая/тёмная) берётся от активной темы OpenWrt автоматически.
   Карточки в ряду выравниваются по высоте самой высокой; содержимое прижато
   к верху, свободное место остаётся внизу над подвалом карточки.
   ========================================================================== */

var POLL_INTERVAL  = 2;      // сек
var API_BASE       = 'admin/services/adio/api/adio/';
var CURRENT_FACTOR = 1000;   // scale.max для current_4_20 задан в А -> показываем мА
var HIST_MAX       = 150;
var JOURNAL_MAX    = 60;
var PREF_KEY       = 'luci-adio-ui';
var GAP            = 16;
var COL_MIN        = 360;
var JOURNAL_H      = 236;    // высота ленты событий (собственный скролл)

var API_KEY  = { power_supply: 'pwr', relay: 'relay', dio: 'dio', dac: 'dac', adc: 'adc' };
var SECTIONS = ['power_supply', 'relay', 'dio', 'dac', 'adc'];
var svgSeq   = 0;

/* ------------------------------- утилиты ---------------------------------- */
function num(v, d)        { var n = Number(v); return isFinite(n) ? n : (d === undefined ? 0 : d); }
function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
function fmt(v, digits)   { var n = Number(v); return isFinite(n) ? n.toFixed(digits) : '—'; }
function pad2(n)          { return (n < 10 ? '0' : '') + n; }

function timeStr(d) {
	d = d || new Date();
	return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
}

function apiUrl(action) { return L.url(API_BASE + action); }

function checkResponse(res) {
	if (res.status !== 200)
		throw new Error(_('Backend request failed') + ' (HTTP ' + res.status + ')');
	return res;
}

function apiGet(action) {
	return request.get(apiUrl(action), {}).then(checkResponse).then(function(res) { return res.json(); });
}

function apiPost(action, payload) {
	// Если бэкенд ожидает JSON — добавьте третий аргумент:
	// { headers: { 'Content-Type': 'application/json' } }
	return request.post(apiUrl(action), payload).then(checkResponse);
}

function setValue(peripheral, id, value) {
	var d = {}; d[peripheral] = {}; d[peripheral][id] = { value: value };
	return apiPost('set', d);
}

function setCfg(peripheral, id, patch) {
	var d = {}; d[peripheral] = {}; d[peripheral][id] = patch;
	return apiPost('configuration', d);
}

function displayName(name) {
	switch (name) {
	case 'AUX Power':    return _('AUX Power');
	case 'System Power': return _('System Power');
	default:             return name;
	}
}

function scaleLabel(s) {
	var t = s.type || 'voltage';
	if (t === 'current_4_20')
		return fmt(num(s.min) * CURRENT_FACTOR, 0) + ' — ' + fmt(num(s.max) * CURRENT_FACTOR, 0) + ' ' + _('mA');
	if (t === 'temperature')
		return _('Thermistor');
	return fmt(num(s.min), 0) + ' — ' + fmt(num(s.max), 0) + ' ' + _('V');
}

function loadPrefs() {
	try {
		var p = JSON.parse(window.localStorage.getItem(PREF_KEY) || '{}');
		return { chart: p.chart || '' };
	} catch (e) {
		return { chart: '' };
	}
}

function savePrefs(p) {
	try { window.localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch (e) {}
}

/* ---------------------------- DOM-конструкторы ---------------------------- */
function valueNode(size) {
	var v = E('span', { 'class': 'adio-num' }, '—');
	var u = E('span', { 'class': 'adio-unit' }, '');
	return { node: E('span', { 'class': 'adio-val ' + (size || 'md') }, [v, u]), val: v, unit: u };
}

function setVal(vn, text, unit) {
	if (vn.val.textContent !== text) {
		vn.val.textContent = text;
		vn.node.classList.remove('tick');
		void vn.node.offsetWidth;
		vn.node.classList.add('tick');
	}
	vn.unit.textContent = unit ? ' ' + unit : '';
}

function gaugeNode() {
	var bar = E('i');
	return { node: E('div', { 'class': 'adio-gauge' }, [bar]), bar: bar };
}

function setGauge(g, frac) {
	g.bar.style.width = (clamp(isFinite(frac) ? frac : 0, 0, 1) * 100).toFixed(1) + '%';
}

function setBadge(el, on, onTxt, offTxt) {
	var s = on ? '1' : '0';
	if (el.getAttribute('data-on') !== s) {
		el.setAttribute('data-on', s);
		el.classList.remove('pulse');
		void el.offsetWidth;
		el.classList.add('pulse');
	}
	el.textContent = on ? onTxt : offTxt;
}

function switchNode(onChange, label) {
	var input = E('input', { 'type': 'checkbox', 'aria-label': label || '' });
	input.addEventListener('change', onChange);
	return {
		input: input,
		node: E('label', { 'class': 'adio-sw', 'title': label || '' }, [
			input,
			E('span', { 'class': 'adio-sw-track' }, [E('span', { 'class': 'adio-sw-knob' })])
		])
	};
}

function miniBtn(text, title, onClick) {
	var b = E('button', {
		'class': 'adio-mini', 'type': 'button',
		'title': title || '', 'aria-label': title || text
	}, text);
	b.addEventListener('click', function(ev) { ev.preventDefault(); onClick(ev); });
	return b;
}

function sparkline(w, h, extraClass) {
	var gid  = 'adio-grad-' + (++svgSeq);
	var host = E('div', { 'class': 'adio-spark ' + (extraClass || '') });
	host.innerHTML =
		'<svg viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none" aria-hidden="true">' +
			'<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1">' +
				'<stop offset="0" stop-color="currentColor" stop-opacity=".42"/>' +
				'<stop offset="1" stop-color="currentColor" stop-opacity="0"/>' +
			'</linearGradient></defs>' +
			'<path class="sp-area" fill="url(#' + gid + ')" d=""></path>' +
			'<path class="sp-line" fill="none" stroke="currentColor" stroke-width="2" ' +
				'vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round" d=""></path>' +
		'</svg>';

	var line = host.querySelector('.sp-line');
	var area = host.querySelector('.sp-area');

	return {
		node: host,
		update: function(vals) {
			if (!vals || vals.length < 2) { line.setAttribute('d', ''); area.setAttribute('d', ''); return; }
			var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
			var span = hi - lo;
			if (span <= 0) { lo -= 0.5; hi += 0.5; span = hi - lo; }
			var d = '';
			for (var i = 0; i < vals.length; i++) {
				var x = (i / (vals.length - 1)) * w;
				var y = h - 2 - ((vals[i] - lo) / span) * (h - 4);
				d += (i ? 'L' : 'M') + x.toFixed(2) + ' ' + y.toFixed(2);
			}
			line.setAttribute('d', d);
			area.setAttribute('d', d + 'L' + w + ' ' + h + 'L0 ' + h + 'Z');
		},
		clear: function() { line.setAttribute('d', ''); area.setAttribute('d', ''); }
	};
}

/* --------------------------------- стили ---------------------------------- */
var CSS = `
.adio-root { min-width:0; }
.adio-console {
	--gap:${GAP}px;
	--journal-h:${JOURNAL_H}px;
	--radius:16px;
	--bg0:#060b14; --bg1:#0b1424;
	--surf:#101a2c; --surf2:#15213a; --surf3:#1c2b46;
	--line:rgba(126,166,226,.16); --line2:rgba(126,166,226,.30);
	--ink:#e9f0ff; --dim:#9fb2d2; --mute:#7186a6;
	--cyan:#22d3ee; --blue:#4c8dff; --amber:#ffb020; --green:#3ddc84;
	--red:#ff4d5e; --magenta:#ff5cc8; --violet:#9b7bff;
	--field:#0d1728; --field-line:rgba(126,166,226,.24);
	--scrim:rgba(6,11,20,.72);
	--shadow:0 22px 46px -28px rgba(0,0,0,.95);
	--tone:var(--cyan); --tone-soft:rgba(34,211,238,.16);
	position:relative; isolation:isolate; min-width:0;
	padding:18px; border-radius:20px; color:var(--ink);
	border:1px solid var(--line);
	background:linear-gradient(180deg, var(--bg1), var(--bg0));
	box-shadow:var(--shadow);
	font-feature-settings:"tnum" 1;
}
.adio-console[data-theme="light"] {
	--bg0:#eef2f9; --bg1:#f7f9fd;
	--surf:#ffffff; --surf2:#f6f9ff; --surf3:#eef3fc;
	--line:rgba(24,54,96,.14); --line2:rgba(24,54,96,.26);
	--ink:#0e1c30; --dim:#4a5f7e; --mute:#6d81a0;
	--cyan:#0891b2; --blue:#2563eb; --amber:#b45309; --green:#15803d;
	--red:#dc2626; --magenta:#be185d; --violet:#6d28d9;
	--field:#ffffff; --field-line:rgba(24,54,96,.22);
	--scrim:rgba(255,255,255,.80);
	--shadow:0 18px 40px -30px rgba(16,40,80,.55);
	--tone-soft:rgba(8,145,178,.12);
}

/* ---------- полоса прокрутки страницы в палитре консоли ---------- */
html.adio-host { scrollbar-width:thin; scrollbar-color:#22d3ee rgba(126,166,226,.14); }
html.adio-host::-webkit-scrollbar { width:12px; height:12px; }
html.adio-host::-webkit-scrollbar-track { background:#0b1424; }
html.adio-host::-webkit-scrollbar-thumb {
	border-radius:99px; border:3px solid #0b1424;
	background:linear-gradient(180deg, #22d3ee, #4c8dff);
}
html.adio-host::-webkit-scrollbar-thumb:hover { background:linear-gradient(180deg, #67e8f9, #9b7bff); }
html.adio-host.adio-light { scrollbar-color:#0891b2 rgba(24,54,96,.12); }
html.adio-host.adio-light::-webkit-scrollbar-track { background:#eef2f9; }
html.adio-host.adio-light::-webkit-scrollbar-thumb {
	border:3px solid #eef2f9; background:linear-gradient(180deg, #0891b2, #2563eb);
}
html.adio-host.adio-light::-webkit-scrollbar-thumb:hover { background:linear-gradient(180deg, #0e7490, #6d28d9); }

/* ---------- фон: мягкое свечение, без сетки ---------- */
.adio-bg { position:absolute; inset:0; z-index:-2; border-radius:inherit; overflow:hidden; pointer-events:none; }
.adio-bg-aurora {
	position:absolute; inset:-25% -12%;
	background:
		radial-gradient(460px 320px at 16% 20%, rgba(34,211,238,.22), transparent 70%),
		radial-gradient(420px 300px at 82% 10%, rgba(255,176,32,.15), transparent 70%),
		radial-gradient(560px 380px at 64% 92%, rgba(155,123,255,.20), transparent 72%),
		radial-gradient(380px 300px at 34% 86%, rgba(255,92,200,.12), transparent 72%);
	animation:adio-aurora 30s ease-in-out infinite alternate;
}
.adio-console[data-theme="light"] .adio-bg-aurora { opacity:.55; }
.adio-bg-noise {
	position:absolute; inset:0; opacity:.05;
	background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
}
@keyframes adio-aurora {
	from { transform:translate3d(-2%,-1%,0) scale(1); }
	to   { transform:translate3d(3%,2%,0) scale(1.07); }
}

/* ---------- шапка ---------- */
.adio-top { display:flex; align-items:flex-start; gap:14px; flex-wrap:wrap; }
.adio-brand { display:flex; align-items:center; gap:12px; min-width:0; }
.adio-logo {
	width:42px; height:42px; flex:0 0 auto; border-radius:13px; display:grid; place-items:center;
	font-size:20px; color:#04121a;
	background:linear-gradient(140deg, var(--cyan), var(--blue) 55%, var(--violet));
	box-shadow:0 0 0 1px var(--line2), 0 10px 26px -12px var(--cyan);
}
.adio-console[data-theme="light"] .adio-logo { color:#fff; }
.adio-h1 { margin:0 !important; font-size:21px !important; line-height:1.15; font-weight:800; letter-spacing:-.01em; color:var(--ink); }
.adio-tagline { font-size:12px; color:var(--dim); margin-top:3px; letter-spacing:.02em; }
.adio-conn {
	margin-left:auto; display:inline-flex; align-items:center; gap:9px; padding:8px 13px;
	border-radius:999px; border:1px solid var(--line2); background:var(--scrim);
	font-size:12px; color:var(--dim); white-space:nowrap; backdrop-filter:blur(6px);
}
.adio-dot { width:9px; height:9px; border-radius:50%; background:var(--green); box-shadow:0 0 0 4px rgba(61,220,132,.16); }
.adio-conn[data-state="off"] { color:var(--red); border-color:rgba(255,77,94,.45); }
.adio-conn[data-state="off"] .adio-dot { background:var(--red); box-shadow:0 0 0 4px rgba(255,77,94,.18); animation:adio-blink 1.1s ease-in-out infinite; }
.adio-conn[data-state="pause"] .adio-dot { background:var(--amber); box-shadow:0 0 0 4px rgba(255,176,32,.18); animation:none; }
@keyframes adio-blink { 50% { opacity:.35; } }

/* ---------- панель управления ---------- */
.adio-toolbar {
	position:sticky; top:6px; z-index:6; margin-top:14px; padding:10px;
	display:flex; align-items:center; gap:10px; flex-wrap:wrap;
	border:1px solid var(--line); border-radius:14px;
	background:var(--scrim); backdrop-filter:blur(10px);
}
.adio-search { position:relative; flex:0 1 250px; min-width:170px; }
.adio-search input { width:100%; padding-left:30px !important; }
.adio-search::before {
	content:'⌕'; position:absolute; left:10px; top:50%; transform:translateY(-50%);
	color:var(--mute); font-size:15px; pointer-events:none;
}
.adio-chips { display:flex; gap:6px; flex-wrap:wrap; }
.adio-chip {
	border:1px solid var(--line2); background:transparent; color:var(--dim);
	padding:6px 11px; border-radius:999px; font-size:12px; font-weight:600; cursor:pointer;
	transition:.16s; white-space:nowrap;
}
.adio-chip:hover { color:var(--ink); border-color:var(--cyan); }
.adio-chip[aria-pressed="true"] {
	color:#04121a; border-color:transparent;
	background:linear-gradient(135deg, var(--cyan), var(--blue));
	box-shadow:0 8px 20px -12px var(--cyan);
}
.adio-console[data-theme="light"] .adio-chip[aria-pressed="true"] { color:#fff; }
.adio-tools { display:flex; align-items:center; gap:8px; margin-left:auto; flex-wrap:wrap; }

.adio-console select,
.adio-console input[type="text"],
.adio-console input[type="number"],
.adio-console input[type="search"] {
	appearance:none; -webkit-appearance:none;
	background:var(--field); color:var(--ink);
	border:1px solid var(--field-line); border-radius:9px;
	padding:7px 10px; font-size:13px; line-height:1.25; height:auto;
	margin:0; box-shadow:none; max-width:100%; min-width:0;
	font-family:inherit;
}
.adio-console select {
	padding-right:26px;
	background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8'%3E%3Cpath d='M1 1l5 5 5-5' fill='none' stroke='%237f93b5' stroke-width='2' stroke-linecap='round'/%3E%3C/svg%3E");
	background-repeat:no-repeat; background-position:right 9px center;
}
.adio-console select:focus,
.adio-console input:focus { outline:none; border-color:var(--cyan); box-shadow:0 0 0 3px var(--tone-soft); }
.adio-console input[type="number"] { -moz-appearance:textfield; }
.adio-console input[type="number"]::-webkit-outer-spin-button,
.adio-console input[type="number"]::-webkit-inner-spin-button { -webkit-appearance:none; margin:0; }

.adio-btn {
	border:1px solid var(--line2); background:var(--surf3); color:var(--ink);
	padding:7px 13px; border-radius:9px; font-size:12.5px; font-weight:700; cursor:pointer;
	transition:.16s; white-space:nowrap;
}
.adio-btn:hover { border-color:var(--cyan); color:var(--cyan); transform:translateY(-1px); }
.adio-btn:active { transform:translateY(0); }
.adio-btn.primary {
	border-color:transparent; color:#04121a;
	background:linear-gradient(135deg, var(--cyan), var(--blue));
	box-shadow:0 10px 24px -14px var(--cyan);
}
.adio-console[data-theme="light"] .adio-btn.primary { color:#fff; }
.adio-btn[aria-pressed="true"] { border-color:var(--amber); color:var(--amber); }
.adio-btn.spinning { opacity:.6; pointer-events:none; }

/* ---------- сетка: высота ряда по самой высокой карточке ---------- */
.adio-grid {
	display:grid;
	grid-template-columns:repeat(var(--cols, 3), minmax(0, 1fr));
	grid-auto-rows:auto;
	grid-auto-flow:row;
	gap:var(--gap);
	margin-top:14px;
	align-items:stretch;
}
.adio-card {
	position:relative; display:flex; flex-direction:column; align-self:stretch;
	min-width:0; overflow:hidden; border-radius:var(--radius);
	border:1px solid var(--line);
	background:linear-gradient(180deg, var(--surf2), var(--surf));
	box-shadow:var(--shadow);
	transition:border-color .2s, transform .2s, box-shadow .2s;
	animation:adio-card-in .42s cubic-bezier(.2,.7,.3,1) both;
}
.adio-card:hover { border-color:var(--line2); transform:translateY(-2px); }
.adio-card::before {
	content:''; position:absolute; top:0; left:0; right:0; height:2px;
	background:linear-gradient(90deg, transparent, var(--tone), transparent);
}
@keyframes adio-card-in { from { opacity:0; transform:translateY(12px); } to { opacity:1; transform:none; } }

.adio-card[data-tone="cyan"]    { --tone:var(--cyan);    --tone-soft:rgba(34,211,238,.16); }
.adio-card[data-tone="green"]   { --tone:var(--green);   --tone-soft:rgba(61,220,132,.16); }
.adio-card[data-tone="blue"]    { --tone:var(--blue);    --tone-soft:rgba(76,141,255,.16); }
.adio-card[data-tone="amber"]   { --tone:var(--amber);   --tone-soft:rgba(255,176,32,.16); }
.adio-card[data-tone="violet"]  { --tone:var(--violet);  --tone-soft:rgba(155,123,255,.16); }
.adio-card[data-tone="magenta"] { --tone:var(--magenta); --tone-soft:rgba(255,92,200,.16); }
.adio-console[data-theme="light"] .adio-card[data-tone="cyan"]    { --tone-soft:rgba(8,145,178,.12); }
.adio-console[data-theme="light"] .adio-card[data-tone="green"]   { --tone-soft:rgba(21,128,61,.12); }
.adio-console[data-theme="light"] .adio-card[data-tone="blue"]    { --tone-soft:rgba(37,99,235,.12); }
.adio-console[data-theme="light"] .adio-card[data-tone="amber"]   { --tone-soft:rgba(180,83,9,.12); }
.adio-console[data-theme="light"] .adio-card[data-tone="violet"]  { --tone-soft:rgba(109,40,217,.12); }
.adio-console[data-theme="light"] .adio-card[data-tone="magenta"] { --tone-soft:rgba(190,24,93,.12); }

.adio-head {
	display:flex; align-items:center; gap:10px; flex:0 0 auto;
	padding:12px 14px; border-bottom:1px solid var(--line);
	background:linear-gradient(90deg, var(--tone-soft), transparent 70%);
}
.adio-ico {
	width:26px; height:26px; flex:0 0 auto; border-radius:8px; display:grid; place-items:center;
	font-size:14px; color:var(--tone); background:var(--tone-soft); border:1px solid var(--line);
}
.adio-title {
	font-size:12px; font-weight:800; text-transform:uppercase; letter-spacing:.1em;
	color:var(--ink); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
}
.adio-count {
	margin-left:auto; flex:0 0 auto; font-size:11px; font-weight:800; color:var(--tone);
	padding:2px 9px; border-radius:999px; background:var(--tone-soft); border:1px solid var(--line);
}

/* тело карточки занимает всё свободное место, но содержимое прижато к верху */
.adio-bodywrap { position:relative; flex:1 1 auto; display:flex; min-height:0; }
.adio-scroll {
	flex:1 1 auto; display:flex; flex-direction:column; justify-content:flex-start;
	align-content:flex-start; min-width:0; padding:2px 14px 12px;
}
.adio-foot {
	flex:0 0 auto; display:flex; align-items:center; gap:8px; margin-top:auto;
	padding:8px 14px; border-top:1px solid var(--line);
	font-size:11px; color:var(--mute); background:var(--surf3);
}
.adio-foot .grow { flex:1 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.adio-mini {
	border:1px solid var(--line2); background:transparent; color:var(--dim);
	border-radius:7px; padding:3px 8px; font-size:11px; font-weight:700; cursor:pointer; transition:.15s;
}
.adio-mini:hover { color:var(--tone); border-color:var(--tone); background:var(--tone-soft); }

/* ---------- затемнение у скроллящихся областей ---------- */
.adio-fade { position:relative; }
.adio-fade::before, .adio-fade::after {
	content:''; position:absolute; left:0; right:0; height:20px; pointer-events:none;
	opacity:0; transition:opacity .2s; z-index:2;
}
.adio-fade::before { top:0; background:linear-gradient(180deg, var(--surf), transparent); }
.adio-fade::after  { bottom:0; background:linear-gradient(0deg, var(--surf), transparent); }
.adio-fade.can-up::before   { opacity:1; }
.adio-fade.can-down::after { opacity:1; }

/* ---------- элементы: естественная высота, без растягивания ---------- */
.adio-item {
	flex:0 0 auto; display:flex; flex-direction:column; justify-content:flex-start; gap:9px;
	padding:13px 0; border-bottom:1px dashed var(--line); position:relative;
}
.adio-item:last-child { border-bottom:none; }
.adio-item[data-busy="1"] { opacity:.62; pointer-events:none; }
.adio-item[data-busy="1"]::after {
	content:''; position:absolute; right:0; top:14px; width:9px; height:9px; border-radius:50%;
	background:var(--tone); animation:adio-blink .8s ease-in-out infinite;
}
.adio-row { display:flex; align-items:center; gap:10px; min-width:0; flex:0 0 auto; }
.adio-row.spark-row { align-items:center; }
.adio-row .grow { flex:1 1 auto; min-width:0; }
.adio-name-wrap { display:flex; align-items:center; gap:6px; min-width:0; flex:1 1 auto; }
.adio-name { font-weight:700; font-size:13.5px; color:var(--ink); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.adio-edit {
	background:none; border:none; cursor:pointer; padding:2px 5px; border-radius:6px;
	color:var(--mute); font-size:12px; line-height:1; transition:.15s; flex:0 0 auto;
}
.adio-edit:hover { color:var(--tone); background:var(--tone-soft); }
.adio-tag {
	font-size:10px; font-weight:800; letter-spacing:.06em; padding:2px 6px; border-radius:5px;
	color:var(--tone); background:var(--tone-soft); border:1px solid var(--line2); white-space:nowrap; flex:0 0 auto;
}
.adio-label { font-size:11px; text-transform:uppercase; letter-spacing:.08em; color:var(--mute); white-space:nowrap; }
.adio-sub { font-size:11px; color:var(--mute); white-space:nowrap; }
.adio-val { font-weight:800; color:var(--tone); white-space:nowrap; font-variant-numeric:tabular-nums; letter-spacing:-.01em; }
.adio-val.lg { font-size:25px; }
.adio-val.md { font-size:17px; }
.adio-val .adio-unit { font-size:11px; font-weight:700; color:var(--dim); margin-left:1px; }
@keyframes adio-tick { from { background:var(--tone-soft); } to { background:transparent; } }
.adio-val.tick { animation:adio-tick .5s ease-out; border-radius:6px; }
.adio-delta { font-size:11px; font-weight:700; color:var(--mute); white-space:nowrap; }
.adio-delta[data-dir="up"]   { color:var(--green); }
.adio-delta[data-dir="down"] { color:var(--red); }
.adio-badge {
	display:inline-flex; align-items:center; justify-content:center; gap:6px;
	min-width:62px; padding:4px 10px; border-radius:999px;
	font-size:11px; font-weight:800; letter-spacing:.06em; white-space:nowrap;
	border:1px solid transparent; transition:.2s;
}
.adio-badge[data-on="1"] { color:var(--green); background:rgba(61,220,132,.14); border-color:rgba(61,220,132,.45); box-shadow:0 0 16px -6px var(--green); }
.adio-badge[data-on="0"] { color:var(--red); background:rgba(255,77,94,.12); border-color:rgba(255,77,94,.40); }
.adio-console[data-theme="light"] .adio-badge[data-on="1"] { background:rgba(21,128,61,.10); }
.adio-console[data-theme="light"] .adio-badge[data-on="0"] { background:rgba(220,38,38,.08); }
@keyframes adio-pulse { from { box-shadow:0 0 0 0 var(--tone-soft); } to { box-shadow:0 0 0 10px transparent; } }
.adio-badge.pulse { animation:adio-pulse .55s ease-out; }
.adio-gauge { flex:0 0 auto; height:5px; border-radius:99px; background:var(--field); border:1px solid var(--line); overflow:hidden; }
.adio-gauge > i { display:block; height:100%; width:0; border-radius:99px;
	background:linear-gradient(90deg, var(--tone), var(--blue)); transition:width .35s ease; }
.adio-sw { position:relative; display:inline-block; width:48px; height:27px; flex:0 0 auto; }
.adio-sw input { position:absolute; left:0; top:0; width:100%; height:100%; opacity:0; margin:0; cursor:pointer; z-index:2; }
.adio-sw-track { position:absolute; left:0; right:0; top:0; bottom:0; border-radius:999px; background:var(--field);
	border:1px solid var(--field-line); transition:.2s; pointer-events:none; }
.adio-sw-knob { position:absolute; top:3px; left:3px; width:19px; height:19px; border-radius:50%;
	background:var(--mute); transition:transform .2s, background .2s; box-shadow:0 2px 6px rgba(0,0,0,.4); }
.adio-sw input:checked + .adio-sw-track { background:rgba(61,220,132,.20); border-color:rgba(61,220,132,.55); }
.adio-sw input:checked + .adio-sw-track .adio-sw-knob { transform:translateX(21px); background:var(--green); box-shadow:0 0 14px -2px var(--green); }
.adio-sw input:disabled { cursor:progress; }
.adio-sw input:disabled + .adio-sw-track { opacity:.5; }
.adio-sw input:focus-visible + .adio-sw-track { box-shadow:0 0 0 3px var(--tone-soft); }
.adio-range {
	-webkit-appearance:none; appearance:none; flex:1 1 auto; min-width:60px;
	height:7px; border-radius:99px; background:var(--field); border:1px solid var(--line);
	outline:none; margin:0; padding:0; cursor:pointer;
}
.adio-range::-webkit-slider-thumb {
	-webkit-appearance:none; width:18px; height:18px; border-radius:50%;
	background:var(--tone); border:2px solid var(--surf); cursor:pointer;
	box-shadow:0 0 12px -2px var(--tone);
}
.adio-range::-moz-range-thumb {
	width:16px; height:16px; border-radius:50%; background:var(--tone);
	border:2px solid var(--surf); cursor:pointer; box-shadow:0 0 12px -2px var(--tone);
}
.adio-range:focus-visible { box-shadow:0 0 0 3px var(--tone-soft); }
.adio-stepper { display:flex; align-items:center; gap:4px; flex:0 0 auto; }
.adio-code { width:74px !important; text-align:center; font-variant-numeric:tabular-nums; font-weight:700; }
.adio-step { width:26px; height:28px; padding:0 !important; font-size:14px !important; line-height:1; }
.adio-presets { display:flex; gap:5px; flex:0 0 auto; }
.adio-preset {
	flex:1 1 0; min-width:0; border:1px solid var(--line); background:transparent; color:var(--mute);
	border-radius:7px; padding:3px 0; font-size:10.5px; font-weight:700; cursor:pointer; transition:.15s;
}
.adio-preset:hover { color:var(--tone); border-color:var(--tone); background:var(--tone-soft); }
.adio-select { flex:0 1 auto; max-width:62%; }
.adio-select.wide { flex:1 1 auto; max-width:100%; }
.adio-spark { color:var(--tone); min-width:0; }
.adio-spark svg { display:block; width:100%; height:100%; }
.adio-spark.tiny { flex:1 1 auto; height:30px; opacity:.9; }
.adio-spark.big  { flex:0 0 auto; width:100%; height:118px; }

/* ---------- сводка ---------- */
.adio-summary { flex:0 0 auto; display:flex; flex-direction:column; }
.adio-stats { display:grid; grid-template-columns:repeat(2, minmax(0,1fr)); gap:8px; padding:12px 0; flex:0 0 auto; }
.adio-stat { border:1px solid var(--line); border-radius:11px; padding:8px 10px; background:var(--surf3); min-width:0; }
.adio-stat b { display:block; font-size:19px; font-weight:800; color:var(--ink); font-variant-numeric:tabular-nums; }
.adio-stat span { font-size:10px; text-transform:uppercase; letter-spacing:.08em; color:var(--mute); }
.adio-chart { flex:0 0 auto; display:flex; flex-direction:column; border:1px solid var(--line);
	border-radius:12px; padding:10px; background:var(--surf3); min-width:0; }
.adio-chart-top { display:flex; align-items:center; gap:8px; margin-bottom:6px; flex:0 0 auto; }
.adio-chart-legend { display:flex; justify-content:space-between; font-size:10.5px; color:var(--mute);
	margin-top:4px; font-variant-numeric:tabular-nums; flex:0 0 auto; }
.adio-journal-wrap { flex:0 0 auto; height:var(--journal-h); margin-top:6px; }
.adio-journal {
	height:100%; overflow-y:auto; overflow-x:hidden; overscroll-behavior:contain;
	display:flex; flex-direction:column; padding-right:6px;
	scrollbar-width:thin; scrollbar-color:var(--tone) transparent;
}
.adio-journal::-webkit-scrollbar { width:9px; }
.adio-journal::-webkit-scrollbar-track { background:var(--tone-soft); border-radius:99px; }
.adio-journal::-webkit-scrollbar-thumb {
	border-radius:99px; border:3px solid transparent; background-clip:padding-box; background-color:var(--tone);
}
.adio-journal::-webkit-scrollbar-thumb:hover { background-color:var(--ink); }
.adio-jitem { display:flex; gap:8px; align-items:flex-start; padding:6px 0; border-bottom:1px dashed var(--line); font-size:11.5px; flex:0 0 auto; }
.adio-jitem:last-child { border-bottom:none; }
.adio-jtime { color:var(--mute); font-variant-numeric:tabular-nums; flex:0 0 auto; }
.adio-jdot { width:7px; height:7px; border-radius:50%; margin-top:4px; flex:0 0 auto; background:var(--cyan); }
.adio-jdot[data-tone="green"]   { background:var(--green); }
.adio-jdot[data-tone="red"]     { background:var(--red); }
.adio-jdot[data-tone="amber"]   { background:var(--amber); }
.adio-jdot[data-tone="magenta"] { background:var(--magenta); }
.adio-jdot[data-tone="violet"]  { background:var(--violet); }
.adio-jtext { color:var(--dim); min-width:0; word-break:break-word; }
.adio-empty-mini { padding:22px 4px; text-align:center; color:var(--mute); font-size:12px; }
.adio-noresult { margin-top:14px; padding:26px; text-align:center; border:1px dashed var(--line2); border-radius:14px; color:var(--dim); }
.adio-fatal { margin-top:14px; padding:34px 18px; text-align:center; border:1px dashed var(--line2); border-radius:16px; }
.adio-fatal p { color:var(--dim); margin:0 0 14px; }

/* ---------- тосты ---------- */
.adio-toasts { position:absolute; right:16px; bottom:16px; z-index:20; display:flex; flex-direction:column; gap:8px; align-items:flex-end; }
.adio-toast {
	display:flex; align-items:center; gap:10px; padding:9px 13px; border-radius:11px;
	border:1px solid var(--line2); background:var(--scrim); backdrop-filter:blur(8px);
	color:var(--ink); font-size:12.5px; box-shadow:var(--shadow);
	animation:adio-toast-in .22s ease-out;
}
@keyframes adio-toast-in { from { opacity:0; transform:translateY(8px); } to { opacity:1; transform:none; } }

@media (max-width: 700px) {
	.adio-console { padding:12px; border-radius:16px; --journal-h:200px; }
	.adio-h1 { font-size:18px !important; }
	.adio-conn { margin-left:0; }
	.adio-tools { margin-left:0; width:100%; }
	.adio-search { flex:1 1 100%; }
	.adio-select { max-width:58%; }
}
@media (prefers-reduced-motion: reduce) {
	.adio-bg-aurora { animation:none; }
	.adio-console * { animation-duration:.001s !important; transition-duration:.001s !important; }
}
`;

/* ================================== VIEW ================================== */
return view.extend({

	load: function() {
		return apiGet('configuration').catch(L.bind(function(err) {
			ui.addNotification(_('ADIO Control'),
				[_('Unable to load configuration'), ': ', (err && err.message) || err], 'error');
			return null;
		}, this));
	},

	/* ------------------------------ жизненный цикл ------------------------ */
	cleanup: function() {
		if (this._pollFn) { poll.remove(this._pollFn); this._pollFn = null; }
		(this._teardown || []).forEach(function(fn) { try { fn(); } catch (e) {} });
		this._teardown = [];
		document.documentElement.classList.remove('adio-host', 'adio-light');
	},

	track: function(fn) { (this._teardown = this._teardown || []).push(fn); },

	pref: function(key, value) {
		this.prefs[key] = value;
		savePrefs(this.prefs);
	},

	/* --------------------- тема берётся от OpenWrt ------------------------ */
	detectDark: function() {
		var node = (this.console && this.console.parentElement) || document.body;
		var bg = null, key = 'none';

		while (node && node.nodeType === 1) {
			var css = window.getComputedStyle(node).backgroundColor;
			var m = css && css.match(/rgba?\(([^)]+)\)/i);
			if (m) {
				var p = m[1].split(',').map(function(x) { return parseFloat(x); });
				if (!(p.length > 3 && p[3] === 0)) { bg = p; key = css; break; }
			}
			node = node.parentElement;
		}

		var dark = bg
			? ((0.2126 * bg[0] + 0.7152 * bg[1] + 0.0722 * bg[2]) / 255) < 0.45
			: !(window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches);

		return { dark: dark, key: key + '|' + dark };
	},

	applyTheme: function(force) {
		if (!this.console) return;
		var d = this.detectDark();
		if (!force && d.key === this._themeKey) return;
		this._themeKey = d.key;
		this.console.setAttribute('data-theme', d.dark ? 'dark' : 'light');
		document.documentElement.classList.add('adio-host');
		document.documentElement.classList.toggle('adio-light', !d.dark);
	},

	/* ------------------------------ служебное ----------------------------- */
	register: function(section, cfg, refs) {
		refs.cfg  = cfg;
		refs.last = null;
		refs.busy = false;
		this.reg[section][String(cfg.id)] = refs;
		return refs;
	},

	node: function(section, id, item) {
		return this.reg[section][String(id)] ||
			(item && item.id != null ? this.reg[section][String(item.id)] : null);
	},

	fail: function(what, e) {
		var msg = (e && e.message) || String(e);
		ui.addNotification(_('ADIO Control'), [what, ': ', msg], 'error');
		this.logEvent('red', what + ' — ' + msg);
	},

	toast: function(text, actionLabel, action) {
		if (!this.toasts) return;
		var box = E('div', { 'class': 'adio-toast' }, [E('span', {}, text)]);
		if (actionLabel) {
			box.appendChild(miniBtn(actionLabel, actionLabel, function() {
				action();
				if (box.parentNode) box.parentNode.removeChild(box);
			}));
		}
		this.toasts.appendChild(box);
		window.setTimeout(function() {
			if (box.parentNode) box.parentNode.removeChild(box);
		}, actionLabel ? 8000 : 3600);
	},

	logEvent: function(tone, text) {
		if (!this.journal) return;
		this.journal.unshift({ t: new Date(), tone: tone, text: text });
		if (this.journal.length > JOURNAL_MAX) this.journal.length = JOURNAL_MAX;
		this.renderJournal();
	},

	renderJournal: function() {
		if (!this.journalList) return;
		var frag = document.createDocumentFragment();

		if (!this.journal.length) {
			frag.appendChild(E('div', { 'class': 'adio-empty-mini' }, _('No events yet')));
		} else {
			this.journal.forEach(function(j) {
				frag.appendChild(E('div', { 'class': 'adio-jitem' }, [
					E('span', { 'class': 'adio-jtime' }, timeStr(j.t)),
					E('span', { 'class': 'adio-jdot', 'data-tone': j.tone }),
					E('span', { 'class': 'adio-jtext' }, j.text)
				]));
			});
		}

		while (this.journalList.firstChild) this.journalList.removeChild(this.journalList.firstChild);
		this.journalList.appendChild(frag);
		this.journalList.scrollTop = 0;
		if (this.journalFoot) this.journalFoot.textContent = _('Events') + ': ' + this.journal.length;
		this.updateShades();
	},

	histKey: function(section, id) { return section + ':' + id; },

	pushHist: function(section, id, value) {
		if (!isFinite(value)) return;
		var k = this.histKey(section, id);
		var arr = this.hist[k] || (this.hist[k] = []);
		arr.push(value);
		if (arr.length > HIST_MAX) arr.shift();
	},

	/* ------------------------------ заголовок канала ---------------------- */
	header: function(section, cfg, extra, notEditable) {
		var self = this;
		var name = E('span', { 'class': 'adio-name', 'title': cfg.name || String(cfg.id) },
			displayName(cfg.name) || String(cfg.id));

		var kids = [name];
		if (!notEditable) {
			kids.push(E('button', {
				'class': 'adio-edit', 'type': 'button',
				'title': _('Rename'), 'aria-label': _('Rename'),
				'click': function(ev) { ev.preventDefault(); self.rename(section, cfg, name); }
			}, '✎'));
		}

		return E('div', { 'class': 'adio-name-wrap' }, kids.concat(extra || []));
	},

	rename: function(section, cfg, nameEl) {
		var self = this;
		var old  = cfg.name || '';
		var input = E('input', {
			'class': 'cbi-input-text', 'type': 'text',
			'value': old, 'maxlength': '64', 'style': 'width:100%; margin-top:8px'
		});

		var commit = function() {
			var v = input.value.trim();
			if (!v) { input.focus(); return Promise.resolve(); }

			return setCfg(API_KEY[section], cfg.id, { name: v }).then(function() {
				self.setName(section, cfg, nameEl, v);
				ui.hideModal();
				self.logEvent('violet', _('Renamed') + ': ' + (old || cfg.id) + ' → ' + v);
				self.toast(_('Name saved'), _('Undo'), function() {
					setCfg(API_KEY[section], cfg.id, { name: old }).then(function() {
						self.setName(section, cfg, nameEl, old);
						self.logEvent('violet', _('Rename reverted') + ': ' + v);
					}).catch(function(e) { self.fail(_('Rename'), e); });
				});
			}).catch(function(e) { self.fail(_('Rename failed'), e); });
		};

		var save = ui.createHandlerFn(this, commit);
		input.addEventListener('keydown', function(ev) {
			if (ev.key === 'Enter') { ev.preventDefault(); save(ev); }
		});

		ui.showModal(_('Name changing'), [
			E('p', {}, _('Enter new device name')),
			input,
			E('div', { 'class': 'right', 'style': 'margin-top:16px' }, [
				E('button', { 'class': 'btn cbi-button-neutral', 'click': ui.hideModal }, _('Cancel')),
				' ',
				E('button', { 'class': 'btn cbi-button-positive', 'click': save }, _('Save'))
			])
		]);

		input.focus();
		input.select();
	},

	setName: function(section, cfg, nameEl, value) {
		cfg.name = value;
		nameEl.textContent = value || String(cfg.id);
		nameEl.title = value || String(cfg.id);
		var item = nameEl.closest('.adio-item');
		if (item) item.setAttribute('data-search', (value || '') + ' ' + cfg.id);
		this.rebuildChartOptions();
		this.applyView();
	},

	/* ------------------------------ карточки ------------------------------ */
	makeCard: function(key, tone, icon, title, count, index) {
		var scroll = E('div', { 'class': 'adio-scroll' });
		var wrap   = E('div', { 'class': 'adio-bodywrap' }, [scroll]);
		var footL  = E('span', { 'class': 'grow' }, '');
		var footR  = E('span', { 'style': 'display:flex; gap:6px; flex:0 0 auto' });

		var node = E('section', {
			'class': 'adio-card', 'data-tone': tone, 'data-card': key,
			'style': 'animation-delay:' + (index * 60) + 'ms'
		}, [
			E('div', { 'class': 'adio-head' }, [
				E('span', { 'class': 'adio-ico' }, icon),
				E('span', { 'class': 'adio-title' }, title),
				E('span', { 'class': 'adio-count' }, String(count))
			]),
			wrap,
			E('div', { 'class': 'adio-foot' }, [footL, footR])
		]);

		var card = { key: key, node: node, scroll: scroll, wrap: wrap, footL: footL, footR: footR };
		this.cards.push(card);
		this.byKey[key] = card;
		return card;
	},

	updateShade: function(wrap, scroll) {
		var can = scroll.scrollHeight - scroll.clientHeight > 2;
		wrap.classList.toggle('can-up',   can && scroll.scrollTop > 4);
		wrap.classList.toggle('can-down', can && scroll.scrollTop + scroll.clientHeight < scroll.scrollHeight - 4);
	},

	updateShades: function() {
		var self = this;
		(this.shades || []).forEach(function(s) { self.updateShade(s.wrap, s.scroll); });
	},

	itemNode: function(cfg, children) {
		return E('div', {
			'class': 'adio-item',
			'data-search': (cfg.name || '') + ' ' + cfg.id,
			'data-busy': '0'
		}, children);
	},

	setBusy: function(n, on) {
		if (!n) return;
		n.busy = on;
		if (n.item) n.item.setAttribute('data-busy', on ? '1' : '0');
	},

	/* ------------------------------ питание ------------------------------- */
	buildPower: function(list) {
		var self = this;
		return list.map(function(p) {
			var v     = valueNode('lg');
			var spark = sparkline(160, 30, 'tiny');
			var delta = E('span', { 'class': 'adio-delta' }, '—');
			setVal(v, '—', _('V'));

			var n = self.register('power_supply', p, { val: v, spark: spark, delta: delta });
			var item = self.itemNode(p, [
				E('div', { 'class': 'adio-row' }, [
					self.header('power_supply', p, [E('span', { 'class': 'adio-tag' }, _('Supply'))], true),
					v.node
				]),
				E('div', { 'class': 'adio-row spark-row' }, [spark.node, delta])
			]);
			n.item = item;
			return item;
		});
	},

	/* ------------------------------ реле ---------------------------------- */
	buildRelay: function(list) {
		var self = this;
		return list.map(function(r) {
			var isNC  = String(r.type || 'NO').toUpperCase() === 'NC';
			var tag   = E('span', { 'class': 'adio-tag' }, isNC ? _('Normal Closed') : _('Normal Opened'));
			var badge = E('span', { 'class': 'adio-badge', 'data-on': '0' }, _('OFF'));

			var sw = switchNode(function(ev) {
				var el  = ev.target;
				var raw = el.checked ? 1 : 0;
				var n   = self.reg.relay[String(r.id)];
				el.disabled = true;
				self.setBusy(n, true);

				setValue('relay', r.id, raw).then(function() {
					self.applyItem('relay', r.id, { value: raw }, true);
					self.logEvent(raw ? 'green' : 'red',
						(r.name || _('Relay') + ' ' + r.id) + ' → ' + (raw ? _('ON') : _('OFF')));
				}).catch(function(e) {
					el.checked = !el.checked;
					self.fail(_('Power relay'), e);
				}).then(function() {
					el.disabled = false;
					self.setBusy(n, false);
					self.updateFooters();
				});
			}, _('Switch relay'));

			var n = self.register('relay', r, { badge: badge, input: sw.input, nc: isNC });
			var item = self.itemNode(r, [
				E('div', { 'class': 'adio-row' }, [
					self.header('relay', r, [tag]),
					E('div', { 'style': 'display:flex; align-items:center; gap:10px; flex:0 0 auto' }, [badge, sw.node])
				])
			]);
			n.item = item;
			return item;
		});
	},

	/* ------------------------------ DIO ----------------------------------- */
	buildDio: function(list) {
		var self = this;
		return list.map(function(d) {
			var badge = E('span', { 'class': 'adio-badge', 'data-on': '0' }, _('LOW'));

			var sw = switchNode(function(ev) {
				var el  = ev.target;
				var raw = el.checked ? 1 : 0;
				var n   = self.reg.dio[String(d.id)];
				el.disabled = true;
				self.setBusy(n, true);

				setValue('dio', d.id, raw).then(function() {
					self.applyItem('dio', d.id, { value: raw }, true);
					self.logEvent(raw ? 'green' : 'red',
						(d.name || 'DIO ' + d.id) + ' → ' + (raw ? _('HIGH') : _('LOW')));
				}).catch(function(e) {
					el.checked = !el.checked;
					self.fail(_('Digital I/O'), e);
				}).then(function() {
					el.disabled = false;
					self.setBusy(n, false);
				});
			}, _('Set output level'));

			var modeSel = E('select', { 'class': 'adio-select wide', 'aria-label': _('Direction:') }, [
				E('option', { 'value': 'input'  }, _('Input (IN)')),
				E('option', { 'value': 'output' }, _('Output (OUT)'))
			]);
			modeSel.value = (d.mode === 'output') ? 'output' : 'input';

			var outWrap = E('div', { 'style': 'display:flex; align-items:center; gap:8px; flex:0 0 auto' }, [
				E('span', { 'class': 'adio-sub' }, _('OUT')), sw.node
			]);
			outWrap.style.display = (modeSel.value === 'output') ? '' : 'none';

			var n = self.register('dio', d, { badge: badge, input: sw.input, mode: modeSel, out: outWrap });
			n.lastMode = modeSel.value;

			modeSel.addEventListener('change', function(ev) {
				var el = ev.target, prev = n.lastMode, next = el.value;
				outWrap.style.display = (next === 'output') ? '' : 'none';
				self.setBusy(n, true);

				setCfg('dio', d.id, { mode: next }).then(function() {
					n.lastMode = next;
					self.logEvent('cyan', (d.name || 'DIO ' + d.id) + ' → ' +
						(next === 'output' ? _('Output (OUT)') : _('Input (IN)')));
				}).catch(function(e) {
					el.value = prev;
					outWrap.style.display = (prev === 'output') ? '' : 'none';
					self.fail(_('Direction'), e);
				}).then(function() {
					self.setBusy(n, false);
					self.updateFooters();
				});
			});

			var item = self.itemNode(d, [
				E('div', { 'class': 'adio-row' }, [self.header('dio', d), badge]),
				E('div', { 'class': 'adio-row' }, [
					E('span', { 'class': 'adio-label' }, _('Direction:')),
					modeSel, outWrap
				])
			]);
			n.item = item;
			return item;
		});
	},

	/* ------------------------------ DAC ----------------------------------- */
	buildDac: function(list) {
		var self = this;
		return list.map(function(d) {
			var bits   = num(d.bits, 12);
			var maxRaw = Math.pow(2, bits) - 1;
			var scales = (d.scale && d.scale.available) || [];
			var map    = {};

			var opts = scales.map(function(s) {
				map[String(s.id)] = s;
				return E('option', { 'value': String(s.id) }, '0 — ' + fmt(num(s.max), 2) + ' ' + _('V'));
			});
			if (!opts.length) opts = [E('option', { 'value': '' }, '—')];

			var sel = E('select', { 'class': 'adio-select', 'aria-label': _('DAC Range') }, opts);
			sel.value = (d.scale && d.scale.selected != null)
				? String(d.scale.selected)
				: (scales[0] ? String(scales[0].id) : '');

			var actual = valueNode('md');
			var target = valueNode('lg');
			var g      = gaugeNode();
			var init   = clamp(Math.round(num(d.value, 0)), 0, maxRaw);

			var slider = E('input', {
				'class': 'adio-range', 'type': 'range', 'aria-label': _('Value'),
				'min': '0', 'max': String(maxRaw), 'step': '1', 'value': String(init)
			});
			var code = E('input', {
				'class': 'adio-code', 'type': 'number', 'aria-label': _('Raw DAC code'),
				'min': '0', 'max': String(maxRaw), 'step': '1', 'value': String(init),
				'title': _('Raw DAC code')
			});

			var n = self.register('dac', d, {
				sel: sel, val: actual, slider: slider, code: code,
				scales: map, maxRaw: maxRaw, lastScale: sel.value
			});

			n.volts = function(raw) {
				var s = map[sel.value];
				return maxRaw ? (raw / maxRaw) * num(s && s.max) : 0;
			};

			n.paint = function() {
				var raw = clamp(num(slider.value, 0), 0, maxRaw);
				var pct = maxRaw ? (raw / maxRaw) * 100 : 0;
				slider.style.background =
					'linear-gradient(90deg, var(--tone) 0%, var(--tone) ' + pct + '%, var(--field) ' + pct + '%)';
				setVal(target, fmt(n.volts(raw), 2), _('V'));
				setGauge(g, maxRaw ? raw / maxRaw : 0);
			};

			var commit = function(raw, quiet) {
				raw = clamp(Math.round(num(raw, 0)), 0, maxRaw);
				slider.value = raw;
				code.value   = raw;
				n.paint();
				self.setBusy(n, true);

				return setValue('dac', d.id, raw).then(function() {
					self.applyItem('dac', d.id, { value: raw }, true);
					if (!quiet)
						self.logEvent('amber', (d.name || 'DAC ' + d.id) + ' → ' +
							fmt(n.volts(raw), 2) + ' ' + _('V') + ' (' + raw + ')');
				}).catch(function(e) {
					self.fail(_('Analog outputs (DAC)'), e);
					if (n.last != null) { slider.value = n.last; code.value = n.last; n.paint(); }
				}).then(function() {
					self.setBusy(n, false);
				});
			};

			slider.addEventListener('input', function() { code.value = slider.value; n.paint(); });
			slider.addEventListener('change', function() { commit(slider.value); });
			code.addEventListener('input', function() {
				slider.value = clamp(num(code.value, 0), 0, maxRaw); n.paint();
			});
			code.addEventListener('change', function() { commit(code.value); });
			code.addEventListener('keydown', function(ev) {
				if (ev.key === 'Enter') { ev.preventDefault(); commit(code.value); code.blur(); }
			});

			var step = function(delta) { return commit(num(slider.value, 0) + delta, true); };

			var presets = E('div', { 'class': 'adio-presets' }, [0, 25, 50, 75, 100].map(function(p) {
				var b = E('button', {
					'class': 'adio-preset', 'type': 'button',
					'title': p + '% ' + _('of range')
				}, p + '%');
				b.addEventListener('click', function(ev) {
					ev.preventDefault();
					commit(Math.round(maxRaw * p / 100));
				});
				return b;
			}));

			sel.addEventListener('change', function() {
				var prev = n.lastScale, next = sel.value;
				n.paint();
				self.setBusy(n, true);

				setCfg('dac', d.id, { scale: { selected: next } }).then(function() {
					n.lastScale = next;
					if (n.last != null) setVal(actual, fmt(n.volts(n.last), 2), _('V'));
					self.logEvent('amber', (d.name || 'DAC ' + d.id) + ' · ' + _('DAC Range') + ' → ' +
						(sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].textContent : next));
				}).catch(function(e) {
					sel.value = prev; n.paint(); self.fail(_('DAC Range'), e);
				}).then(function() {
					self.setBusy(n, false);
				});
			});

			n.paint();

			var item = self.itemNode(d, [
				E('div', { 'class': 'adio-row' }, [
					self.header('dac', d, [E('span', { 'class': 'adio-tag' }, bits + ' bit')]),
					E('span', { 'class': 'adio-sub' }, _('actual')), actual.node
				]),
				E('div', { 'class': 'adio-row' }, [
					E('div', { 'class': 'grow' }, [
						E('div', { 'class': 'adio-label' }, _('Setpoint')), target.node
					]),
					sel
				]),
				g.node,
				E('div', { 'class': 'adio-row' }, [
					slider,
					E('div', { 'class': 'adio-stepper' }, [
						E('button', {
							'class': 'adio-mini adio-step', 'type': 'button', 'title': _('Decrease'),
							'click': function(ev) { ev.preventDefault(); step(-1); }
						}, '−'),
						code,
						E('button', {
							'class': 'adio-mini adio-step', 'type': 'button', 'title': _('Increase'),
							'click': function(ev) { ev.preventDefault(); step(1); }
						}, '+')
					])
				]),
				presets
			]);
			n.item = item;
			return item;
		});
	},

	/* ------------------------------ ADC ----------------------------------- */
	buildAdc: function(list) {
		var self = this;
		return list.map(function(a) {
			var scales = (a.scale && a.scale.available) || [];
			var map    = {};
			var opts   = scales.map(function(s) {
				map[String(s.id)] = s;
				return E('option', { 'value': String(s.id) }, scaleLabel(s));
			});
			if (!opts.length) opts = [E('option', { 'value': '' }, '—')];

			var sel = E('select', { 'class': 'adio-select', 'aria-label': _('Measurement') }, opts);
			sel.value = (a.scale && a.scale.selected != null)
				? String(a.scale.selected)
				: (scales[0] ? String(scales[0].id) : '');

			var v     = valueNode('lg');
			var g     = gaugeNode();
			var spark = sparkline(160, 30, 'tiny');
			var stats = E('span', { 'class': 'adio-sub' }, '—');

			var n = self.register('adc', a, {
				val: v, sel: sel, gauge: g, stats: stats, spark: spark,
				scales: map, lastScale: sel.value
			});

			sel.addEventListener('change', function() {
				var prev = n.lastScale, next = sel.value;
				self.setBusy(n, true);

				setCfg('adc', a.id, { scale: { selected: next } }).then(function() {
					n.lastScale = next;
					self.hist[self.histKey('adc', a.id)] = [];
					spark.clear();
					self.logEvent('violet', (a.name || 'ADC ' + a.id) + ' · ' + _('Measurement') + ' → ' +
						(sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].textContent : next));
					self.updateChart();
				}).catch(function(e) {
					sel.value = prev; self.fail(_('Measurement'), e);
				}).then(function() {
					self.setBusy(n, false);
				});
			});

			var item = self.itemNode(a, [
				E('div', { 'class': 'adio-row' }, [self.header('adc', a), v.node]),
				g.node,
				E('div', { 'class': 'adio-row spark-row' }, [spark.node]),
				E('div', { 'class': 'adio-row' }, [
					E('span', { 'class': 'adio-label' }, _('Measurement')), sel
				]),
				E('div', { 'class': 'adio-row' }, [stats])
			]);
			n.item = item;
			return item;
		});
	},

	/* ------------------------------ сводка -------------------------------- */
	buildSummary: function(index) {
		var self = this;
		var card = this.makeCard('summary', 'magenta', '◎', _('Overview'), 0, index);

		var stChannels = E('b', {}, '0');
		var stActive   = E('b', {}, '0');
		var stLatency  = E('b', {}, '—');
		var stPolls    = E('b', {}, '0');

		var stats = E('div', { 'class': 'adio-stats' }, [
			E('div', { 'class': 'adio-stat' }, [stChannels, E('span', {}, _('Channels'))]),
			E('div', { 'class': 'adio-stat' }, [stActive,   E('span', {}, _('Relays on'))]),
			E('div', { 'class': 'adio-stat' }, [stLatency,  E('span', {}, _('Response, ms'))]),
			E('div', { 'class': 'adio-stat' }, [stPolls,    E('span', {}, _('Polls'))])
		]);

		this.stats = { channels: stChannels, active: stActive, latency: stLatency, polls: stPolls };

		this.chartSel    = E('select', { 'class': 'adio-select wide', 'aria-label': _('Trend channel') });
		this.chartSpark  = sparkline(600, 118, 'big');
		this.chartNow    = E('span', { 'class': 'adio-val md' }, '—');
		this.chartLegend = E('div', { 'class': 'adio-chart-legend' }, [
			E('span', {}, _('min —')), E('span', {}, _('avg —')), E('span', {}, _('max —'))
		]);

		this.chartSel.addEventListener('change', function() {
			self.pref('chart', self.chartSel.value);
			self.updateChart();
		});

		var chart = E('div', { 'class': 'adio-chart' }, [
			E('div', { 'class': 'adio-chart-top' }, [
				E('span', { 'class': 'adio-label' }, _('Trend')), this.chartSel
			]),
			this.chartSpark.node,
			this.chartLegend,
			E('div', { 'class': 'adio-row', 'style': 'margin-top:6px' }, [
				E('span', { 'class': 'adio-sub' }, _('Current')),
				E('span', { 'class': 'grow' }), this.chartNow
			])
		]);

		this.journalList = E('div', { 'class': 'adio-journal' });
		var jwrap = E('div', { 'class': 'adio-fade adio-journal-wrap' }, [this.journalList]);
		this.shades.push({ wrap: jwrap, scroll: this.journalList });

		var onJScroll = function() { self.updateShade(jwrap, self.journalList); };
		this.journalList.addEventListener('scroll', onJScroll, { passive: true });
		this.track(function() { self.journalList.removeEventListener('scroll', onJScroll); });

		this.journalFoot = card.footL;

		card.footR.appendChild(miniBtn(_('Clear'), _('Clear events'), function() {
			self.journal = [];
			self.renderJournal();
		}));
		card.footR.appendChild(miniBtn(_('Snapshot'), _('Download JSON snapshot'), function() {
			self.snapshot();
		}));

		var body = E('div', { 'class': 'adio-summary' }, [
			stats,
			chart,
			E('div', { 'class': 'adio-label', 'style': 'margin-top:12px' }, _('Event log')),
			jwrap
		]);

		card.scroll.appendChild(body);
		return card;
	},

	rebuildChartOptions: function() {
		var self = this, sel = this.chartSel;
		if (!sel) return;

		var prev = sel.value || this.prefs.chart;
		while (sel.firstChild) sel.removeChild(sel.firstChild);

		var keys = [];
		['adc', 'power_supply'].forEach(function(section) {
			Object.keys(self.reg[section]).forEach(function(id) {
				var n   = self.reg[section][id];
				var key = self.histKey(section, id);
				keys.push(key);
				sel.appendChild(E('option', { 'value': key },
					(n.cfg.name || (section === 'adc' ? 'ADC ' : _('Power Supply') + ' ') + id)));
			});
		});

		if (!keys.length) {
			sel.appendChild(E('option', { 'value': '' }, _('No analog channels')));
			sel.disabled = true;
		} else {
			sel.disabled = false;
			sel.value = keys.indexOf(prev) >= 0 ? prev : keys[0];
		}

		this.updateChart();
	},

	chartUnit: function(key) {
		if (!key) return '';
		var parts = key.split(':'), section = parts[0], id = parts[1];
		if (section === 'power_supply') return _('V');
		var n = this.reg.adc[id];
		if (!n) return '';
		var s = n.scales[n.sel.value] || {};
		if (s.type === 'current_4_20') return _('mA');
		if (s.type === 'temperature')  return '°C';
		return _('V');
	},

	chartScale: function(key) {
		if (!key) return 1;
		var parts = key.split(':');
		if (parts[0] !== 'adc') return 1;
		var n = this.reg.adc[parts[1]];
		if (!n) return 1;
		var s = n.scales[n.sel.value] || {};
		return s.type === 'current_4_20' ? CURRENT_FACTOR : 1;
	},

	updateChart: function() {
		if (!this.chartSpark) return;

		var key  = this.chartSel.value;
		var raw  = this.hist[key] || [];
		var mul  = this.chartScale(key);
		var unit = this.chartUnit(key);
		var vals = raw.map(function(v) { return v * mul; });

		this.chartSpark.update(vals);
		var legend = this.chartLegend.childNodes;

		if (vals.length) {
			var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
			var sum = vals.reduce(function(a, b) { return a + b; }, 0);
			var digits = unit === '°C' ? 1 : 2;
			legend[0].textContent = _('min ') + fmt(lo, digits);
			legend[1].textContent = _('avg ') + fmt(sum / vals.length, digits);
			legend[2].textContent = _('max ') + fmt(hi, digits);
			this.chartNow.textContent = fmt(vals[vals.length - 1], digits) + ' ' + unit;
		} else {
			legend[0].textContent = _('min —');
			legend[1].textContent = _('avg —');
			legend[2].textContent = _('max —');
			this.chartNow.textContent = '—';
		}
	},

	snapshot: function() {
		var payload = {
			timestamp: new Date().toISOString(),
			configuration: this.config || {},
			state: this.lastStatus || {},
			events: this.journal.map(function(j) {
				return { time: j.t.toISOString(), level: j.tone, message: j.text };
			})
		};

		try {
			var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
			var url  = URL.createObjectURL(blob);
			var d    = new Date();
			var name = 'adio-snapshot-' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) +
				'-' + pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds()) + '.json';

			var a = E('a', { 'href': url, 'download': name, 'style': 'display:none' });
			document.body.appendChild(a);
			a.click();
			document.body.removeChild(a);
			window.setTimeout(function() { URL.revokeObjectURL(url); }, 2000);

			this.toast(_('Snapshot downloaded'));
			this.logEvent('magenta', _('Snapshot exported') + ': ' + name);
		} catch (e) {
			this.fail(_('Snapshot'), e);
		}
	},

	/* ------------------------------ применение статуса -------------------- */
	applyItem: function(section, id, item, own) {
		var n = this.node(section, id, item);
		if (!n || !item) return;

		var raw = num(item.value, NaN);

		switch (section) {
		case 'power_supply': {
			setVal(n.val, fmt(raw, 2), _('V'));
			this.pushHist('power_supply', n.cfg.id, raw);
			n.spark.update(this.hist[this.histKey('power_supply', n.cfg.id)] || []);
			if (n.last != null && isFinite(raw)) {
				var diff = raw - n.last;
				n.delta.setAttribute('data-dir', Math.abs(diff) < 0.01 ? 'flat' : (diff > 0 ? 'up' : 'down'));
				n.delta.textContent = Math.abs(diff) < 0.01 ? '±0.00' : (diff > 0 ? '▲ +' : '▼ ') + fmt(diff, 2);
			}
			break;
		}
		case 'relay': {
			var v = num(raw, 0) ? 1 : 0;
			if (!n.busy) n.input.checked = !!v;
			setBadge(n.badge, n.nc ? !v : !!v, _('ON'), _('OFF'));
			if (!own && n.last != null && n.last !== v)
				this.logEvent(v ? 'green' : 'red', (n.cfg.name || _('Relay') + ' ' + id) +
					' → ' + (v ? _('ON') : _('OFF')) + ' (' + _('external') + ')');
			break;
		}
		case 'dio': {
			var lvl = num(raw, 0) ? 1 : 0;
			setBadge(n.badge, !!lvl, _('HIGH'), _('LOW'));
			if (!n.busy) n.input.checked = !!lvl;
			if (!own && n.last != null && n.last !== lvl)
				this.logEvent('cyan', (n.cfg.name || 'DIO ' + id) + ' → ' +
					(lvl ? _('HIGH') : _('LOW')) + ' (' + _('external') + ')');
			break;
		}
		case 'adc': {
			var s    = n.scales[n.sel.value] || {};
			var type = s.type || 'voltage';
			var lo   = num(s.min, 0), hi = num(s.max, 0);

			if (type === 'current_4_20') {
				setVal(n.val, fmt(raw * CURRENT_FACTOR, 2), _('mA'));
				n.gauge.node.style.display = '';
				setGauge(n.gauge, hi > lo ? (raw - lo) / (hi - lo) : 0);
			} else if (type === 'temperature') {
				setVal(n.val, fmt(raw, 1), '°C');
				n.gauge.node.style.display = 'none';
			} else {
				setVal(n.val, fmt(raw, 2), _('V'));
				n.gauge.node.style.display = '';
				setGauge(n.gauge, hi > lo ? (raw - lo) / (hi - lo) : 0);
			}

			this.pushHist('adc', n.cfg.id, raw);
			var mul = type === 'current_4_20' ? CURRENT_FACTOR : 1;
			var h = (this.hist[this.histKey('adc', n.cfg.id)] || []).map(function(x) { return x * mul; });
			n.spark.update(h);

			if (h.length) {
				var digits = type === 'temperature' ? 1 : 2;
				n.stats.textContent = _('min ') + fmt(Math.min.apply(null, h), digits) +
					_(' · avg ') + fmt(h.reduce(function(a, b) { return a + b; }, 0) / h.length, digits) +
					_(' · max ') + fmt(Math.max.apply(null, h), digits);
			}
			break;
		}
		case 'dac': {
			var code = num(raw, 0);
			setVal(n.val, fmt(n.volts(code), 2), _('V'));
			if (!n.busy && document.activeElement !== n.slider && document.activeElement !== n.code &&
			    num(n.slider.value, 0) !== code) {
				n.slider.value = code;
				n.code.value   = code;
				n.paint();
			}
			break;
		}
		}

		if (isFinite(raw)) n.last = raw;
	},

	applyStatus: function(data) {
		var self = this;
		SECTIONS.forEach(function(section) {
			var block = data[section];
			if (!block) return;
			Object.keys(block).forEach(function(id) {
				try { self.applyItem(section, id, block[id], false); }
				catch (e) { /* один канал не должен ломать остальные */ }
			});
		});
		this.updateChart();
		this.updateFooters();
		this.updateShades();
	},

	updateFooters: function() {
		var self = this;
		var total = 0, active = 0, outputs = 0;

		SECTIONS.forEach(function(s) { total += Object.keys(self.reg[s]).length; });

		Object.keys(this.reg.relay).forEach(function(id) {
			if (self.reg.relay[id].badge.getAttribute('data-on') === '1') active++;
		});
		Object.keys(this.reg.dio).forEach(function(id) {
			if (self.reg.dio[id].mode.value === 'output') outputs++;
		});

		if (this.byKey.power_supply)
			this.byKey.power_supply.footL.textContent =
				_('Channels') + ': ' + Object.keys(this.reg.power_supply).length;
		if (this.byKey.relay)
			this.byKey.relay.footL.textContent =
				_('Active') + ': ' + active + ' / ' + Object.keys(this.reg.relay).length;
		if (this.byKey.dio)
			this.byKey.dio.footL.textContent = _('Outputs') + ': ' + outputs + ' · ' +
				_('Inputs') + ': ' + (Object.keys(this.reg.dio).length - outputs);
		if (this.byKey.dac) {
			var first = Object.keys(this.reg.dac)[0];
			this.byKey.dac.footL.textContent = _('Resolution') + ': ' + _('code') + ' 0…' +
				(first ? this.reg.dac[first].maxRaw : 0);
		}
		if (this.byKey.adc)
			this.byKey.adc.footL.textContent = _('Poll interval') + ': ' + POLL_INTERVAL + ' ' + _('s');

		if (this.stats) {
			this.stats.channels.textContent = String(total);
			this.stats.active.textContent   = String(active);
			this.stats.latency.textContent  = this.latency ? String(this.latency) : '—';
			this.stats.polls.textContent    = String(this.polls);
		}
	},

	/* ------------------------------ опрос --------------------------------- */
	setConn: function(state, text) {
		if (!this.conn) return;
		this.conn.setAttribute('data-state', state);
		this.connText.textContent = text;
	},

	pollStatus: function() {
		var self = this;
		this.applyTheme();
		if (this.paused || document.hidden) return Promise.resolve();

		var t0 = (window.performance && performance.now) ? performance.now() : Date.now();

		return apiGet('get').then(function(data) {
			var t1 = (window.performance && performance.now) ? performance.now() : Date.now();
			self.latency = Math.max(1, Math.round(t1 - t0));
			self.polls++;
			self.lastStatus = data || {};
			self.applyStatus(self.lastStatus);
			self.setConn('on', _('Online') + ' · ' + timeStr() + ' · ' + self.latency + ' ' + _('ms'));
		}, function(e) {
			self.fails++;
			self.setConn('off', _('No connection to ADIO service'));
			if (self.fails === 1) self.logEvent('red', _('Polling failed') + ': ' + ((e && e.message) || e));
		});
	},

	togglePause: function() {
		this.paused = !this.paused;
		this.pauseBtn.setAttribute('aria-pressed', this.paused ? 'true' : 'false');
		this.pauseBtn.textContent = this.paused ? '▶ ' + _('Resume') : '⏸ ' + _('Pause');

		if (this.paused) {
			this.setConn('pause', _('Polling paused'));
			this.logEvent('amber', _('Polling paused'));
		} else {
			this.logEvent('cyan', _('Polling resumed'));
			this.pollStatus();
		}
	},

	/* ------------------------------ раскладка ----------------------------- */
	layout: function() {
		if (!this.grid) return;
		var w    = this.grid.clientWidth || 960;
		var cols = Math.floor((w + GAP) / (COL_MIN + GAP));
		cols = clamp(isFinite(cols) ? cols : 1, 1, 3);
		this.grid.style.setProperty('--cols', String(cols));
		this.grid.setAttribute('data-cols', String(cols));
		this.updateShades();
	},

	applyView: function() {
		if (!this.searchInput) return;
		var q = (this.searchInput.value || '').trim().toLowerCase();
		var f = this.filter;
		var visibleCards = 0;

		this.cards.forEach(function(card) {
			var sectionMatch = (f === 'all') || (card.key === f);

			if (card.key === 'summary') {
				var show = (f === 'all') && !q;
				card.node.style.display = show ? '' : 'none';
				if (show) visibleCards++;
				return;
			}

			if (!sectionMatch) { card.node.style.display = 'none'; return; }

			var shown = 0;
			Array.prototype.forEach.call(card.scroll.querySelectorAll('.adio-item'), function(item) {
				var hay = (item.getAttribute('data-search') || '').toLowerCase();
				var ok  = !q || hay.indexOf(q) !== -1;
				item.style.display = ok ? '' : 'none';
				if (ok) shown++;
			});

			card.node.style.display = shown ? '' : 'none';
			if (shown) visibleCards++;
		});

		this.noresult.style.display = (visibleCards || !this.cards.length) ? 'none' : '';
		this.layout();
	},

	/* ------------------------------ построение карточек ------------------- */
	buildCards: function(config) {
		var self = this;

		this.config = config || {};
		this.reg    = { power_supply: {}, relay: {}, dio: {}, dac: {}, adc: {} };
		this.cards  = [];
		this.byKey  = {};
		this.shades = [];
		this.hist   = this.hist || {};

		while (this.grid.firstChild) this.grid.removeChild(this.grid.firstChild);

		var defs = [
			{ key: 'power_supply', tone: 'green',   icon: '⚡',  title: _('Power Supply'),         build: this.buildPower },
			{ key: 'relay',        tone: 'cyan',    icon: '🔌', title: _('Power relay'),          build: this.buildRelay },
			{ key: 'dio',          tone: 'blue',    icon: '⇄',  title: _('Digital I/O'),          build: this.buildDio },
			{ key: 'dac',          tone: 'amber',   icon: '📤', title: _('Analog outputs (DAC)'), build: this.buildDac },
			{ key: 'adc',          tone: 'violet',  icon: '📥', title: _('Analog inputs (ADC)'),  build: this.buildAdc }
		];

		var index = 0, built = 0;

		defs.forEach(function(def) {
			var raw = self.config[def.key] || {};
			var items = Object.keys(raw).map(function(k) {
				var entry = raw[k] || {};
				return Object.assign({}, entry, { id: (entry.id != null) ? entry.id : k });
			});
			if (!items.length) return;

			var card = self.makeCard(def.key, def.tone, def.icon, def.title, items.length, index++);
			def.build.call(self, items).forEach(function(node) { card.scroll.appendChild(node); });

			if (def.key === 'relay') {
				card.footR.appendChild(miniBtn(_('All off'), _('Switch all relays off'), function() {
					self.allRelaysOff();
				}));
			}

			self.grid.appendChild(card.node);
			built++;
		});

		if (built) {
			var summary = this.buildSummary(index);
			this.grid.appendChild(summary.node);
		} else {
			this.stats = null;
			this.chartSel = null;
			this.chartSpark = null;
			this.journalList = null;
			this.journalFoot = null;
		}

		this.grid.style.display    = built ? '' : 'none';
		this.fatal.style.display   = built ? 'none' : '';
		this.toolbar.style.display = built ? '' : 'none';

		this.rebuildChartOptions();
		this.renderJournal();
		this.applyView();
		this.updateFooters();

		window.requestAnimationFrame(function() { self.layout(); self.updateShades(); });
	},

	allRelaysOff: function() {
		var self = this;
		var ids  = Object.keys(this.reg.relay);
		if (!ids.length) return;

		var go = ui.createHandlerFn(this, function() {
			ui.hideModal();
			var chain = Promise.resolve();
			var done = 0;

			ids.forEach(function(id) {
				chain = chain.then(function() {
					return setValue('relay', self.reg.relay[id].cfg.id, 0).then(function() {
						done++;
						self.applyItem('relay', id, { value: 0 }, true);
					});
				});
			});

			return chain.then(function() {
				self.updateFooters();
				self.logEvent('red', _('All relays switched off') + ' (' + done + '/' + ids.length + ')');
				self.toast(_('All relays off'));
			}).catch(function(e) {
				self.fail(_('Power relay'), e);
			});
		});

		ui.showModal(_('Switch all relays off'), [
			E('p', {}, _('All relay outputs will be set to 0. Connected loads may be powered down.')),
			E('div', { 'class': 'right', 'style': 'margin-top:16px' }, [
				E('button', { 'class': 'btn cbi-button-neutral', 'click': ui.hideModal }, _('Cancel')),
				' ',
				E('button', { 'class': 'btn cbi-button-negative', 'click': go }, _('All off'))
			])
		]);
	},

	/* ------------------------------ render -------------------------------- */
	render: function(config) {
		var self = this;
		this.cleanup();

		this.prefs      = loadPrefs();
		this.journal    = [];
		this.hist       = {};
		this.latency    = 0;
		this.polls      = 0;
		this.fails      = 0;
		this.paused     = false;
		this.lastStatus = null;
		this.filter     = 'all';
		this.reg        = { power_supply: {}, relay: {}, dio: {}, dac: {}, adc: {} };
		this.cards      = [];
		this.byKey      = {};
		this.shades     = [];

		/* --- шапка --- */
		this.connDot  = E('span', { 'class': 'adio-dot' });
		this.connText = E('span', {}, _('waiting for data…'));
		this.conn     = E('span', { 'class': 'adio-conn', 'role': 'status', 'data-state': 'on' },
			[this.connDot, this.connText]);

		var top = E('div', { 'class': 'adio-top' }, [
			E('div', { 'class': 'adio-brand' }, [
				E('div', { 'class': 'adio-logo' }, '⌁'),
				E('div', {}, [
					E('h2', { 'class': 'adio-h1' }, _('ADIO Control')),
					E('div', { 'class': 'adio-tagline' },
						_('Peripheral console: power, relays, digital and analog I/O'))
				])
			]),
			this.conn
		]);

		/* --- панель управления --- */
		this.searchInput = E('input', {
			'type': 'search', 'placeholder': _('Search channel…') + '  ( / )',
			'aria-label': _('Search channel…')
		});
		this.searchInput.addEventListener('input', function() { self.applyView(); });

		var chipDefs = [
			{ key: 'all',          label: _('All') },
			{ key: 'power_supply', label: _('Power Supply') },
			{ key: 'relay',        label: _('Power relay') },
			{ key: 'dio',          label: _('Digital I/O') },
			{ key: 'dac',          label: _('Analog outputs (DAC)') },
			{ key: 'adc',          label: _('Analog inputs (ADC)') }
		];

		this.chipNodes = {};
		var chips = E('div', { 'class': 'adio-chips' }, chipDefs.map(function(c) {
			var b = E('button', {
				'class': 'adio-chip', 'type': 'button',
				'aria-pressed': c.key === 'all' ? 'true' : 'false'
			}, c.label);

			b.addEventListener('click', function(ev) {
				ev.preventDefault();
				self.filter = c.key;
				Object.keys(self.chipNodes).forEach(function(k) {
					self.chipNodes[k].setAttribute('aria-pressed', k === c.key ? 'true' : 'false');
				});
				self.applyView();
			});

			self.chipNodes[c.key] = b;
			return b;
		}));

		this.pauseBtn = E('button', {
			'class': 'adio-btn', 'type': 'button',
			'aria-pressed': 'false', 'title': _('Pause polling') + ' (P)'
		}, '⏸ ' + _('Pause'));
		this.pauseBtn.addEventListener('click', function(ev) { ev.preventDefault(); self.togglePause(); });

		var refresh = E('button', {
			'class': 'adio-btn primary', 'type': 'button', 'title': _('Refresh') + ' (R)'
		}, '↻ ' + _('Refresh'));
		refresh.addEventListener('click', ui.createHandlerFn(this, function() { return this.pollStatus(); }));

		this.toolbar = E('div', { 'class': 'adio-toolbar' }, [
			E('div', { 'class': 'adio-search' }, [this.searchInput]),
			chips,
			E('div', { 'class': 'adio-tools' }, [this.pauseBtn, refresh])
		]);

		/* --- сетка и состояния --- */
		this.grid     = E('div', { 'class': 'adio-grid' });
		this.noresult = E('div', { 'class': 'adio-noresult', 'style': 'display:none' },
			_('Nothing matches the current filter'));
		this.toasts   = E('div', { 'class': 'adio-toasts' });

		this.fatal = E('div', { 'class': 'adio-fatal', 'style': 'display:none' }, [
			E('p', {}, _('No ADIO channels found. Check that the adio service is running and the configuration is available.')),
			E('button', {
				'class': 'adio-btn primary', 'type': 'button',
				'click': ui.createHandlerFn(this, function() {
					return apiGet('configuration').then(function(cfg) {
						self.buildCards(cfg);
						self.logEvent('green', _('Configuration loaded'));
						return self.pollStatus();
					}).catch(function(e) {
						self.fail(_('Configuration'), e);
					});
				})
			}, _('Retry'))
		]);

		var bg = E('div', { 'class': 'adio-bg' }, [
			E('div', { 'class': 'adio-bg-aurora' }),
			E('div', { 'class': 'adio-bg-noise' })
		]);

		this.console = E('div', { 'class': 'adio-console', 'data-theme': 'dark' },
			[bg, top, this.toolbar, this.grid, this.noresult, this.fatal, this.toasts]);

		var root = E('div', { 'class': 'adio-root' }, [E('style', {}, CSS), this.console]);

		this.applyTheme(true);
		this.buildCards(config);

		if (this.cards.length)
			this.logEvent('green', _('Configuration loaded'));

		/* --- наблюдатели --- */
		if (window.ResizeObserver) {
			var ro = new ResizeObserver(function() { self.layout(); });
			ro.observe(this.grid);
			this.track(function() { ro.disconnect(); });
		} else {
			var onResize = function() { self.layout(); };
			window.addEventListener('resize', onResize);
			this.track(function() { window.removeEventListener('resize', onResize); });
		}

		if (window.MutationObserver) {
			var mo = new MutationObserver(function() { self.applyTheme(); });
			var opts = { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] };
			mo.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'data-theme'] });
			if (document.body) mo.observe(document.body, opts);
			this.track(function() { mo.disconnect(); });
		}

		if (window.matchMedia) {
			var mq = window.matchMedia('(prefers-color-scheme: light)');
			var onScheme = function() { self.applyTheme(true); };
			if (mq.addEventListener) {
				mq.addEventListener('change', onScheme);
				this.track(function() { mq.removeEventListener('change', onScheme); });
			} else if (mq.addListener) {
				mq.addListener(onScheme);
				this.track(function() { mq.removeListener(onScheme); });
			}
		}

		/* --- горячие клавиши --- */
		var onKey = function(ev) {
			var t = ev.target;
			var typing = t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA');
			if (document.body.classList.contains('modal-overlay-active')) return;

			if (ev.key === '/' && !typing) { ev.preventDefault(); self.searchInput.focus(); }
			else if (ev.key === 'Escape' && t === self.searchInput) {
				self.searchInput.value = ''; self.applyView(); self.searchInput.blur();
			}
			else if ((ev.key === 'r' || ev.key === 'к') && !typing) { ev.preventDefault(); self.pollStatus(); }
			else if ((ev.key === 'p' || ev.key === 'з') && !typing) { ev.preventDefault(); self.togglePause(); }
		};
		document.addEventListener('keydown', onKey);
		this.track(function() { document.removeEventListener('keydown', onKey); });

		/* --- опрос --- */
		this._pollFn = L.bind(this.pollStatus, this);
		poll.add(this._pollFn, POLL_INTERVAL);
		this.pollStatus();

		window.requestAnimationFrame(function() { self.layout(); self.updateShades(); });

		return root;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
