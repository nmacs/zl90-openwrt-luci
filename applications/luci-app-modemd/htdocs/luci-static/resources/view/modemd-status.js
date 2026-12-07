'use strict';
'require view';
'require rpc';
'require poll';
'require dom';
'require ui';

function decl(obj, method, params) {
	return rpc.declare({ object: obj, method: method, params: params || [], expect: {} });
}

var API = {
	status: { p: decl('modemd', 'status'),           s: decl('luci.modemd', 'status') },
	switch: { p: decl('modemd', 'switch', ['arg']),  s: decl('luci.modemd', 'switch', ['arg']) },
	redial: { p: decl('modemd', 'redial'),           s: decl('luci.modemd', 'redial') },
	reset:  { p: decl('modemd', 'reset'),            s: decl('luci.modemd', 'reset') }
};

var useAlt = false;

function missing(e) {
	return e && (e.code === -32000 || /Object not found/i.test(String(e.message || e)));
}

function api(name) {
	return useAlt ? API[name].s : API[name].p;
}

var STATES = {
	off:       { l: _('Powered off'),               t: 'idle', h: _('The module is held in reset or its supply is switched off.') },
	pwr_down:  { l: _('Powering down'),             t: 'warn', h: _('Detaching from the network and saving settings before power is cut.') },
	mux:       { l: _('Selecting SIM'),             t: 'info', h: _('Switching the SIM multiplexer to the selected slot.') },
	boot:      { l: _('Booting module'),            t: 'info', h: _('Reset released, the module is starting up.') },
	wait_usb:  { l: _('Waiting for USB'),           t: 'info', h: _('Waiting for the module to appear on the USB bus.') },
	ports:     { l: _('Probing AT ports'),          t: 'info', h: _('Looking for a serial port that answers AT commands.') },
	provision: { l: _('Provisioning USBNET'),       t: 'warn', h: _('Writing USB network settings into the module memory.') },
	prov_wait: { l: _('Restarting after setup'),    t: 'warn', h: _('The module resets itself to apply the new settings.') },
	sim_wait:  { l: _('Waiting for SIM'),           t: 'info', h: _('Waiting until the card reports READY.') },
	at_init:   { l: _('Initialising modem'),        t: 'info', h: _('Applying APN, authentication and radio mode.') },
	wait_reg:  { l: _('Registering on network'),   t: 'info', h: _('Waiting for the module to register with the operator.') },
	net_up:    { l: _('Preparing interface'),       t: 'info', h: _('Renaming the network device and bringing the link up.') },
	dial:      { l: _('Dialling'),                  t: 'info', h: _('Starting the packet data connection.') },
	dhcp:      { l: _('Requesting address'),        t: 'info', h: _('Asking the module for an address over DHCP.') },
	wait_ip:   { l: _('Waiting for IP'),            t: 'info', h: _('Waiting for the address to appear on the interface.') },
	online:    { l: _('Online'),                    t: 'ok',   h: _('The link is up and connectivity checks are running.') },
	backoff:   { l: _('Backing off'),               t: 'warn', h: _('Waiting before the next bring-up attempt.') }
};

var CSS = [
	'.md-st .md-bar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:0 0 12px}',
	'.md-st .md-badge{display:inline-flex;align-items:center;gap:6px;padding:2px 10px;border-radius:10px;color:#fff;font-weight:600;font-size:12px}',
	'.md-st .md-badge i{width:6px;height:6px;border-radius:50%;background:rgba(255,255,255,.9);flex:0 0 6px}',
	'.md-st .md-badge.t-ok{background:#2e7d32}',
	'.md-st .md-badge.t-info{background:#0e7490}',
	'.md-st .md-badge.t-warn{background:#b45309}',
	'.md-st .md-badge.t-bad{background:#b91c1c}',
	'.md-st .md-badge.t-idle{background:#57534e}',
	'.md-st .md-live i{animation:mdPulse 1.6s ease-in-out infinite}',
	'@keyframes mdPulse{0%,100%{opacity:1}50%{opacity:.25}}',
	'.md-st .md-hint{opacity:.7;font-size:12px;margin-top:3px}',
	'.md-st .md-stamp{opacity:.7;font-size:12px}',
	'.md-st .md-sig{display:inline-flex;align-items:flex-end;gap:2px;height:14px;margin-right:8px;vertical-align:-2px}',
	'.md-st .md-sig i{width:4px;border-radius:1px;background:rgba(127,127,127,.32)}',
	'.md-st .md-sig.q3 i.on,.md-st .md-sig.q4 i.on{background:#2e7d32}',
	'.md-st .md-sig.q2 i.on{background:#b45309}',
	'.md-st .md-sig.q0 i.on,.md-st .md-sig.q1 i.on{background:#b91c1c}',
	'.md-st .md-atbar{display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin:8px 0}',
	'.md-st .md-atbar label{display:inline-flex;gap:6px;align-items:center;margin:0;font-weight:normal}',
	'.md-st .md-held{padding:1px 8px;border-radius:9px;font-size:11px;font-weight:600;background:rgba(180,83,9,.16);color:#b45309}',
	'.md-st .md-scroll{max-height:340px;overflow:auto;scrollbar-width:thin;scrollbar-color:#0e7490 rgba(127,127,127,.14)}',
	'.md-st .md-scroll>table{margin:0}',
	'.md-st .md-scroll::-webkit-scrollbar{width:10px;height:10px}',
	'.md-st .md-scroll::-webkit-scrollbar-track{background:rgba(127,127,127,.14)}',
	'.md-st .md-scroll::-webkit-scrollbar-thumb{background:#0e7490;border:2px solid transparent;background-clip:padding-box;border-radius:6px}',
	'.md-st .md-scroll::-webkit-scrollbar-thumb:hover{background:#0891b2;background-clip:padding-box}',
	'.md-st pre{margin:0;white-space:pre-wrap;word-break:break-word;font-family:monospace;font-size:12px;line-height:1.5}',
	'.md-st .md-cmd{width:30%;white-space:nowrap}',
	'.md-st .md-err{color:#b91c1c;font-weight:600}',
	'.md-st .md-off{margin-bottom:12px}',
	'@media(prefers-reduced-motion:reduce){.md-st .md-live i{animation:none}}'
].join('');

function el(tag, attrs, kids, on) {
	var n = E(tag, attrs || {}, kids == null ? [] : kids);
	if (on) for (var k in on) n.addEventListener(k, on[k]);
	return n;
}

function fmtDur(s) {
	s = Math.max(0, parseInt(s, 10) || 0);
	var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
	return (h ? h + 'h ' : '') + ((h || m) ? m + 'm ' : '') + x + 's';
}

function fmtBytes(v) {
	var b = Number(v) || 0, u = ['B', 'KB', 'MB', 'GB', 'TB'], i = 0;
	while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
	return (i ? b.toFixed(1) : String(b)) + ' ' + u[i];
}

function clock() {
	var d = new Date(), p = function (v) { return (v < 10 ? '0' : '') + v; };
	return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}

return view.extend({
	render: function () {
		var self = this;

		this.paused = false;
		this.interval = 3;
		this.refs = {};
		this.simRows = {};
		this.atRows = {};
		this.lastAt = {};
		this.atOpen = false;
		this.hold = true;

		try {
			var saved = JSON.parse(window.localStorage.getItem('modemd.status.view') || '{}');
			if (typeof saved.open === 'boolean') this.atOpen = saved.open;
			if (typeof saved.hold === 'boolean') this.hold = saved.hold;
			if (saved.interval >= 1) this.interval = saved.interval;
		} catch (e) {}

		var root = el('div', { 'class': 'md-st' });
		root.appendChild(E('style', {}, CSS));
		root.appendChild(E('h2', {}, _('LTE Modem Status')));

		/* ---- live bar ---- */

		var badge = el('span', { 'class': 'md-badge t-idle' }, [ E('i'), E('span', {}, _('Connecting…')) ]);
		var stamp = el('span', { 'class': 'md-stamp' }, '');
		this.badge = badge;
		this.stamp = stamp;

		var pauseBtn = el('button', { 'class': 'btn cbi-button', 'type': 'button' }, _('Pause'));
		pauseBtn.addEventListener('click', function () {
			self.paused = !self.paused;
			pauseBtn.textContent = self.paused ? _('Resume') : _('Pause');
			pauseBtn.className = self.paused ? 'btn cbi-button-positive' : 'btn cbi-button';
			badge.classList.toggle('md-live', !self.paused);
			if (!self.paused) self.refresh();
		});
		this.pauseBtn = pauseBtn;

		var nowBtn = el('button', { 'class': 'btn cbi-button', 'type': 'button' }, _('Refresh now'));
		nowBtn.addEventListener('click', function () { self.refresh(); });

		var ivSel = el('select', { 'class': 'cbi-input-select', 'style': 'width:auto' });
		[3, 5, 10, 30].forEach(function (v) {
			var o = el('option', { value: String(v) }, v + ' ' + _('s'));
			if (v === self.interval) o.selected = true;
			ivSel.appendChild(o);
		});
		ivSel.addEventListener('change', function () {
			self.interval = parseInt(ivSel.value, 10) || 3;
			self.save();
			poll.remove(tick);
			poll.add(tick, self.interval);
		});

		root.appendChild(el('div', { 'class': 'md-bar' }, [
			badge, stamp, E('span', { 'style': 'flex:1' }), pauseBtn, nowBtn, ivSel
		]));

		this.offline = el('div', { 'class': 'alert-message warning md-off', 'hidden': true });
		root.appendChild(this.offline);

		/* ---- info table (built once) ---- */

		var info = el('table', { 'class': 'table' });
		var refs = this.refs;

		function addRow(label, key) {
			var v = el('td', { 'class': 'td' }, '—');
			info.appendChild(el('tr', { 'class': 'tr' }, [
				el('td', { 'class': 'td', 'width': '38%' }, label), v
			]));
			refs[key] = v;
			return v;
		}

		var stateCell = addRow(_('State'), 'state');
		this.stateBadge = el('span', { 'class': 'md-badge t-idle' }, [ E('i'), E('span', {}, '—') ]);
		this.stateHint = el('div', { 'class': 'md-hint' }, '');
		dom.content(stateCell, [ this.stateBadge, this.stateHint ]);

		addRow(_('Active SIM'), 'sim');
		addRow(_('Modem'), 'modem');
		addRow(_('Driver'), 'driver');
		addRow(_('IMEI'), 'imei');
		addRow(_('Operator'), 'oper');

		var sigCell = addRow(_('Signal'), 'signal');
		this.sigWrap = el('span', { 'class': 'md-sig q0' });
		this.sigBars = [];
		for (var i = 0; i < 4; i++) {
			var b = el('i', { 'style': 'height:' + (5 + i * 3) + 'px' });
			this.sigBars.push(b);
			this.sigWrap.appendChild(b);
		}
		this.sigText = el('span', {}, '—');
		dom.content(sigCell, [ this.sigWrap, this.sigText ]);

		addRow(_('RSRQ / SINR'), 'rsrq');
		addRow(_('Band / Mode'), 'band');
		addRow(_('Interface'), 'iface');
		addRow(_('IP address'), 'ip');
		addRow(_('Carrier IP'), 'pdp');
		addRow(_('Traffic'), 'traffic');
		addRow(_('Total transferred'), 'bytes');
		addRow(_('Voltage / Temperature'), 'power');
		addRow(_('Monitoring'), 'mon');
		addRow(_('Uptime'), 'uptime');
		addRow(_('Last error'), 'error');

		root.appendChild(info);

		/* ---- SIM table ---- */

		root.appendChild(E('h3', {}, _('SIM cards')));
		this.simBody = el('tbody');
		this.simEmpty = el('tr', { 'class': 'tr' },
			el('td', { 'class': 'td', 'colspan': 5 }, _('No SIM slots reported.')));
		this.simBody.appendChild(this.simEmpty);

		root.appendChild(el('table', { 'class': 'table' }, [
			el('thead', {}, el('tr', { 'class': 'tr table-titles' }, [
				el('th', { 'class': 'th' }, _('Name')),
				el('th', { 'class': 'th' }, _('Priority')),
				el('th', { 'class': 'th' }, _('Present')),
				el('th', { 'class': 'th' }, _('Backoff')),
				el('th', { 'class': 'th' }, _('Action'))
			])),
			this.simBody
		]));

		/* ---- actions ---- */

		var redialBtn = el('button', { 'class': 'btn cbi-button', 'type': 'button' }, _('Re-dial'));
		redialBtn.addEventListener('click', function () {
			redialBtn.disabled = true;
			return api('redial')().then(function () {
				ui.addNotification(null, E('p', {}, _('Re-dial requested.')), 'info');
				return self.refresh();
			}).catch(function (e) {
				ui.addNotification(null, E('p', {}, _('Re-dial failed: ') + e), 'danger');
			}).then(function () { redialBtn.disabled = false; });
		});

		var resetBtn = el('button', { 'class': 'btn cbi-button-negative', 'type': 'button' }, _('Reset modem'));
		resetBtn.addEventListener('click', function () {
			ui.showModal(_('Reset modem'), [
				E('p', {}, _('The module is powered down and the whole bring-up sequence runs again. The connection drops for roughly half a minute.')),
				el('div', { 'class': 'right' }, [
					el('button', { 'class': 'btn', 'type': 'button' }, _('Cancel'), null, { click: ui.hideModal }),
					' ',
					el('button', { 'class': 'btn cbi-button-negative', 'type': 'button' }, _('Reset modem'), null, {
						click: function () {
							ui.hideModal();
							return api('reset')().then(function () {
								ui.addNotification(null, E('p', {}, _('Reset requested.')), 'info');
								return self.refresh();
							}).catch(function (e) {
								ui.addNotification(null, E('p', {}, _('Reset failed: ') + e), 'danger');
							});
						}
					})
				])
			]);
		});

		root.appendChild(el('div', { 'class': 'cbi-page-actions' }, [ redialBtn, ' ', resetBtn ]));

		/* ---- raw AT: created once, never rebuilt ---- */

		this.atBody = el('tbody');
		this.atEmpty = el('tr', { 'class': 'tr' },
			el('td', { 'class': 'td', 'colspan': 2 }, _('No AT responses yet — the daemon has not completed a status cycle.')));
		this.atBody.appendChild(this.atEmpty);

		var atScroll = el('div', { 'class': 'md-scroll' },
			el('table', { 'class': 'table' }, this.atBody));

		var holdBox = el('input', { 'type': 'checkbox' });
		holdBox.checked = this.hold;
		holdBox.addEventListener('change', function () {
			self.hold = holdBox.checked;
			self.save();
			self.paintAt(self.lastAt, true);
		});

		this.heldBadge = el('span', { 'class': 'md-held', 'hidden': true });

		var atFilter = el('input', {
			'class': 'cbi-input-text', 'type': 'search',
			'style': 'width:auto;min-width:180px',
			'placeholder': _('Filter commands…')
		});
		atFilter.addEventListener('input', function () {
			self.atQuery = atFilter.value.trim().toLowerCase();
			self.filterAt();
		});

		var atNow = el('button', { 'class': 'btn cbi-button', 'type': 'button' }, _('Refresh AT now'));
		atNow.addEventListener('click', function () { self.paintAt(self.lastAt, true); });

		var details = el('details', {}, [
			E('summary', {}, _('Raw AT responses')),
			el('div', { 'class': 'md-atbar' }, [
				el('label', {}, [ holdBox, _('Hold responses while expanded') ]),
				this.heldBadge, atFilter, atNow
			]),
			atScroll
		]);
		details.open = this.atOpen;
		details.addEventListener('toggle', function () {
			self.atOpen = details.open;
			self.save();
			self.paintAt(self.lastAt, true);
		});
		this.details = details;

		root.appendChild(details);

		/* ---- data application ---- */

		this.paint = function (st) {
			var m = st.modem || {}, n = st.net || {}, mo = st.monitor || {};
			var key = String(st.state || 'unknown');
			var inf = STATES[key] || { l: key, t: 'idle', h: _('Unrecognised daemon state.') };

			this.stateBadge.className = 'md-badge t-' + inf.t + (this.paused ? '' : ' md-live');
			dom.content(this.stateBadge, [ E('i'), E('span', {}, inf.l) ]);
			this.stateHint.textContent = inf.h;

			badge.className = 'md-badge t-' + inf.t + (this.paused ? '' : ' md-live');
			dom.content(badge, [ E('i'), E('span', {}, inf.l) ]);
			stamp.textContent = (this.paused ? _('Paused') : _('Updated')) + ' ' + clock();

			refs.sim.textContent = (st.sim_name || '—') + ' (' + _('priority') + ' ' + (st.priority != null ? st.priority : 0) + ')';
			refs.modem.textContent = (m.model || '—') + ' / ' + (m.fw || '—');
			refs.driver.textContent = st.driver || '—';
			refs.imei.textContent = m.imei || '—';
			refs.oper.textContent = m.oper || '—';

			var rsrp = Number(m.rsrp) || 0;
			var valid = rsrp < 0;
			var q = !valid ? 0 : (rsrp >= -80 ? 4 : rsrp >= -90 ? 3 : rsrp >= -100 ? 2 : 1);
			this.sigWrap.className = 'md-sig q' + q;
			for (var i = 0; i < this.sigBars.length; i++)
				this.sigBars[i].className = i < q ? 'on' : '';
			this.sigText.textContent = valid ? rsrp + ' dBm' : '—';

			refs.rsrq.textContent = (Number(m.rsrq) < 0 ? m.rsrq : '—') + ' dB / ' +
			                        (valid && m.sinr != null ? m.sinr : '—') + ' dB';
			refs.band.textContent = (m.band || '—') + ' / ' + (m.mode || '—');
			refs.iface.textContent = (n.ifname || '—') + ', ' + _('carrier') + ': ' +
			                         (Number(n.carrier) === 1 ? _('present') : _('absent'));
			refs.ip.textContent = n.ip || '—';
			refs.pdp.textContent = m.pdp_ip || '—';
			refs.traffic.textContent = '↓ ' + (n.rx_kbps != null ? n.rx_kbps : 0) +
			                           ' / ↑ ' + (n.tx_kbps != null ? n.tx_kbps : 0) + ' kbit/s';
			refs.bytes.textContent = '↓ ' + fmtBytes(n.rx_bytes) + ' / ↑ ' + fmtBytes(n.tx_bytes);
			refs.power.textContent = (m.volt_mv != null ? m.volt_mv : 0) + ' mV / ' +
			                         (m.temp_c != null && m.temp_c > -900 ? m.temp_c : '—') + ' °C';
			refs.mon.textContent = (mo.enabled ? _('enabled') : _('disabled')) + ', ' +
			                       _('checks passed') + ': ' + (mo.ok_cycles || 0) + '/' + (mo.cycles || 0) + ', ' +
			                       _('failed checks') + ': ' + (st.fails || 0);
			refs.uptime.textContent = st.state === 'online' ? fmtDur(st.online_seconds) : '—';
			refs.error.textContent = st.last_error || '—';
			refs.error.className = st.last_error ? 'td md-err' : 'td';

			this.paintSims(st.sims || []);
			this.paintAt(st.at || {}, false);
		};

		this.paintSims = function (list) {
			var seen = {};

			if (!list.length) {
				if (!this.simEmpty.parentNode) this.simBody.appendChild(this.simEmpty);
			} else if (this.simEmpty.parentNode) {
				this.simBody.removeChild(this.simEmpty);
			}

			list.forEach(function (x) {
				var id = String(x.id != null ? x.id : x.name);
				seen[id] = true;

				var row = self.simRows[id];
				if (!row) {
					var name = el('td', { 'class': 'td' });
					var prio = el('td', { 'class': 'td' });
					var pres = el('td', { 'class': 'td' });
					var back = el('td', { 'class': 'td' });
					var act  = el('td', { 'class': 'td' });
					var btn  = el('button', { 'class': 'btn cbi-button', 'type': 'button' }, _('Select'));
					btn.addEventListener('click', function () {
						btn.disabled = true;
						return api('switch')(id).then(function () {
							ui.addNotification(null, E('p', {}, _('SIM switch requested.')), 'info');
							return self.refresh();
						}).catch(function (e) {
							ui.addNotification(null, E('p', {}, _('SIM switch failed: ') + e), 'danger');
						}).then(function () { btn.disabled = false; });
					});
					row = {
						tr: el('tr', { 'class': 'tr' }, [ name, prio, pres, back, act ]),
						name: name, prio: prio, pres: pres, back: back, act: act, btn: btn, active: null
					};
					self.simRows[id] = row;
					self.simBody.appendChild(row.tr);
				}

				row.name.textContent = x.name || id;
				row.prio.textContent = String(x.priority != null ? x.priority : '—');
				row.pres.textContent = x.present ? _('Inserted') : _('Absent');
				row.back.textContent = x.blocked_for ? _('Blocked for %d s').format(x.blocked_for) : '—';

				if (row.active !== !!x.active) {
					row.active = !!x.active;
					dom.content(row.act, row.active ? E('strong', {}, _('Active')) : row.btn);
				}
				row.btn.disabled = false;
			});

			Object.keys(this.simRows).forEach(function (id) {
				if (!seen[id] && self.simRows[id].tr.parentNode) {
					self.simBody.removeChild(self.simRows[id].tr);
					delete self.simRows[id];
				}
			});
		};

		this.filterAt = function () {
			var q = this.atQuery || '';
			Object.keys(this.atRows).forEach(function (k) {
				var r = self.atRows[k];
				var hit = !q || k.toLowerCase().indexOf(q) >= 0 || (r.shown || '').toLowerCase().indexOf(q) >= 0;
				if (hit) r.tr.removeAttribute('hidden');
				else r.tr.setAttribute('hidden', 'true');
			});
		};

		this.paintAt = function (map, force) {
			this.lastAt = map;
			var keys = Object.keys(map).sort();
			var held = this.hold && this.details.open && !force;
			var pending = 0;
			var seen = {};

			if (!keys.length) {
				if (!this.atEmpty.parentNode) this.atBody.appendChild(this.atEmpty);
			} else if (this.atEmpty.parentNode) {
				this.atBody.removeChild(this.atEmpty);
			}

			keys.forEach(function (k) {
				seen[k] = true;
				var text = String(map[k] == null ? '' : map[k]);
				var row = self.atRows[k];

				if (!row) {
					var pre = el('pre', {}, text);
					var copy = el('button', { 'class': 'btn cbi-button', 'type': 'button' }, _('Copy'));
					copy.addEventListener('click', function () { self.copy(k + '\n' + row.shown); });
					row = {
						tr: el('tr', { 'class': 'tr' }, [
							el('td', { 'class': 'td md-cmd' }, k),
							el('td', { 'class': 'td' }, [ pre, el('div', { 'style': 'margin-top:6px' }, copy) ])
						]),
						pre: pre, shown: text
					};
					self.atRows[k] = row;
					self.atBody.appendChild(row.tr);
				}

				if (row.shown !== text) {
					if (held) pending++;
					else { row.shown = text; row.pre.textContent = text; }
				}
			});

			Object.keys(this.atRows).forEach(function (k) {
				if (!seen[k] && self.atRows[k].tr.parentNode) {
					self.atBody.removeChild(self.atRows[k].tr);
					delete self.atRows[k];
				}
			});

			if (pending) {
				this.heldBadge.removeAttribute('hidden');
				this.heldBadge.textContent = _('%d update(s) held').format(pending);
			} else {
				this.heldBadge.setAttribute('hidden', 'true');
			}

			this.filterAt();
		};

		this.copy = function (text) {
			function fallback() {
				var ta = el('textarea', { 'style': 'position:fixed;left:-9999px;top:0' });
				ta.value = text;
				document.body.appendChild(ta);
				ta.select();
				try { document.execCommand('copy'); ui.addNotification(null, E('p', {}, _('Copied.')), 'info'); }
				catch (e) { ui.addNotification(null, E('p', {}, _('Copy failed.')), 'danger'); }
				document.body.removeChild(ta);
			}
			if (navigator.clipboard && navigator.clipboard.writeText)
				navigator.clipboard.writeText(text).then(function () {
					ui.addNotification(null, E('p', {}, _('Copied.')), 'info');
				}, fallback);
			else fallback();
		};

		this.save = function () {
			try {
				window.localStorage.setItem('modemd.status.view', JSON.stringify({
					open: this.atOpen, hold: this.hold, interval: this.interval
				}));
			} catch (e) {}
		};

		this.refresh = function () {
			return api('status')().catch(function (e) {
				if (!useAlt && missing(e)) { useAlt = true; return api('status')(); }
				throw e;
			}).then(function (st) {
				self.offline.setAttribute('hidden', 'true');
				self.paint(st || {});
			}).catch(function (e) {
				self.offline.removeAttribute('hidden');
				self.offline.textContent = _('Cannot reach the modemd daemon: ') + e;
				self.stamp.textContent = _('Update failed') + ' ' + clock();
			});
		};

		/* ---- polling: survives initial detach, never dies on a bad reply ---- */

		var lostAt = 0;
		var tick = function () {
			if (!root.isConnected) {
				if (!lostAt) lostAt = Date.now();
				else if (Date.now() - lostAt > 20000) poll.remove(tick);
				return Promise.resolve();
			}
			lostAt = 0;
			if (self.paused) return Promise.resolve();
			return self.refresh();
		};

		badge.classList.add('md-live');
		poll.add(tick, this.interval);
		this.refresh();

		return root;
	}
});
