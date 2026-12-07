module("luci.controller.modemd", package.seeall)

function index()
	local sms_view_page = entry({"admin", "services", "modemd-sms"}, view("modemd-sms"), _(translate("SMS Control")))
		sms_view_page.dependent = true
		
	local settings_view_page = entry({"admin", "network", "modemd-settings"}, view("modemd-settings"), _(translate("LTE-Modem")))
		settings_view_page.dependent = true
		
	local status_view_page = entry({"admin", "status", "modemd-status"}, view("modemd-status"), _(translate("LTE-Modem")))
		status_view_page.dependent = true
end
