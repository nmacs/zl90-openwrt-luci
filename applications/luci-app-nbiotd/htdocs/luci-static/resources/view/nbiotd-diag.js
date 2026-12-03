'use strict';
'require view';
'require rpc';
'require ui';
'require poll';

var callAt   = rpc.declare({ object: 'nbiotd', method: 'at', params: [ 'cmd', 'timeout' ], expect: {} });
var callProb = rpc.declare({ object: 'nbiotd', method: 'probe', expect: {} });
var callRes  = rpc.declare({ object: 'nbiotd', method: 'probe_result', expect: {} });

return view.extend({
	render: function () {
		var out = E('pre', {
			'style': 'max-height:24em;overflow:auto;background:#111;color:#ddd;padding:.6em;font-size:12px'
		});
		var inp = E('input', {
			'class': 'cbi-input-text',
			'style': 'width:26em',
			'placeholder': 'AT+CLAC',
			'value': 'AT+CLAC'
		});
		var tmo = E('input', { 'class': 'cbi-input-text', 'style': 'width:6em', 'value': '8000' });
		var tbl = E('table', { 'class': 'table' });
		var hist = [];
		var probing = false;

		function push(s) {
			hist.push(s);
			if (hist.length > 400) hist.shift();
			out.textContent = hist.join('\n');
			out.scrollTop = out.scrollHeight;
		}

		function send() {
			var cmd = inp.value.trim();
			if (!cmd) return Promise.resolve();
			push('>> ' + cmd);
			return callAt({ cmd: cmd, timeout: parseInt(tmo.value, 10) || 5000 }).then(function (r) {
				(r.response || []).forEach(function (l) { push('<< ' + l); });
				push('== ' + (r.ok ? 'OK' : (r.result === -1 ? 'TIMEOUT' : 'ERROR')));
			}).catch(function (e) {
				push('!! ' + e);
			});
		}

		inp.addEventListener('keydown', function (ev) {
			if (ev.key === 'Enter') {
				ev.preventDefault();
				send();
			}
		});

		function preset(cmd) {
			return E('button', {
				'class': 'cbi-button cbi-button-neutral',
				'style': 'margin-right:.3em',
				'click': function () { inp.value = cmd; return send(); }
			}, cmd);
		}

		poll.add(function () {
			if (!probing) return Promise.resolve();
			return callRes().then(function (r) {
				while (tbl.firstChild) tbl.removeChild(tbl.firstChild);
				tbl.appendChild(E('tr', { 'class': 'tr cbi-rowstyle-1' }, [
					E('th', { 'class': 'th' }, _('Command')),
					E('th', { 'class': 'th' }, _('Result')),
					E('th', { 'class': 'th' }, _('Response'))
				]));
				(r.items || []).forEach(function (it) {
					tbl.appendChild(E('tr', { 'class': 'tr' }, [
						E('td', { 'class': 'td' }, it.cmd),
						E('td', { 'class': 'td', 'style': it.ok ? 'color:green' : 'color:#999' },
							it.ok ? 'OK' : '—'),
						E('td', { 'class': 'td', 'style': 'font-size:11px;word-break:break-all' },
							it.response || '')
					]));
				});
				if (!r.running) probing = false;
			});
		}, 2);

		return E('div', {}, [
			E('h2', {}, _('AT Diagnostics')),
			E('p', {}, _('Commands share the queue with bridge traffic. For a clean test, disable the service ' +
				'on the Settings page first — the modem port stays open for the console.')),
			E('p', {}, _('Start with AT+CLAC (list all supported commands). The probe uses test commands ' +
				'(AT+XXX=?) which only report syntax and do not open sockets.')),
			E('div', { 'style': 'margin:.5em 0' }, [
				inp, ' ', tmo, ' ',
				E('button', { 'class': 'cbi-button cbi-button-action', 'click': send }, _('Send')),
				' ',
				E('button', {
					'class': 'cbi-button cbi-button-apply',
					'click': function () {
						probing = true;
						push('== starting AT dialect probe');
						return callProb();
					}
				}, _('Probe command set'))
			]),
			E('div', { 'style': 'margin:.5em 0' }, [
				preset('AT'), preset('ATI'), preset('AT+CGMR'),
				preset('AT+CPIN?'), preset('AT+CEREG?'), preset('AT+CGPADDR=1')
			]),
			out,
			E('h3', {}, _('Probe Results')),
			tbl
		]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
