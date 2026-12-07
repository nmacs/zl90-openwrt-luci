'use strict';
'require view';
'require form';
'require uci';
'require rpc';
'require ui';

var callInitList = rpc.declare({
	object: 'luci',
	method: 'getInitList',
	params: [ 'name' ],
	expect: { '': {} }
});

var callInitAction = rpc.declare({
	object: 'luci',
	method: 'setInitAction',
	params: [ 'name', 'action' ],
	expect: { result: false }
});

var rangeRe = /^[0-9]+(?:\s*-\s*[0-9]+)?(?:\s*,\s*[0-9]+(?:\s*-\s*[0-9]+)?)*$/;

return view.extend({
	load: function() {
		return Promise.all([
			uci.load('openmmg'),
			callInitList('openmmg')
		]);
	},

	render: function(data) {
		var initInfo = (data[1] && data[1].openmmg) || {};
		var self = this, m, s, o;

		/* демон ждёт ровно одну секцию mqtt */
		if (!uci.sections('openmmg', 'mqtt').length)
			uci.add('openmmg', 'mqtt');

		m = new form.Map('openmmg', _('Open Modbus Gateway'),
			_('MQTT to Modbus TCP/RTU gateway. A request must match an access rule before it reaches a device.'));

		/* ---------- MQTT ---------- */
		s = m.section(form.TypedSection, 'mqtt', _('MQTT broker'));
		s.anonymous = true;
		s.addremove = false;
		s.tab('general', _('General'));
		s.tab('auth', _('Authentication'));
		s.tab('tls', _('TLS'));
		s.tab('advanced', _('Advanced'));

		o = s.taboption('general', form.Value, 'host', _('Broker host'));
		o.datatype = 'host';
		o.rmempty = false;
		o.placeholder = '127.0.0.1';

		o = s.taboption('general', form.Value, 'port', _('Broker port'));
		o.datatype = 'port';
		o.rmempty = false;
		o.placeholder = '1883';

		o = s.taboption('general', form.Value, 'request_topic', _('Request topic'),
			_('Topic the gateway listens on. Wildcards (+, #) are allowed.'));
		o.rmempty = false;
		o.placeholder = 'request';

		o = s.taboption('general', form.Value, 'response_topic', _('Response topic'),
			_('Topic for replies. Must not overlap the request topic.'));
		o.rmempty = false;
		o.placeholder = 'response';
		o.validate = function(section_id, value) {
			var opt = this.map.lookupOption('request_topic', section_id);
			var rt = opt ? opt[0].formvalue(section_id) : null;
			if (value && rt && value === rt)
				return _('Request and response topics must differ');
			return true;
		};

		o = s.taboption('auth', form.Value, 'username', _('Username'));
		o.rmempty = true;

		o = s.taboption('auth', form.Value, 'password', _('Password'),
			_('Avoid quote characters in the password: the gateway config parser is strict.'));
		o.password = true;
		o.rmempty = true;

		o = s.taboption('auth', form.Value, 'client_id', _('Client ID'),
			_('Empty = auto-generated openmmg_client_<pid>.'));
		o.rmempty = true;

		o = s.taboption('tls', form.Value, 'ca_cert_path', _('CA certificate (PEM)'),
			_('Setting this path enables TLS for the broker connection.'));
		o.placeholder = '/etc/openmmg/ca.crt';
		o.rmempty = true;

		o = s.taboption('tls', form.Value, 'cert_path', _('Client certificate'),
			_('Optional; must be set together with the client key and a CA certificate.'));
		o.placeholder = '/etc/openmmg/client.crt';
		o.rmempty = true;

		o = s.taboption('tls', form.Value, 'key_path', _('Client key'));
		o.placeholder = '/etc/openmmg/client.key';
		o.rmempty = true;

		o = s.taboption('tls', form.ListValue, 'tls_version', _('TLS version'));
		o.value('', _('Default (tlsv1.2)'));
		o.value('tlsv1.2', 'TLS v1.2');
		o.rmempty = true;

		o = s.taboption('tls', form.Flag, 'verify_ca_cert', _('Verify broker certificate'),
			_('Disable only for debugging.'));
		o.enabled = '1'; o.disabled = '0';
		o.default = o.enabled;

		o = s.taboption('advanced', form.ListValue, 'qos', _('QoS'));
		[ '0', '1', '2' ].forEach(function(v) { o.value(v); });
		o.default = '0';

		o = s.taboption('advanced', form.Flag, 'retain', _('Retain replies'));
		o.enabled = '1'; o.disabled = '0';
		o.default = o.disabled;

		o = s.taboption('advanced', form.Flag, 'clean_session', _('Clean session'));
		o.enabled = '1'; o.disabled = '0';
		o.default = o.enabled;

		o = s.taboption('advanced', form.ListValue, 'mqtt_protocol', _('Protocol version'));
		o.value('', _('Default (3.1.1)'));
		o.value('3.1', 'MQTT 3.1');
		o.value('3.1.1', 'MQTT 3.1.1');
		o.value('5', 'MQTT 5');
		o.rmempty = true;

		o = s.taboption('advanced', form.Value, 'keepalive', _('Keepalive, s'));
		o.datatype = 'range(1,65535)';
		o.placeholder = '60';

		o = s.taboption('advanced', form.Value, 'reconnect_delay', _('Reconnect delay, s'));
		o.datatype = 'range(1,65535)';
		o.placeholder = '5';

		o = s.taboption('advanced', form.Value, 'max_inflight_requests', _('Max. concurrent requests'));
		o.datatype = 'range(1,65535)';
		o.placeholder = '20';

		/* ---------- Serial gateways (RTU) ---------- */
		s = m.section(form.GridSection, 'serial_gateway', _('Serial gateways (Modbus RTU)'),
			_('Serial ports referenced by rules via their ID. Line settings always come from this configuration, never from MQTT.'));
		s.anonymous = true;
		s.addremove = true;
		s.sortable = true;
		s.addbtntitle = _('Add serial port');

		o = s.option(form.Value, 'id', _('ID'));
		o.rmempty = false;
		o.datatype = 'uciname';
		o.validate = function(section_id, value) {
			if (!value)
				return _('ID must not be empty');
			var list = uci.sections('openmmg', 'serial_gateway');
			for (var i = 0; i < list.length; i++)
				if (list[i]['.name'] !== section_id && list[i].id === value)
					return _('ID must be unique');
			return true;
		};

		o = s.option(form.Value, 'device', _('Device'));
		o.rmempty = false;
		o.placeholder = '/dev/ttyUSB0';

		o = s.option(form.ListValue, 'baudrate', _('Baud rate'));
		[ '1200','2400','4800','9600','19200','38400','57600','115200' ].forEach(function(b) { o.value(b); });
		o.default = '9600';
		o.modalonly = true;

		o = s.option(form.ListValue, 'parity', _('Parity'));
		o.value('none', _('None'));
		o.value('even', _('Even'));
		o.value('odd', _('Odd'));
		o.default = 'none';
		o.modalonly = true;

		o = s.option(form.ListValue, 'data_bits', _('Data bits'));
		[ '5','6','7','8' ].forEach(function(b) { o.value(b); });
		o.default = '8';
		o.modalonly = true;

		o = s.option(form.ListValue, 'stop_bits', _('Stop bits'));
		o.value('1'); o.value('2');
		o.default = '1';
		o.modalonly = true;

		o = s.option(form.Value, 'slave_id', _('Fixed slave ID'),
			_('1-247 overrides the slave ID from requests. Empty or 0 = use the requested ID.'));
		o.datatype = 'range(0,247)';
		o.placeholder = '0';
		o.rmempty = true;

		/* ---------- Access rules ---------- */
		s = m.section(form.GridSection, 'rule', _('Access rules'),
			_('No rule = no access. TCP and serial rules are separate. Register addresses are one-based.'));
		s.anonymous = true;
		s.addremove = true;
		s.sortable = true;
		s.addbtntitle = _('Add rule');

		o = s.option(form.Value, 'ip', _('TCP target'),
			_('IPv6 or IPv4-mapped CIDR: ::ffff:192.168.1.10/128 (one host), ::ffff:192.168.1.0/120 (a /24), or an exact hostname. Mutually exclusive with serial gateway.'));
		o.rmempty = true;
		o.validate = function(section_id, value) {
			var opt = this.map.lookupOption('serial_id', section_id);
			var serial = opt ? opt[0].formvalue(section_id) : '';
			if (value && serial)
				return _('Set either TCP target or serial gateway, not both');
			if (!value && !serial)
				return _('Set either TCP target or serial gateway');
			return true;
		};

		o = s.option(form.ListValue, 'serial_id', _('Serial gateway'));
		o.value('', _('— none (TCP rule) —'));
		uci.sections('openmmg', 'serial_gateway').forEach(function(sg) {
			if (sg.id)
				o.value(sg.id);
		});
		o.rmempty = true;
		o.validate = function(section_id, value) {
			var opt = this.map.lookupOption('ip', section_id);
			var ip = opt ? opt[0].formvalue(section_id) : '';
			if (value && ip)
				return _('Set either TCP target or serial gateway, not both');
			if (!value && !ip)
				return _('Set either TCP target or serial gateway');
			return true;
		};

		o = s.option(form.Value, 'port', _('TCP port(s)'),
			_('Number, range or list: 502, 5020-5025. Empty = any port. TCP rules only.'));
		o.rmempty = true;
		o.modalonly = true;
		o.validate = function(section_id, value) {
			if (!value)
				return true;
			if (!rangeRe.test(value))
				return _('Use numbers, ranges and commas, e.g. 502, 5020-5025');
			var opt = this.map.lookupOption('ip', section_id);
			if (!(opt && opt[0].formvalue(section_id)))
				return _('Ports can only be set for TCP rules');
			return true;
		};

		o = s.option(form.Value, 'slave_id', _('Slave ID'));
		o.datatype = 'range(1,247)';
		o.rmempty = false;

		o = s.option(form.ListValue, 'function', _('Function'));
		o.value('1', '1 — ' + _('Read coils'));
		o.value('2', '2 — ' + _('Read discrete inputs'));
		o.value('3', '3 — ' + _('Read holding registers'));
		o.value('4', '4 — ' + _('Read input registers'));
		o.value('5', '5 — ' + _('Write single coil'));
		o.value('6', '6 — ' + _('Write single register'));
		o.value('15', '15 — ' + _('Write multiple coils'));
		o.value('16', '16 — ' + _('Write multiple registers'));
		o.default = '3';
		o.rmempty = false;

		o = s.option(form.Value, 'register_address', _('Register range'),
			_('One-based; number, range or list, e.g. 1-100 or 1-10, 40001-40010.'));
		o.rmempty = false;
		o.placeholder = '1-100';
		o.validate = function(section_id, value) {
			if (!value || !rangeRe.test(value))
				return _('Use numbers, ranges and commas, e.g. 1-100');
			return true;
		};

		/* ---------- Lua automation ---------- */
		s = m.section(form.TypedSection, 'automation', _('Lua automation'),
			_('Optional script. Requires the package built with Lua support, otherwise the daemon refuses to start.'));
		s.anonymous = true;
		s.addremove = true;

		o = s.option(form.Value, 'script', _('Script path'));
		o.rmempty = false;
		o.placeholder = '/etc/openmmg/automation.lua';

		/* ---------- Статус сервиса и кнопки ---------- */
		function statusText(info) {
			return (info.running ? _('running') : _('stopped')) + ' · ' +
				(info.enabled ? _('enabled at boot') : _('disabled at boot'));
		}

		var statusEl = E('strong', {}, statusText(initInfo));

		function initAction(action) {
			return callInitAction('openmmg', action).then(function(ok) {
				if (!ok)
					ui.addNotification(null, E('p', _('Action failed: %s').format(action)), 'error');
				return callInitList('openmmg');
			}).then(function(list) {
				statusEl.textContent = statusText((list && list.openmmg) || {});
			});
		}

		function btn(action, label, css) {
			return E('button', {
				'class': 'btn cbi-button ' + css,
				'click': ui.createHandlerFn(self, initAction, action)
			}, label);
		}

		var statusBar = E('div', { 'class': 'cbi-map' }, [
			E('div', { 'class': 'cbi-section' }, [
				E('p', {}, [ _('Service status') + ': ', statusEl ]),
				E('p', {}, [
					btn('start', _('Start'), 'cbi-button-apply'), ' ',
					btn('restart', _('Restart'), 'cbi-button-save'), ' ',
					btn('stop', _('Stop'), 'cbi-button-reset'), ' ',
					btn(initInfo.enabled ? 'disable' : 'enable',
						initInfo.enabled ? _('Disable at boot') : _('Enable at boot'),
						'cbi-button-neutral')
				])
			])
		]);

		return m.render().then(function(mapNode) {
			return E('div', {}, [ statusBar, mapNode ]);
		});
	}
});
