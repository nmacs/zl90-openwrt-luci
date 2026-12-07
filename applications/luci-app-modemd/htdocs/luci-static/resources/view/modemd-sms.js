'use strict';
'require view';
'require rpc';
'require poll';
'require dom';
'require ui';
'require uci';

var callList   = rpc.declare({ object: 'modemd', method: 'sms_list', params: ['arg', 'limit'], expect: {} });
var callOut    = rpc.declare({ object: 'modemd', method: 'sms_outbox', expect: {} });
var callSend   = rpc.declare({ object: 'modemd', method: 'sms_send', params: ['to', 'text'], expect: {} });
var callMark   = rpc.declare({ object: 'modemd', method: 'sms_mark', params: ['id'], expect: {} });
var callDelete = rpc.declare({ object: 'modemd', method: 'sms_delete', params: ['id'], expect: {} });
var callSync   = rpc.declare({ object: 'modemd', method: 'sms_sync', expect: {} });
var callStat   = rpc.declare({ object: 'modemd', method: 'status', expect: {} });
var callLog    = rpc.declare({ object: 'modemd', method: 'sms_ctrl_log', expect: {} });
var callClear  = rpc.declare({ object: 'modemd', method: 'sms_ctrl_clear', expect: {} });
var callTest   = rpc.declare({ object: 'modemd', method: 'sms_ctrl_test', params: ['sender', 'text'], expect: {} });

var CSS = [
	'.md-sms .md-tabs{display:flex;gap:4px;border-bottom:1px solid rgba(127,127,127,.28);margin:0 0 14px}',
	'.md-sms .md-tab{appearance:none;border:0;background:none;padding:8px 14px;cursor:pointer;font:inherit;font-weight:600;color:inherit;opacity:.6;border-bottom:2px solid transparent}',
	'.md-sms .md-tab:hover{opacity:.9}',
	'.md-sms .md-tab.on{opacity:1;border-bottom-color:#0e7490}',
	'.md-sms .md-note{border-left:3px solid #0e7490;padding:6px 12px;margin:0 0 14px;font-size:12px;opacity:.85}',
	'.md-sms .md-field{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-start;margin:0 0 10px}',
	'.md-sms .md-field>label{min-width:190px;padding-top:6px;font-weight:600;margin:0}',
	'.md-sms .md-field>div{flex:1;min-width:220px}',
	'.md-sms .md-hint{font-size:12px;opacity:.7;margin-top:4px}',
	'.md-sms .md-scroll{max-height:360px;overflow:auto;scrollbar-width:thin;scrollbar-color:#0e7490 rgba(127,127,127,.14)}',
	'.md-sms .md-scroll>table{margin:0}',
	'.md-sms .md-scroll::-webkit-scrollbar{width:10px;height:10px}',
	'.md-sms .md-scroll::-webkit-scrollbar-track{background:rgba(127,127,127,.14)}',
	'.md-sms .md-scroll::-webkit-scrollbar-thumb{background:#0e7490;border:2px solid transparent;background-clip:padding-box;border-radius:6px}',
	'.md-sms .md-scroll::-webkit-scrollbar-thumb:hover{background:#0891b2;background-clip:padding-box}',
	'.md-sms .md-unread>td{font-weight:700}',
	'.md-sms .md-text{white-space:pre-wrap;word-break:break-word;max-width:420px}',
	'.md-sms .md-tag{display:inline-block;padding:1px 8px;border-radius:9px;font-size:11px;font-weight:600}',
	'.md-sms .md-tag.ok{background:rgba(46,125,50,.16);color:#2e7d32}',
	'.md-sms .md-tag.warn{background:rgba(180,83,9,.16);color:#b45309}',
	'.md-sms .md-tag.bad{background:rgba(185,28,28,.16);color:#b91c1c}',
	'.md-sms pre{margin:0;padding:10px 12px;white-space:pre-wrap;word-break:break-word;font-family:monospace;font-size:12px;background:rgba(127,127,127,.08);border-radius:4px;min-height:40px}',
	'.md-sms .md-muted{opacity:.65;font-size:12px;margin:0 0 10px}',
	'.md-sms .md-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px;margin:0 0 10px}',
	'.md-sms .md-grid label{display:block;font-weight:600;font-size:12px;margin:0 0 4px}',
	'.md-sms .md-grid input,.md-sms .md-grid select{width:100%;box-sizing:border-box}'
].join('');

var COMMANDS = [
	{ c: 'help',                 a: '? · help · помощь',            r: true,  d: _('List every supported command.') },
	{ c: 'ping',                 a: 'ping · пинг',                  r: true,  d: _('Liveness check with current state and uptime.') },
	{ c: 'status',               a: 'status · статус',              r: true,  d: _('State, SIM, operator, signal, addresses and uptime.') },
	{ c: 'signal',               a: 'signal · sig · сигнал',        r: true,  d: _('RSRP, RSRQ, SINR, CSQ and operator.') },
	{ c: 'ip',                   a: 'ip · addr · адрес',            r: true,  d: _('Interface address and the address assigned by the operator.') },
	{ c: 'traffic',              a: 'traffic · трафик',             r: true,  d: _('Received and transmitted totals plus session uptime.') },
	{ c: 'sim',                  a: 'sim · sims · сим',             r: true,  d: _('List slots with active marker, priority and card presence.') },
	{ c: 'cfg?',                 a: 'cfg? · cfg show · конфиг?',    r: true,  d: _('Dump the stored profile of every slot (secrets masked).') },
	{ c: 'cfg <slot> <apn> [user] [pass] [pin]',
	  a: 'cfg 1 internet.mts.ru mts mts 1234',                      r: false, d: _('Positional shorthand. Trailing fields may be omitted; use - to skip one.') },
	{ c: 'cfg <slot> key=value …',
	  a: 'cfg 1 apn=… user=… pass=… pin=… auth=pap',                r: false, d: _('Named fields. Only the listed fields are changed, the rest is kept.') },
	{ c: 'cfg 1 … 2 …',
	  a: 'cfg 1 apn=a user=u 2 apn=b user=v',                       r: false, d: _('Both slots in a single message. A slot token starts a new block.') },
	{ c: 'cfg both apn=…',       a: 'cfg both apn=internet',        r: false, d: _('Apply the same fields to every slot.') },
	{ c: 'sim <n|id|name>',      a: 'sim 2 · sim sim2 · сим 2',     r: false, d: _('Switch the active SIM. The link drops for about 30 seconds.') },
	{ c: 'redial',               a: 'redial · reconnect',           r: false, d: _('Tear down the data call and dial again on the same SIM.') },
	{ c: 'reset',                a: 'reset · сброс',                r: false, d: _('Power-cycle the module and run the full bring-up sequence.') },
	{ c: 'reboot',               a: 'reboot · перезагрузка',        r: false, d: _('Reboot the router three seconds after the reply is sent.') }
];

var FIELDS = [
	['apn',      _('APN'),                 'apn=…',                 _('Letters, digits, dot, underscore, hyphen.')],
	['user',     _('User name'),           'user=… login=… u=…',    _('Aliases: user, login, username, u.')],
	['pass',     _('Password'),            'pass=… password=… p=…', _('Wrap in double quotes if it contains spaces.')],
	['pin',      _('SIM PIN'),             'pin=1234',              _('4–8 digits. Three wrong attempts lock the card.')],
	['auth',     _('Authentication'),      'auth=none|pap|chap',    _('Set automatically to PAP when a user or password is given.')],
	['prio',     _('Priority'),            'prio=10 priority=10',   _('Lower value wins.')],
	['metric',   _('Route metric'),        'metric=10',             _('Installed on the default route.')],
	['rat',      _('Radio technology'),    'rat=auto|lte|wcdma|gsm',_('Translated to the modem specific command by the driver.')],
	['oper',     _('Operator lock'),       'oper=25001 plmn=25001', _('Numeric PLMN. Empty means automatic selection.')],
	['name',     _('Display name'),        'name=MTS',              _('Shown in the interface and in replies.')],
	['iptype',   _('PDP type'),            'iptype=IP|IPV6|IPV4V6', _('Protocol of the data connection.')],
	['cid',      _('PDP context ID'),      'cid=1',                 _('Context number used for the data call.')],
	['enable',   _('Enabled'),             'enable=1 en=1',         _('Set automatically when an APN is written.') ]
];

function el(tag, attrs, kids, on) {
	var n = E(tag, attrs || {}, kids == null ? [] : kids);
	if (on) for (var k in on) n.addEventListener(k, on[k]);
	return n;
}

function parts(text) {
	var n = Array.from(String(text || '')).length;
	return { chars: n, parts: n === 0 ? 0 : (n <= 70 ? 1 : Math.ceil(n / 67)) };
}

function quote(v) {
	return /\s/.test(v) ? '"' + v.replace(/"/g, '') + '"' : v;
}

return view.extend({
	load: function () {
		return Promise.all([
			uci.load('modemd'),
			callStat().catch(function () { return {}; })
		]);
	},

	render: function (data) {
		var self = this;
		this.stat = (data && data[1]) || {};
		this.msgRows = {};

		var root = el('div', { 'class': 'md-sms' });
		root.appendChild(E('style', {}, CSS));
		root.appendChild(E('h2', {}, _('SMS')));

		this.ready = el('div', { 'class': 'alert-message warning', 'hidden': true },
			_('The SMS subsystem is not ready yet. Wait for the modem to reach the online state.'));
		root.appendChild(this.ready);

		var tabs = el('div', { 'class': 'md-tabs' });
		this.tabBtn = {};
		[['msg', _('Messages')], ['cmd', _('Remote commands')]].forEach(function (t) {
			var b = el('button', { 'class': 'md-tab', 'type': 'button' }, t[1]);
			b.addEventListener('click', function () { self.showTab(t[0]); });
			self.tabBtn[t[0]] = b;
			tabs.appendChild(b);
		});
		root.appendChild(tabs);

		this.panes = { msg: this.buildMessages(), cmd: this.buildCommands() };
		root.appendChild(this.panes.msg);
		root.appendChild(this.panes.cmd);
		this.showTab('msg');

		var lostAt = 0;
		this.tick = function () {
			if (!root.isConnected) {
				if (!lostAt) lostAt = Date.now();
				else if (Date.now() - lostAt > 20000) poll.remove(self.tick);
				return Promise.resolve();
			}
			lostAt = 0;
			return self.tab === 'msg' ? self.refreshMessages() : self.refreshLog();
		};
		poll.add(this.tick, 5);
		this.refreshMessages();

		return root;
	},

	showTab: function (t) {
		this.tab = t;
		for (var k in this.tabBtn)
			this.tabBtn[k].className = 'md-tab' + (k === t ? ' on' : '');
		this.panes.msg.style.display = (t === 'msg') ? '' : 'none';
		this.panes.cmd.style.display = (t === 'cmd') ? '' : 'none';
		if (t === 'cmd') this.refreshLog();
	},

	/* ---------------------------------------------------------- messages */

	buildMessages: function () {
		var self = this;
		var pane = el('div');

		pane.appendChild(el('div', { 'class': 'md-note' },
			_('Incoming SMS are only received on the active SIM. Messages sent to the other slot are delivered by the operator once it becomes active.')));

		pane.appendChild(E('h3', {}, _('Compose')));

		this.to = el('input', { 'class': 'cbi-input-text', 'type': 'text', 'placeholder': '+79161234567' });
		this.txt = el('textarea', { 'class': 'cbi-input-textarea', 'rows': 4 });
		this.count = el('div', { 'class': 'md-hint' }, _('0 characters · 0 parts'));
		this.txt.addEventListener('input', function () {
			var p = parts(self.txt.value);
			self.count.textContent = _('%d characters · %d parts').format(p.chars, p.parts);
		});

		pane.appendChild(el('div', { 'class': 'md-field' }, [
			E('label', {}, _('Recipient')), el('div', {}, this.to)
		]));
		pane.appendChild(el('div', { 'class': 'md-field' }, [
			E('label', {}, _('Message text')),
			el('div', {}, [this.txt, this.count,
				el('div', { 'class': 'md-hint' }, _('Cyrillic is supported: messages are always sent as UCS2.'))])
		]));

		var sendBtn = el('button', { 'class': 'btn cbi-button-positive', 'type': 'button' }, _('Send'));
		sendBtn.addEventListener('click', function () {
			var to = self.to.value.trim(), text = self.txt.value;
			if (!to || !text.trim()) {
				ui.addNotification(null, E('p', {}, _('Enter a recipient and a message text.')), 'warning');
				return;
			}
			sendBtn.disabled = true;
			return callSend(to, text).then(function (r) {
				if (r && r.queued) {
					ui.addNotification(null, E('p', {}, _('Queued for sending.')), 'info');
					self.txt.value = '';
					self.count.textContent = _('0 characters · 0 parts');
				} else {
					ui.addNotification(null, E('p', {}, _('Send failed: ') + JSON.stringify(r)), 'danger');
				}
				return self.refreshMessages();
			}).catch(function (e) {
				ui.addNotification(null, E('p', {}, _('Send failed: ') + e), 'danger');
			}).then(function () { sendBtn.disabled = false; });
		});

		var syncBtn = el('button', { 'class': 'btn cbi-button', 'type': 'button' }, _('Sync with modem'));
		syncBtn.addEventListener('click', function () {
			syncBtn.disabled = true;
			return callSync().then(function () {
				return new Promise(function (res) { window.setTimeout(res, 1500); });
			}).then(function () {
				return self.refreshMessages();
			}).then(function () {
				ui.addNotification(null, E('p', {}, _('Modem storage imported.')), 'info');
			}).catch(function (e) {
				ui.addNotification(null, E('p', {}, _('Sync failed: ') + e), 'danger');
			}).then(function () { syncBtn.disabled = false; });
		});

		pane.appendChild(el('div', { 'class': 'cbi-page-actions' }, [sendBtn, ' ', syncBtn]));

		pane.appendChild(E('h3', {}, _('Outbox')));
		this.outEmpty = el('p', { 'class': 'md-muted' }, _('Nothing is being sent.'));
		this.outBody = el('tbody');
		this.outTable = el('table', { 'class': 'table', 'hidden': true }, [
			el('thead', {}, el('tr', { 'class': 'tr table-titles' }, [
				E('th', { 'class': 'th' }, _('Recipient')),
				E('th', { 'class': 'th' }, _('State')),
				E('th', { 'class': 'th' }, _('Parts')),
				E('th', { 'class': 'th' }, _('Error'))
			])),
			this.outBody
		]);
		pane.appendChild(this.outEmpty);
		pane.appendChild(this.outTable);

		pane.appendChild(E('h3', {}, _('Messages')));

		this.filter = el('select', { 'class': 'cbi-input-select', 'style': 'width:auto' });
		[['all', _('All')], ['in', _('Inbox')], ['out', _('Sent')], ['unread', _('Unread')]]
			.forEach(function (o) { self.filter.appendChild(el('option', { value: o[0] }, o[1])); });
		this.filter.addEventListener('change', function () { self.refreshMessages(); });

		var refBtn = el('button', { 'class': 'btn cbi-button', 'type': 'button' }, _('Refresh'));
		refBtn.addEventListener('click', function () { self.refreshMessages(); });

		pane.appendChild(el('div', { 'class': 'md-field' }, [
			E('label', {}, _('Show')),
			el('div', { 'style': 'display:flex;gap:8px;align-items:center' }, [this.filter, refBtn])
		]));

		this.msgBody = el('tbody');
		this.msgEmpty = el('tr', { 'class': 'tr' },
			el('td', { 'class': 'td', 'colspan': 5 }, _('No messages.')));
		this.msgBody.appendChild(this.msgEmpty);

		pane.appendChild(el('div', { 'class': 'md-scroll' }, el('table', { 'class': 'table' }, [
			el('thead', {}, el('tr', { 'class': 'tr table-titles' }, [
				E('th', { 'class': 'th' }, _('Time')),
				E('th', { 'class': 'th' }, _('From / To')),
				E('th', { 'class': 'th' }, _('Text')),
				E('th', { 'class': 'th' }, _('SIM')),
				E('th', { 'class': 'th' }, _('Action'))
			])),
			this.msgBody
		])));

		return pane;
	},

	refreshMessages: function () {
		var self = this;
		return Promise.all([
			callList(this.filter ? this.filter.value : 'all', 60).catch(function () { return { messages: [] }; }),
			callOut().catch(function () { return { jobs: [] }; }),
			callStat().catch(function () { return {}; })
		]).then(function (r) {
			var st = r[2] || {};
			if (st.state && st.sms_ready === 0) self.ready.removeAttribute('hidden');
			else self.ready.setAttribute('hidden', 'true');
			self.paintOutbox((r[1] && r[1].jobs) || []);
			self.paintMessages((r[0] && r[0].messages) || []);
		});
	},

	paintOutbox: function (jobs) {
		var body = this.outBody;
		while (body.firstChild) body.removeChild(body.firstChild);
		if (!jobs.length) {
			this.outTable.setAttribute('hidden', 'true');
			this.outEmpty.removeAttribute('hidden');
			return;
		}
		this.outEmpty.setAttribute('hidden', 'true');
		this.outTable.removeAttribute('hidden');
		jobs.slice().reverse().forEach(function (j) {
			var tone = j.state === 'sent' ? 'ok' : j.state === 'failed' ? 'bad' : 'warn';
			var label = j.state === 'sent' ? _('sent') : j.state === 'failed' ? _('failed')
				: j.state === 'sending' ? _('sending') : _('queued');
			body.appendChild(el('tr', { 'class': 'tr' }, [
				el('td', { 'class': 'td', 'width': '24%' }, j.to || '—'),
				el('td', { 'class': 'td', 'width': '16%' }, el('span', { 'class': 'md-tag ' + tone }, label)),
				el('td', { 'class': 'td', 'width': '12%' }, (j.done || 0) + ' / ' + (j.parts || 1)),
				el('td', { 'class': 'td' }, j.error || '—')
			]));
		});
	},

	paintMessages: function (list) {
		var self = this, seen = {};
		if (!list.length) {
			if (!this.msgEmpty.parentNode) this.msgBody.appendChild(this.msgEmpty);
		} else if (this.msgEmpty.parentNode) {
			this.msgBody.removeChild(this.msgEmpty);
		}

		list.forEach(function (m) {
			var id = String(m.id);
			seen[id] = true;
			var row = self.msgRows[id];
			if (!row) {
				var ts = el('td', { 'class': 'td', 'width': '17%' });
				var peer = el('td', { 'class': 'td', 'width': '18%' });
				var text = el('td', { 'class': 'td md-text' });
				var sim = el('td', { 'class': 'td', 'width': '10%' });
				var act = el('td', { 'class': 'td', 'width': '19%' });

				var reply = el('button', { 'class': 'btn cbi-button', 'type': 'button' }, _('Reply'));
				reply.addEventListener('click', function () {
					self.to.value = row.peerRaw || '';
					self.showTab('msg');
					self.txt.focus();
					if (row.unread) callMark(m.id).then(function () { return self.refreshMessages(); });
				});
				var del = el('button', { 'class': 'btn cbi-button-negative', 'type': 'button' }, _('Delete'));
				del.addEventListener('click', function () {
					ui.showModal(_('Delete message'), [
						E('p', {}, _('Delete this message from the local store?')),
						el('div', { 'class': 'right' }, [
							el('button', { 'class': 'btn', 'type': 'button' }, _('Cancel'), null, { click: ui.hideModal }),
							' ',
							el('button', { 'class': 'btn cbi-button-negative', 'type': 'button' }, _('Delete'), null, {
								click: function () {
									ui.hideModal();
									return callDelete(m.id).then(function () {
										return self.refreshMessages();
									}).catch(function (e) {
										ui.addNotification(null, E('p', {}, _('Delete failed: ') + e), 'danger');
									});
								}
							})
						])
					]);
				});
				dom.content(act, [reply, ' ', del]);
				row = {
					tr: el('tr', { 'class': 'tr' }, [ts, peer, text, sim, act]),
					ts: ts, peer: peer, text: text, sim: sim, unread: null, peerRaw: ''
				};
				self.msgRows[id] = row;
				self.msgBody.appendChild(row.tr);
			}
			row.peerRaw = m.peer || '';
			row.ts.textContent = m.ts || '—';
			row.peer.textContent = (m.dir === 'out' ? '→ ' : '← ') + (m.peer || '—');
			row.text.textContent = m.text || '';
			row.sim.textContent = m.sim || '—';
			var unread = !m.read && m.dir !== 'out';
			if (row.unread !== unread) {
				row.unread = unread;
				row.tr.className = unread ? 'tr md-unread' : 'tr';
			}
		});

		Object.keys(this.msgRows).forEach(function (id) {
			if (!seen[id] && self.msgRows[id].tr.parentNode) {
				self.msgBody.removeChild(self.msgRows[id].tr);
				delete self.msgRows[id];
			}
		});
	},

	/* ---------------------------------------------------------- commands */

	buildCommands: function () {
		var self = this;
		var pane = el('div');
		var g = uci.get('modemd', 'globals') || {};

		pane.appendChild(el('div', { 'class': 'md-note' },
			_('Send a command as a plain SMS to the active SIM. Read-only commands work immediately; control commands require the sender in the allow list, or a command PIN when the allow list is empty.')));

		pane.appendChild(E('h3', {}, _('Settings')));

		this.cEnable = el('input', { 'type': 'checkbox' });
		this.cEnable.checked = (g.sms_ctrl_enable == null) ? true : (g.sms_ctrl_enable === '1');
		this.cReply = el('input', { 'type': 'checkbox' });
		this.cReply.checked = (g.sms_ctrl_reply == null) ? true : (g.sms_ctrl_reply === '1');
		this.cBoot = el('input', { 'type': 'checkbox' });
		this.cBoot.checked = (g.sms_ctrl_bootstrap == null) ? true : (g.sms_ctrl_bootstrap === '1');

		this.cLang = el('select', { 'class': 'cbi-input-select', 'style': 'width:auto' });
		[['en', 'English'], ['ru', 'Русский']].forEach(function (o) {
			var op = el('option', { value: o[0] }, o[1]);
			if ((g.sms_ctrl_lang || 'en') === o[0]) op.selected = true;
			self.cLang.appendChild(op);
		});

		this.cPrefix = el('input', { 'class': 'cbi-input-text', 'type': 'text', 'placeholder': 'router' });
		this.cPrefix.value = g.sms_ctrl_prefix || '';
		this.cPin = el('input', { 'class': 'cbi-input-text', 'type': 'text', 'placeholder': '1234' });
		this.cPin.value = g.sms_ctrl_pin || '';

		var allow = g.sms_ctrl_allow;
		if (allow && !Array.isArray(allow)) allow = [allow];
		this.cAllow = el('textarea', {
			'class': 'cbi-input-textarea', 'rows': 4,
			'placeholder': '+79161234567\n+79031234567'
		});
		this.cAllow.value = (allow || []).filter(function (x) { return !!x; }).join('\n');

		function field(label, node, hint) {
			return el('div', { 'class': 'md-field' }, [
				E('label', {}, label),
				el('div', {}, hint ? [node, el('div', { 'class': 'md-hint' }, hint)] : node)
			]);
		}

		pane.appendChild(field(_('Enable remote commands'), this.cEnable));
		pane.appendChild(field(_('Reply to the sender'), this.cReply));
		pane.appendChild(field(_('Reply language'), this.cLang));
		pane.appendChild(field(_('Allow setup while unconfigured'), this.cBoot,
			_('Lets anyone bring the device online with a single cfg message while no SIM has an APN. The window closes by itself as soon as an APN is stored.')));
		pane.appendChild(field(_('Required prefix'), this.cPrefix,
			_('When set, messages must start with this word. Anything else is ignored silently.')));
		pane.appendChild(field(_('Command PIN'), this.cPin,
			_('When set, the PIN must precede the command, for example: 1234 status')));
		pane.appendChild(field(_('Allowed senders'), this.cAllow,
			_('One number per line. Compared by the last ten digits, so +7 and 8 forms match. Leave empty to allow read-only commands from anyone.')));

		var saveBtn = el('button', { 'class': 'btn cbi-button-positive', 'type': 'button' }, _('Save & Apply'));
		saveBtn.addEventListener('click', function () {
			uci.set('modemd', 'globals', 'sms_ctrl_enable', self.cEnable.checked ? '1' : '0');
			uci.set('modemd', 'globals', 'sms_ctrl_reply', self.cReply.checked ? '1' : '0');
			uci.set('modemd', 'globals', 'sms_ctrl_bootstrap', self.cBoot.checked ? '1' : '0');
			uci.set('modemd', 'globals', 'sms_ctrl_lang', self.cLang.value);
			uci.set('modemd', 'globals', 'sms_ctrl_prefix', self.cPrefix.value.trim());
			uci.set('modemd', 'globals', 'sms_ctrl_pin', self.cPin.value.trim());
			uci.set('modemd', 'globals', 'sms_handler', '/usr/libexec/modemd/sms-commands');

			var list = self.cAllow.value.split(/[\r\n,;]+/)
				.map(function (s) { return s.trim(); })
				.filter(function (s) { return s.length > 0; });
			if (list.length) uci.set('modemd', 'globals', 'sms_ctrl_allow', list);
			else uci.unset('modemd', 'globals', 'sms_ctrl_allow');

			saveBtn.disabled = true;
			return uci.save()
				.then(L.bind(ui.changes.apply, ui.changes))
				.then(function () {
					ui.addNotification(null, E('p', {}, _('Remote command settings applied.')), 'info');
				})
				.catch(function (e) {
					ui.addNotification(null, E('p', {}, _('Apply failed: ') + e), 'danger');
				})
				.then(function () { saveBtn.disabled = false; });
		});
		pane.appendChild(el('div', { 'class': 'cbi-page-actions' }, saveBtn));

		/* ---- one-message setup builder ---- */

		pane.appendChild(E('h3', {}, _('Setup message builder')));
		pane.appendChild(el('p', { 'class': 'md-muted' },
			_('Builds a single message that configures one or both slots and brings the device online. Empty fields are omitted, so the stored values are kept.')));

		var sims = uci.sections('modemd', 'sim');
		if (!sims.length) sims = [{ '.name': 'sim1' }, { '.name': 'sim2' }];

		this.build = [];
		sims.forEach(function (s, i) {
			var sid = s['.name'];
			var box = el('div', { 'style': 'margin:0 0 14px' });
			var use = el('input', { 'type': 'checkbox' });
			use.checked = (i === 0);
			box.appendChild(el('label', { 'style': 'font-weight:600;display:block;margin:0 0 6px' },
				[use, ' ' + (_('Slot %s').format(sid.replace(/^sim/, '')) + ' — ' + (s.name || sid))]));

			var grid = el('div', { 'class': 'md-grid' });
			var f = {};
			[['apn', _('APN'), s.apn || ''],
			 ['user', _('User name'), s.username || ''],
			 ['pass', _('Password'), ''],
			 ['pin', _('SIM PIN'), '']].forEach(function (d) {
				f[d[0]] = el('input', { 'class': 'cbi-input-text', 'type': 'text', 'value': d[2] });
				grid.appendChild(el('div', {}, [el('label', {}, d[1]), f[d[0]]]));
			});
			f.auth = el('select', { 'class': 'cbi-input-select' });
			[['', _('Automatic')], ['none', 'none'], ['pap', 'PAP'], ['chap', 'CHAP']]
				.forEach(function (o) { f.auth.appendChild(el('option', { value: o[0] }, o[1])); });
			grid.appendChild(el('div', {}, [el('label', {}, _('Authentication')), f.auth]));

			box.appendChild(grid);
			pane.appendChild(box);
			self.build.push({ sid: sid, use: use, f: f });
		});

		this.bOut = el('pre', {}, '—');
		var bGen = el('button', { 'class': 'btn cbi-button', 'type': 'button' }, _('Generate'));
		var bCopy = el('button', { 'class': 'btn cbi-button', 'type': 'button' }, _('Copy'));

		function generate() {
			var out = 'cfg';
			self.build.forEach(function (b) {
				if (!b.use.checked) return;
				var seg = '';
				['apn', 'user', 'pass', 'pin'].forEach(function (k) {
					var v = b.f[k].value.trim();
					if (v) seg += ' ' + k + '=' + quote(v);
				});
				if (b.f.auth.value) seg += ' auth=' + b.f.auth.value;
				if (seg) out += ' ' + b.sid.replace(/^sim/, '') + seg;
			});
			var p = parts(out);
			self.bOut.textContent = (out === 'cfg')
				? _('Fill at least one field.')
				: out + '\n\n' + _('%d characters · %d parts').format(p.chars, p.parts);
			return out;
		}

		bGen.addEventListener('click', generate);
		bCopy.addEventListener('click', function () {
			var text = generate();
			if (text === 'cfg') return;
			function fb() {
				var ta = el('textarea', { 'style': 'position:fixed;left:-9999px;top:0' });
				ta.value = text; document.body.appendChild(ta); ta.select();
				try { document.execCommand('copy'); ui.addNotification(null, E('p', {}, _('Copied.')), 'info'); }
				catch (e) { ui.addNotification(null, E('p', {}, _('Copy failed.')), 'danger'); }
				document.body.removeChild(ta);
			}
			if (navigator.clipboard && navigator.clipboard.writeText)
				navigator.clipboard.writeText(text).then(function () {
					ui.addNotification(null, E('p', {}, _('Copied.')), 'info');
				}, fb);
			else fb();
		});

		pane.appendChild(el('div', { 'class': 'cbi-page-actions' }, [bGen, ' ', bCopy]));
		pane.appendChild(this.bOut);
		pane.appendChild(el('p', { 'class': 'md-hint' },
			_('Send this text from your phone to the SIM installed in the device. The reply is sent before the modem reconnects.')));

		/* ---- test console ---- */

		pane.appendChild(E('h3', {}, _('Try a command')));
		pane.appendChild(el('p', { 'class': 'md-muted' },
			_('Runs the command handler locally: no SMS is sent and no configuration is written. The allow list, prefix and PIN are enforced exactly as for a real message.')));

		this.tSender = el('input', { 'class': 'cbi-input-text', 'type': 'text', 'value': '+70000000000' });
		this.tCmd = el('input', { 'class': 'cbi-input-text', 'type': 'text', 'value': 'cfg?' });
		this.tOut = el('pre', {}, '—');

		pane.appendChild(field(_('Sender'), this.tSender));
		pane.appendChild(field(_('Command'), this.tCmd));

		var runBtn = el('button', { 'class': 'btn cbi-button', 'type': 'button' }, _('Run'));
		runBtn.addEventListener('click', function () {
			var s = self.tSender.value.trim(), c = self.tCmd.value.trim();
			if (!c) {
				ui.addNotification(null, E('p', {}, _('Enter a command to run.')), 'warning');
				return;
			}
			runBtn.disabled = true;
			self.tOut.textContent = _('Running…');
			return callTest(s || '+70000000000', c).then(function (r) {
				self.tOut.textContent = (r && r.error) ? _('Error: ') + r.error
					: (r && r.reply && r.reply.trim()) ? r.reply.trim()
					: _('(no reply — command ignored)');
				return self.refreshLog();
			}).catch(function (e) {
				self.tOut.textContent = _('Error: ') + e;
			}).then(function () { runBtn.disabled = false; });
		});
		this.tCmd.addEventListener('keydown', function (ev) {
			if (ev.key === 'Enter') { ev.preventDefault(); runBtn.click(); }
		});
		pane.appendChild(el('div', { 'class': 'cbi-page-actions' }, runBtn));
		pane.appendChild(this.tOut);

		/* ---- reference ---- */

		pane.appendChild(E('h3', {}, _('Command reference')));
		var refBody = el('tbody');
		COMMANDS.forEach(function (c) {
			refBody.appendChild(el('tr', { 'class': 'tr' }, [
				el('td', { 'class': 'td', 'width': '26%' }, c.c),
				el('td', { 'class': 'td', 'width': '26%' }, c.a),
				el('td', { 'class': 'td', 'width': '10%' },
					el('span', { 'class': 'md-tag ' + (c.r ? 'ok' : 'warn') }, c.r ? _('read-only') : _('control'))),
				el('td', { 'class': 'td' }, c.d)
			]));
		});
		pane.appendChild(el('table', { 'class': 'table' }, [
			el('thead', {}, el('tr', { 'class': 'tr table-titles' }, [
				E('th', { 'class': 'th' }, _('Command')),
				E('th', { 'class': 'th' }, _('Accepted forms')),
				E('th', { 'class': 'th' }, _('Access')),
				E('th', { 'class': 'th' }, _('Effect'))
			])),
			refBody
		]));

		pane.appendChild(E('h3', {}, _('Setup fields')));
		var fBody = el('tbody');
		FIELDS.forEach(function (f) {
			fBody.appendChild(el('tr', { 'class': 'tr' }, [
				el('td', { 'class': 'td', 'width': '18%' }, f[1]),
				el('td', { 'class': 'td', 'width': '30%' }, f[2]),
				el('td', { 'class': 'td' }, f[3])
			]));
		});
		pane.appendChild(el('table', { 'class': 'table' }, [
			el('thead', {}, el('tr', { 'class': 'tr table-titles' }, [
				E('th', { 'class': 'th' }, _('Field')),
				E('th', { 'class': 'th' }, _('Keys')),
				E('th', { 'class': 'th' }, _('Notes'))
			])),
			fBody
		]));
		pane.appendChild(el('p', { 'class': 'md-hint' },
			_('Use - as a value to erase a stored field. Slot tokens: 1, 2, sim1, sim2, both. Without a slot token the first slot is used.')));

		/* ---- log ---- */

		pane.appendChild(E('h3', {}, _('Command log')));
		var logRef = el('button', { 'class': 'btn cbi-button', 'type': 'button' }, _('Refresh'));
		logRef.addEventListener('click', function () { self.refreshLog(); });
		var logClr = el('button', { 'class': 'btn cbi-button-negative', 'type': 'button' }, _('Clear log'));
		logClr.addEventListener('click', function () {
			return callClear().then(function () {
				return self.refreshLog();
			}).then(function () {
				ui.addNotification(null, E('p', {}, _('Command log cleared.')), 'info');
			}).catch(function (e) {
				ui.addNotification(null, E('p', {}, _('Clear failed: ') + e), 'danger');
			});
		});
		pane.appendChild(el('div', { 'class': 'cbi-page-actions' }, [logRef, ' ', logClr]));

		this.logBody = el('tbody');
		this.logEmpty = el('tr', { 'class': 'tr' },
			el('td', { 'class': 'td', 'colspan': 5 }, _('No commands have been processed yet.')));
		this.logBody.appendChild(this.logEmpty);
		pane.appendChild(el('div', { 'class': 'md-scroll' }, el('table', { 'class': 'table' }, [
			el('thead', {}, el('tr', { 'class': 'tr table-titles' }, [
				E('th', { 'class': 'th' }, _('Time')),
				E('th', { 'class': 'th' }, _('Sender')),
				E('th', { 'class': 'th' }, _('Command')),
				E('th', { 'class': 'th' }, _('Result')),
				E('th', { 'class': 'th' }, _('Reply'))
			])),
			this.logBody
		])));

		return pane;
	},

	refreshLog: function () {
		var self = this;
		if (!this.logBody) return Promise.resolve();
		return callLog().catch(function () { return { entries: [] }; }).then(function (r) {
			var list = (r && r.entries) || [];
			var body = self.logBody;
			while (body.firstChild) body.removeChild(body.firstChild);
			if (!list.length) { body.appendChild(self.logEmpty); return; }
			list.forEach(function (e) {
				body.appendChild(el('tr', { 'class': 'tr' }, [
					el('td', { 'class': 'td', 'width': '16%' }, e.ts || '—'),
					el('td', { 'class': 'td', 'width': '16%' },
						(e.from || '—') + (Number(e.dry) === 1 ? ' (' + _('test') + ')' : '')),
					el('td', { 'class': 'td md-text', 'width': '26%' }, e.command || '—'),
					el('td', { 'class': 'td', 'width': '12%' },
						el('span', { 'class': 'md-tag ' + (Number(e.ok) === 1 ? 'ok' : 'bad') },
							e.result || (Number(e.ok) === 1 ? 'ok' : 'error'))),
					el('td', { 'class': 'td md-text' }, e.reply || '—')
				]));
			});
		});
	}
});
