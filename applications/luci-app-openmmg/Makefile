include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-openmmg
PKG_VERSION:=1.0.0
PKG_RELEASE:=1
PKG_LICENSE:=GPL-3.0-or-later

LUCI_TITLE:=LuCI support for Open Modbus Gateway (openmmg)
LUCI_DEPENDS:=+open-modbusgateway
LUCI_PKGARCH:=all

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature
