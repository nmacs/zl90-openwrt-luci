'use strict';
'require view';
'require rpc';
'require ui';
'require poll';

var callStatus = rpc.declare({ object: 'nbiotd', method: 'status', expect: {} });
var callReconn = rpc.declare({ object: 'nbiotd', method: 'reconnect', expect: {} });
var callReset  = rpc.declare({ object: 'nbiotd', method: 'reset', expect: {} });

function bytes(n) {
	n = n || 0;
	if (n < 1024) return n + ' B';
	if (n < 1048576) return (n / 1024).toFixed(1) + ' KiB';
	return (n / 1048576).toFixed(2) + ' MiB';
}

function row(k, v) {
	return E('tr', { 'class': 'tr' }, [
		E('td', { 'class': 'td left', 'width': '35%' }, k),
		E('td', { 'class': 'td left' }, v)
	]);
}

function rsrpPct(d) {
	if (!d) return 0;
	return Math.max(0, Math.min(100, Math.round((d + 120) * 100 / 50)));
}

return view.extend({
	render: function () {
		var tbl = E('table', { 'class': 'table' });
		var log = E('pre', {
			'style': 'max-height:22em;overflow:auto;background:#111;color:#ddd;padding:.6em;font-size:11px'
		});

		function btn(lbl, fn, msg) {
			return E('button', {
				'class': 'cbi-button cbi-button-action',
				'style': 'margin-right:.5em',
				'click': function () {
					return fn().then(function () {
						ui.addNotification(null, E('p', msg));
					});
				}
			}, lbl);
		}

		var root = E('div', {}, [
			E('h2', {}, _('NB-IoT Status')),
			E('div', { 'style': 'margin:.6em 0' }, [
				btn(_('Reconnect'), callReconn, _('Reconnect requested')),
				btn(_('Hardware reset'), callReset, _('GPIO reset requested')),
				E('a', { 'href': L.url('admin/network/nbiotd-diag'), 'class': 'cbi-button cbi-button-neutral' }, _('AT Diagnostics'))
			]),
			tbl,
			E('h3', {}, _('Service Log')),
			log
		]);

		poll.add(function () {
			return callStatus().then(function (s) {
				s = s || {};
				var mo = s.modem || {}, re = s.remote || {}, lo = s.local || {}, hw = s.hardware || {};
				var regMap = {
					0: _('not registered'), 1: _('registered (home)'), 2: _('searching'),
					3: _('denied'), 5: _('registered (roaming)')
				};
				var rows = [
					row(_('FSM state'), E('b', {}, s.state || '-')),
					row(_('Service'), s.enabled ? _('enabled') : _('disabled')),
					row(_('Service uptime'), (s.uptime || 0) + ' s'),
					row(_('Last error'), s.last_error || '—'),
					row(_('Reconnects'), String(s.reconnects || 0)),
					row(_('Modem'), (mo.model || '?') + ' / FW ' + (mo.firmware || '?')),
					row(_('IMEI / IMSI / ICCID'), [mo.imei, mo.imsi, mo.iccid].join(' / ')),
					row(_('Registration'), regMap[mo.registered] || String(mo.registered)),
					row(_('Module IP'), mo.ip || '—'),
					row(_('Signal RSRP / RSRQ'), (mo.rsrp || 0) + ' dBm / ' + (mo.rsrq || 0) + ' dB'),
					row(_('Signal level'), E('div', {
						'class': 'cbi-progressbar',
						'title': rsrpPct(mo.rsrp) + '%'
					}, E('div', { 'style': 'width:' + rsrpPct(mo.rsrp) + '%' }))),
					row(_('Remote server'), (re.host || '?') + ':' + (re.port || '?') + ' — ' +
						(re.connected ? _('connected') : _('not connected'))),
					row(_('Online for'), (s.online_for || 0) + ' s'),
					row(_('Sent / received'), bytes(re.tx_bytes) + ' / ' + bytes(re.rx_bytes)),
					row(_('Local endpoint'), lo.mode === 'serial'
						? (lo.device + ' @' + lo.baudrate + (lo.open ? ' (open)' : ' (closed)'))
						: (lo.listen + ':' + lo.port + ' — ' + _('client: ') + (lo.client || _('none')))),
					row(_('Buffers up/down'), (lo.buf_up || 0) + ' / ' + (lo.buf_down || 0) + ' B'),
					row(_('AT modes'), (hw.send_mode || '?') + ' / ' + (hw.recv_mode || '?'))
				];

				while (tbl.firstChild) tbl.removeChild(tbl.firstChild);
				rows.forEach(function (r) { tbl.appendChild(r); });
				log.textContent = (s.log || []).join('\n');
				log.scrollTop = log.scrollHeight;
			});
		}, 3);

		return root;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
