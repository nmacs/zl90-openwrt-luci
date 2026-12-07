module("luci.controller.devconsole", package.seeall)

function index()
	local view_page = entry({"admin", "services", "devconsole"}, view("devconsole"), _(translate("Console")))
		view_page.dependent = true
end
