'use strict';
'require view';
'require form';
'require uci';
'require rpc';
'require ui';

var callSet = rpc.declare({
	object: 'nbiotd',
	method: 'config_set',
	params: [ 'values' ],
	expect: {}
});

return view.extend({
	load: function () {
		return uci.load('nbiotd');
	},

	render: function () {
		var m, s, o;

		m = new form.Map('nbiotd', _('NB-IoT Bridge'),
			_('Transparent bridge between the NB-IoT module TCP socket and a local TCP port or serial port. ' +
			  'Hardware parameters and the AT profile live in the hardware/profile sections of ' +
			  '/etc/config/nbiotd and cannot be changed from the web interface. Settings are applied immediately.'));

		s = m.section(form.NamedSection, 'link', 'link', _('Remote Link'));
		s.anonymous = true;
		s.addremove = false;

		o = s.option(form.Flag, 'enabled', _('Enable service'));
		
		o = s.option(form.Value, 'host', _('Remote host / IPv4'));
		o.datatype = 'host';
		
		o = s.option(form.Value, 'port', _('Remote port'));
		o.datatype = 'port';
		
		o = s.option(form.Value, 'apn', _('APN'));
		o.optional = true;
		
		o = s.option(form.Value, 'user', _('APN user'));
		o.optional = true;
		
		o = s.option(form.Value, 'pass', _('APN password'));
		o.password = true;
		o.optional = true;
		
		o = s.option(form.Flag, 'dns_local', _('Resolve hostname on the router'),
			_('Enable if the module does not support DNS'));
		o.default = '1';

		s = m.section(form.NamedSection, 'link', 'link', _('Local Endpoint'));
		
		o = s.option(form.ListValue, 'mode', _('Mode'));
		o.value('tcp', _('TCP server (listen)'));
		o.value('serial', _('Serial port'));
		
		o = s.option(form.Value, 'listen_addr', _('Listen address'));
		o.depends('mode', 'tcp');
		o.datatype = 'ipaddr';
		o.default = '127.0.0.1';
		
		o = s.option(form.Value, 'listen_port', _('Listen port'));
		o.depends('mode', 'tcp');
		o.datatype = 'port';
		o.default = '5000';
		
		o = s.option(form.Flag, 'discard_idle', _('Discard data when no client is connected'));
		o.depends('mode', 'tcp');
		o.default = '1';
		
		o = s.option(form.Value, 'serial_device', _('Device'));
		o.depends('mode', 'serial');
		o.placeholder = '/dev/ttyS2';
		
		o = s.option(form.ListValue, 'serial_baud', _('Baud rate'));
		[1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600].forEach(function (b) {
			o.value(String(b));
		});
		o.depends('mode', 'serial');
		o.default = '9600';
		
		o = s.option(form.ListValue, 'serial_bits', _('Data bits'));
		o.value('8');
		o.value('7');
		o.depends('mode', 'serial');
		o.default = '8';
		
		o = s.option(form.ListValue, 'serial_parity', _('Parity'));
		o.value('none');
		o.value('even');
		o.value('odd');
		o.depends('mode', 'serial');
		o.default = 'none';
		
		o = s.option(form.ListValue, 'serial_stop', _('Stop bits'));
		o.value('1');
		o.value('2');
		o.depends('mode', 'serial');
		o.default = '1';

		s = m.section(form.NamedSection, 'link', 'link', _('Reliability'));
		
		o = s.option(form.Value, 'keepalive', _('Modem liveness check (AT), seconds'));
		o.datatype = 'uinteger';
		o.default = '30';
		
		o = s.option(form.Value, 'reg_timeout', _('Network registration timeout, seconds'));
		o.datatype = 'uinteger';
		o.default = '180';
		
		o = s.option(form.Value, 'heartbeat', _('Application heartbeat, seconds'),
			_('WARNING: inserts bytes into the transparent stream. Keep 0 for binary protocols!'));
		o.datatype = 'uinteger';
		o.default = '0';
		
		o = s.option(form.Value, 'hb_data', _('Heartbeat payload'));
		o.optional = true;
		
		o = s.option(form.Flag, 'hb_hex', _('Heartbeat payload is hex'));
		o.default = '1';

		this.map = m;
		return m.render();
	},

	doSave: function () {
		var m = this.map, vals = {};

		var modeOpt = m.lookupOption('mode', 'link');
		var mode = (modeOpt && modeOpt[0]) ? modeOpt[0].formvalue('link') : 'tcp';

		/* Only send options that are actually visible for the selected mode */
		var keys = ['enabled', 'host', 'port', 'apn', 'user', 'pass', 'dns_local', 'mode',
		            'heartbeat', 'hb_data', 'hb_hex', 'keepalive', 'reg_timeout'];

		if (mode === 'serial')
			keys = keys.concat(['serial_device', 'serial_baud', 'serial_bits',
			                    'serial_parity', 'serial_stop']);
		else
			keys = keys.concat(['listen_addr', 'listen_port', 'discard_idle']);

		/* Clearing is meaningful only for free-text options */
		var CLEARABLE = ['host', 'apn', 'user', 'pass', 'hb_data'];

		keys.forEach(function (k) {
			var r = m.lookupOption(k, 'link');
			if (!r || !r[0])
				return;
			var v = r[0].formvalue('link');
			if (v === null || v === undefined)
				return;
			v = String(v);
			if (k !== 'pass')
				v = v.trim();
			/* Empty numeric/bool/enum value means "leave unchanged" */
			if (v === '' && CLEARABLE.indexOf(k) < 0)
				return;
			vals[k] = v;
		});

		/* Positional call: params:['values'] maps the first argument to "values" */
		return callSet(vals).then(function (res) {
			if (res && res.result === 0) {
				ui.addNotification(null, E('p', _('Settings saved and applied')), 'info');
				setTimeout(function () { window.location.reload(); }, 700);
			} else {
				ui.addNotification(null, E('p', _('Rejected: ') + ((res && res.error) || 'unknown')), 'danger');
			}
		}).catch(function (e) {
			ui.addNotification(null, E('p', String(e)), 'danger');
		});
	},

	handleSaveApply: function (ev) {
		return this.doSave();
	},
	handleSave: null,
	handleReset: null
});
