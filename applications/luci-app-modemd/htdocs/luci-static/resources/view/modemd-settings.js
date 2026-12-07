'use strict';
'require view';
'require form';
'require uci';
'require rpc';
'require ui';

var callReload = rpc.declare({ object: 'modemd', method: 'reload', expect: {} });

return view.extend({
	load: function () {
		return Promise.all([uci.load('modemd'), uci.load('network')]);
	},

	render: function () {
		var m, s, o;
		var gm = uci.get('modemd', 'monitor') || {};
		var dev = uci.get('modemd', 'globals', 'developer') === '1';

		m = new form.Map('modemd', _('LTE Modem Settings'),
			_('Modem initialisation is built into the daemon. Only SIM specific values, hardware wiring and policy are configured here.'));

		/* ---------------- globals ---------------- */
		s = m.section(form.NamedSection, 'globals', 'globals', _('Hardware and policy'));
		s.anonymous = false;
		s.addremove = false;
		s.tab('hw',  _('Hardware'));
		s.tab('net', _('Network'));
		s.tab('usb', _('USBNET'));
		s.tab('sms', _('SMS'));
		s.tab('pol', _('Policy'));

		if (dev) {
			o = s.taboption('hw', form.Value, 'usbpath', _('USB device path'),
				_('Physical hub path, for example 1-1.4. Leave empty to match by VID/PID.'));
			o.placeholder = '1-1.4';

			o = s.taboption('hw', form.Value, 'vid', _('USB vendor ID'));
			o.depends({ usbpath: '' }); o.placeholder = '1e0e';
			
			o = s.taboption('hw', form.Value, 'pid', _('USB product ID'));
			o.depends({ usbpath: '' }); o.placeholder = '9011';

			o = s.taboption('hw', form.ListValue, 'modem', _('Modem driver'),
				_('Automatic detection uses AT+CGMM and the USB vendor ID.'));
			['auto', 'simcom_a76xx', 'simcom_sim7600', 'quectel_ec2x', 'generic_3gpp'].forEach(function (v) { o.value(v); });
			o.default = 'auto';

			o = s.taboption('hw', form.Value, 'at_port', _('Control AT port'),
				_('Leave empty for autodetection, for example ttyUSB1.'));
			
			o = s.taboption('hw', form.Value, 'aux_port', _('Service AT port'),
				_('Used for status polling and SMS. Leave empty for autodetection.'));

			o = s.taboption('hw', form.Value, 'power_gpio', _('Power GPIO'));
			
			o = s.taboption('hw', form.ListValue, 'power_level', _('Power active level'));
			o.value('0', '0'); o.value('1', '1'); o.depends({ power_gpio: /.+/ });
			
			o = s.taboption('hw', form.Value, 'power_off_ms', _('Power off delay, ms'));
			o.datatype = 'uinteger'; o.depends({ power_gpio: /.+/ });

			o = s.taboption('hw', form.Value, 'pwrkey_gpio', _('PWRKEY GPIO'));
			
			o = s.taboption('hw', form.ListValue, 'pwrkey_level', _('PWRKEY active level'));
			o.value('0', '0'); o.value('1', '1'); o.depends({ pwrkey_gpio: /.+/ });
			
			o = s.taboption('hw', form.Value, 'pwrkey_ms', _('PWRKEY pulse, ms'));
			o.datatype = 'uinteger'; o.depends({ pwrkey_gpio: /.+/ });

			o = s.taboption('hw', form.Value, 'reset_gpio', _('RESET GPIO'));
			
			o = s.taboption('hw', form.ListValue, 'reset_level', _('RESET active level'));
			o.value('0', '0'); o.value('1', '1'); o.depends({ reset_gpio: /.+/ });
			
			o = s.taboption('hw', form.Value, 'reset_ms', _('RESET pulse, ms'));
			o.datatype = 'uinteger'; o.depends({ reset_gpio: /.+/ });

			o = s.taboption('hw', form.Value, 'tty_min', _('Expected tty count'),
				_('0 = wait for at least one port and let the count settle.'));
			o.datatype = 'uinteger'; o.placeholder = '4';
			
			o = s.taboption('hw', form.Value, 'usb_settle_ms', _('USB settle time, ms'));
			o.datatype = 'uinteger';
			
			o = s.taboption('hw', form.Value, 'probe_tries', _('AT port probe attempts'));
			o.datatype = 'uinteger';
		}
		
		[['sim_timeout',  _('SIM ready timeout, s')],
			['reg_timeout',  _('Network registration timeout, s')],
			['ip_timeout',   _('DHCP timeout, s')]].forEach(function (f) {
				var x = s.taboption('hw', form.Value, f[0], f[1]);
				x.datatype = 'uinteger';
			});

			
		if (dev) {
			[['boot_timeout', _('USB enumeration timeout, s')],
			['at_timeout',   _('AT command timeout, s')],
			['off_delay_ms', _('Delay before cutting power, ms')]].forEach(function (f) {
				var x = s.taboption('hw', form.Value, f[0], f[1]);
				x.datatype = 'uinteger';
			});

			o = s.taboption('hw', form.ListValue, 'graceful_off', _('Graceful shutdown'));
			o.value('0', _('None'));
			o.value('1', 'AT+CFUN=0');
			o.value('2', 'AT+CFUN=0 + AT+CPOF');
			o.default = '1';

			o = s.taboption('hw', form.Flag, 'keep_on_exit', _('Keep modem powered on exit'));
			
			o = s.taboption('hw', form.Flag, 'watchdog', _('Use hardware watchdog'));
		}
		
		o = s.taboption('hw', form.ListValue, 'loglevel', _('Log level'));
			['0','1','2','3','4','5','6','7'].forEach(function (v) { o.value(v); });
			o.default = '6';

		/* --- network tab --- */
		o = s.taboption('net', form.Value, 'netif', _('Interface name'),
			_('The discovered network device is renamed to this stable name.'));
		o.placeholder = 'lte0';

		o = s.taboption('net', form.ListValue, 'netmode', _('Address acquisition'));
		o.value('netifd', 'netifd');
		o.value('udhcpc', 'udhcpc');
		o.value('manual', _('Manual'));
		o.default = 'netifd';

		o = s.taboption('net', form.Value, 'netifd_iface', _('netifd interface'));
		o.depends('netmode', 'netifd'); o.placeholder = 'wwan';

		o = s.taboption('net', form.Value, 'dhcp_script', _('udhcpc script'));
		o.depends('netmode', 'udhcpc');

		o = s.taboption('net', form.DummyValue, '_create_wwan', _('Create interface'));
		o.depends('netmode', 'netifd');
		o.render = function () {
			var iface = uci.get('modemd', 'globals', 'netifd_iface') || 'wwan';
			var dev = uci.get('modemd', 'globals', 'netif') || 'lte0';
			var exists = !!uci.get('network', iface);
			return E('div', {}, [
				E('span', {}, exists
					? _('Interface %s already exists').format(iface)
					: _('Interface %s is missing in the network configuration').format(iface)),
				' ',
				E('button', {
					'class': 'btn cbi-button',
					'disabled': exists ? 'disabled' : null,
					'click': ui.createHandlerFn(this, function () {
						uci.set('network', iface, 'interface');
						uci.set('network', iface, 'device', dev);
						uci.set('network', iface, 'proto', 'dhcp');
						uci.set('network', iface, 'peerdns', '1');
						uci.set('network', iface, 'force_link', '1');
						uci.set('network', iface, 'metric', '10');
						return uci.save().then(L.bind(ui.changes.apply, ui.changes));
					})
				}, _('Create'))
			]);
		};

		/* --- usbnet tab --- */
		o = s.taboption('usb', form.Flag, 'usbnet_provision', _('Provision USBNET'),
			_('Writing these settings resets the modem. They are stored in the modem NVRAM.'));

		o = s.taboption('usb', form.ListValue, 'usbnet_ip_mode', _('IP mode'));
		o.depends('usbnet_provision', '1');
		o.value('0', _('Private (modem NAT)'));
		o.value('1', _('Public (IP passthrough)'));

		[['usbnet_tpos', _('Gateway third octet')],
		 ['usbnet_dhcp_start', _('DHCP pool start')],
		 ['usbnet_dhcp_end', _('DHCP pool end')]].forEach(function (f) {
			var x = s.taboption('usb', form.Value, f[0], f[1]);
			x.datatype = 'uinteger';
			x.depends({ usbnet_provision: '1', usbnet_ip_mode: '0' });
		});

		o = s.taboption('usb', form.ListValue, 'usbnet_mode', _('USB network mode'));
		o.depends('usbnet_provision', '1');
		o.value('0', 'RNDIS');
		o.value('1', 'ECM');
		o.value('2', _('Auto'));

		o = s.taboption('usb', form.ListValue, 'usbnet_port', _('USB network port'));
		o.depends('usbnet_provision', '1');
		o.value('0', 'ETH');
		o.value('1', 'USB');

		o = s.taboption('usb', form.Value, 'usbnet_max_tries', _('Maximum provisioning attempts'));
		o.datatype = 'uinteger';
		o.depends('usbnet_provision', '1');

		/* --- sms tab --- */
		o = s.taboption('sms', form.Flag, 'sms_enable', _('Enable SMS'));
		o.default = '1';

		o = s.taboption('sms', form.ListValue, 'sms_storage', _('Message storage'));
		o.depends('sms_enable', '1');
		o.value('ME', _('Modem flash (ME)'));
		o.value('SM', _('SIM card (SM)'));

		o = s.taboption('sms', form.Flag, 'sms_persist', _('Persist messages'),
			_('Store the message spool under /etc instead of /tmp.'));
		o.depends('sms_enable', '1');

		o = s.taboption('sms', form.Value, 'sms_sync_interval', _('Sync interval, s'));
		o.datatype = 'uinteger'; o.depends('sms_enable', '1');

		o = s.taboption('sms', form.Flag, 'sms_delete_after', _('Delete from modem after import'));
		o.depends('sms_enable', '1');

		o = s.taboption('sms', form.Value, 'sms_handler', _('Receive handler'),
			_('Executable that receives a JSON message on stdin.'));
		o.depends('sms_enable', '1');

		o = s.taboption('sms', form.DynamicList, 'sms_allow', _('Allowed senders'),
			_('Only these numbers may trigger the handler. Empty means allow all.'));
		o.depends('sms_enable', '1');

		/* --- policy tab --- */
		if (dev) {
			o = s.taboption('pol', form.Value, 'det_poll_ms', _('Card detect poll interval, ms'));
			o.datatype = 'uinteger';
			
			o = s.taboption('pol', form.Flag, 'det_block', _('Skip absent SIM cards'));
			o.default = '1';
			
			o = s.taboption('pol', form.Flag, 'det_only_active', _('Detect only the active SIM'));
			
			o = s.taboption('pol', form.Flag, 'revert_on_insert', _('Revert when a higher priority SIM is inserted'));
			o.default = '1';
		}
		
		o = s.taboption('pol', form.Value, 'revert_interval', _('Revert check interval, s'),
			_('0 disables returning to a higher priority SIM.'));
		o.datatype = 'uinteger';
		
		o = s.taboption('pol', form.Value, 'revert_idle_kb', _('Revert traffic threshold, KB'),
			_('Postpone the revert if more traffic passed during the interval.'));
		o.datatype = 'uinteger';
		
		o = s.taboption('pol', form.Value, 'backoff_max', _('Maximum backoff, s'));
		o.datatype = 'uinteger';

		/* ---------------- default monitoring ---------------- */
		s = m.section(form.NamedSection, 'monitor', 'monitor', _('Default monitoring'),
			_('Values used by every SIM that does not override them.'));
		s.anonymous = false;
		s.addremove = false;
		
		o = s.option(form.Flag, 'mon_enable', _('Check connectivity')).default = '1';
		
		[['interval', _('Probe interval, s')],
		 ['icmp_timeout', _('ICMP timeout, ms')],
		 ['tcp_timeout', _('TCP timeout, ms')],
		 ['fail_redial', _('Failures before re-dial')],
		 ['fail_reset', _('Failures before modem reset')],
		 ['fail_switch', _('Failures before SIM switch')],
		 ['status_interval', _('Status polling interval, s')]].forEach(function (f) {
			var x = s.option(form.Value, f[0], f[1]);
			x.datatype = 'uinteger';
		});
		 
		o = s.option(form.ListValue, 'require', _('Success criterion'));
		o.value('any', _('Any probe'));
		o.value('all', _('All probes'));
		o.value('icmp', _('ICMP only'));
		o.value('tcp', _('TCP only'));
		o.default = 'any';
		
		o = s.option(form.DynamicList, 'icmp', _('ICMP targets'));
		
		o = s.option(form.DynamicList, 'tcp', _('TCP targets'),
			_('host:port, optionally host:port|request|expected substring'));

		/* ---------------- SIM cards ---------------- */
		s = m.section(form.TypedSection, 'sim', _('SIM cards'));
		s.anonymous = false;
		if (dev) {
			s.addremove = true;
		}
		s.tabbed = true;
		
		s.tab('main', _('General'));
		if (dev) {
			s.tab('gpio', _('GPIO'));
		}
		s.tab('mon',  _('Monitoring'));

		o = s.taboption('main', form.Value, 'name', _('Name'));
		o = s.taboption('main', form.Flag, 'enabled', _('Enabled')).default = '1';
		
		o = s.taboption('main', form.Value, 'priority', _('Priority'),
			_('Lower value means higher priority.'));
		o.datatype = 'uinteger';

		s.taboption('main', form.Value, 'apn', _('APN')).optional = false;

		o = s.taboption('main', form.ListValue, 'auth', _('Authentication'));
		o.value('none', _('None')); o.value('pap', 'PAP'); o.value('chap', 'CHAP');
		o.default = 'none';

		o = s.taboption('main', form.Value, 'username', _('User name'));
		o.depends({ auth: ['pap', 'chap'] });
		
		o = s.taboption('main', form.Value, 'password', _('Password'));
		o.depends({ auth: ['pap', 'chap'] }); o.password = true;

		o = s.taboption('main', form.ListValue, 'iptype', _('PDP type'));
		['IP', 'IPV6', 'IPV4V6'].forEach(function (v) { o.value(v); });
		o.default = 'IP';

		o = s.taboption('main', form.Value, 'cid', _('PDP context ID'));
		o.datatype = 'uinteger'; o.placeholder = '1';

		o = s.taboption('main', form.ListValue, 'rat', _('Radio access technology'));
		o.value('auto', _('Automatic')); o.value('lte', 'LTE');
		o.value('wcdma', 'WCDMA'); o.value('gsm', 'GSM');
		o.default = 'auto';

		o = s.taboption('main', form.Value, 'operator', _('Operator lock'),
			_('Numeric PLMN, for example 25001. Empty means automatic selection.'));

		o = s.taboption('main', form.Value, 'pin', _('SIM PIN'),
			_('Three wrong attempts will lock the card with PUK.'));
		o.password = true;

		o = s.taboption('main', form.Value, 'metric', _('Route metric'));
		o.datatype = 'uinteger';
		
		o = s.taboption('main', form.Value, 'max_attempts', _('Bring-up attempts per SIM'));
		o.datatype = 'uinteger';

		if (dev) {
			o = s.taboption('gpio', form.Value, 'switch_gpio', _('SIM select GPIO'));
			
			o = s.taboption('gpio', form.ListValue, 'switch_value', _('SIM select level'));
			o.value('0', '0'); o.value('1', '1'); o.depends({ switch_gpio: /.+/ });

			o = s.taboption('gpio', form.Value, 'detect_gpio', _('Card detect GPIO'));
			
			o = s.taboption('gpio', form.ListValue, 'detect_level', _('Level meaning inserted'));
			o.value('0', '0'); o.value('1', '1'); o.depends({ detect_gpio: /.+/ });
			
			o = s.taboption('gpio', form.ListValue, 'detect_bias', _('Input bias'));
			o.value('off', _('Off')); o.value('pull-up', _('Pull-up')); o.value('pull-down', _('Pull-down'));
			o.depends({ detect_gpio: /.+/ });
			
			o = s.taboption('gpio', form.Value, 'detect_debounce_ms', _('Debounce, ms'));
			o.datatype = 'uinteger'; o.depends({ detect_gpio: /.+/ });
			
			o = s.taboption('gpio', form.Flag, 'detect_only_active', _('Detect only when active'));
			o.depends({ detect_gpio: /.+/ });
		}

		/* per-SIM monitoring: empty = inherit */
		s.taboption('mon', form.Flag, 'mon_enable', _('Check connectivity')).default = '1';
		[['interval', 				_('Probe interval, s')],
		 ['icmp_timeout',			_('ICMP timeout, ms')],
		 ['tcp_timeout',			_('TCP timeout, ms')],
		 ['fail_redial',			_('Failures before re-dial')],
		 ['fail_reset',				_('Failures before modem reset')],
		 ['fail_switch',			_('Failures before SIM switch')],
		 ['status_interval',	_('Status polling interval, s')]].forEach(function (f) {
			var x = s.taboption('mon', form.Value, f[0], f[1],
				_('Leave empty to inherit the default value.'));
			x.datatype = 'uinteger';
			x.placeholder = gm[f[0]] || '';
			x.rmempty = true;
		});
		 
		o = s.taboption('mon', form.ListValue, 'require', _('Success criterion'));
		o.value('', _('Inherit'));
		o.value('any', _('Any probe')); o.value('all', _('All probes'));
		o.value('icmp', _('ICMP only')); o.value('tcp', _('TCP only'));
		o.rmempty = true;

		o = s.taboption('mon', form.DynamicList, 'icmp', _('ICMP targets'));
		o.placeholder = (gm.icmp || []).join(', '); o.rmempty = true;
		
		o = s.taboption('mon', form.DynamicList, 'tcp', _('TCP targets'));
		o.placeholder = (gm.tcp || []).join(', '); o.rmempty = true;

		return m.render();
	},

	handleSaveApply: function (ev) {
		return this.super('handleSaveApply', [ev]).then(function () { return callReload(); });
	}
});
