module("luci.controller.nbiotd", package.seeall)

function index()
	local settings_view_page = entry({"admin", "network", "nbiotd-settings"}, view("nbiotd-settings"), _(translate("NB-IoT Network")))
		settings_view_page.dependent = true
		
	local status_view_page = entry({"admin", "status", "nbiotd-status"}, view("nbiotd-status"), _(translate("NB-IoT Status")))
		status_view_page.dependent = true
		
	local diag_view_page = entry({"admin", "network", "nbiotd-diag"}, view("nbiotd-diag"), _(translate("NB-IoT Diagnostic")))
		diag_view_page.dependent = true
end
