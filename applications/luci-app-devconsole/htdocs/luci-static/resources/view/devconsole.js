'use strict';
'require view';
'require form';

return view.extend({
	render: function() {
		var m, s, o;

		m = new form.Map('devconsole', _('Device Console'),
			_('Configure the serial port operating mode. When disabled, the port is released for regular /dev/tty* usage.'));

		s = m.section(form.NamedSection, 'main', 'devconsole', _('Port Settings'));
		s.addremove = false;

		o = s.option(form.Flag, 'enabled', _('Enable system console'), _('Allow system login via UART. Disable to free the serial port for user applications.'));
		o.rmempty = false;

		o = s.option(form.ListValue, 'baud', _('Baud rate'));
		o.value('9600');
		o.value('19200');
		o.value('38400');
		o.value('57600');
		o.value('115200');
		o.default = '115200';
		o.rmempty = false;

		return m.render();
	}
});
