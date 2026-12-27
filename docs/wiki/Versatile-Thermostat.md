# Versatile Thermostat on your dashboard

Choose the room’s **Versatile Thermostat (VT)** climate entity when you [set up the dial](https://github.com/senyo888/thermal-intelligence/wiki/Configuration#get-a-working-dial). VT keeps control of regulation and schedules. Thermal Intelligence shows what VT reports and sends your supported adjustments to that room’s thermostat.

## VT 13 Auto Start/Stop

Before upgrading from VT 12, back up VT’s configuration and record the features you use. VT 13 removes the old Auto Start/Stop, heating failure and Auto Fan settings. Review the optional plugins you need and check their entities afterwards. Rolling the card back cannot restore VT settings.

For a VT that controls a climate entity without valve regulation, check the [optional Auto Start/Stop plugin](https://github.com/jmcollin78/vtherm_auto_start_stop/releases/tag/1.1.0) in Home Assistant.

The card shortcut for this plugin requires **Thermal Intelligence v1.0.3**. On v1.0.2, open the plugin switch directly in Home Assistant.

1. Edit the card and open **Readings and icons → Top row icon settings → VT readings**. Select **Auto start/stop** and save.
2. Open the reading on the saved card. **Enabled** means VT can use the feature. Check the separate stop indication to see whether VT reports an automatic stop.
3. Choose **Open VT auto start/stop controls** to open the verified switch in Home Assistant. Opening the dialog leaves the switch unchanged. Changing it there can stop or resume the appliance.

The v1.0.3 shortcut also recognises the earlier built-in switch. It checks the thermostat and switch together. A similar name alone cannot identify the right device. If the shortcut cannot open, check for one matching, visible, enabled switch reporting On or Off on the same device. Restored, unavailable or ambiguous evidence blocks the shortcut. A missing VT report can show **Unknown**. Review any old **Unavailable** mappings individually.

## Keep VT 12 Follow visible

**Follow** tells you whether VT can adopt target changes made on its underlying device. Turning Follow off leaves VT regulation in place. Follow is independent of Auto Start/Stop.

With [Follow Device Changes](https://github.com/jmcollin78/vtherm_follow_device_changes) configured, enable **Follow underlying target** under **VT readings**. Save, then tap **Follow device changes** to inspect its source. The icon is read-only. **Off** requires an actual Off report. If you see **Unknown** or **No verified source**, check the switch in Home Assistant.

TI reads the older core attribute when present. Otherwise it looks for the verified plugin switch on the selected VT device. A hidden, enabled Follow switch can still supply a reading. If an older custom row points at a removed attribute, keep a copy of the configuration and verify the new reading before retiring that row.

## Why can the target and equipment differ?

In isolated Fan Only and Dry tests, VT 13.0.0 stored an adjusted target without sending a temperature command to the equipment. Mode commands still reached it. Regulation resumed in Heat or Cool. VT 11.0.1 and 12.1.1 forwarded the setpoint in the same tests. A displayed target or valve position alone cannot confirm heat delivery.

[Switch verification](https://github.com/senyo888/thermal-intelligence/blob/main/docs/provider-contracts.md#additional-vt-observations-and-native-controls) · [Follow and status panels](https://github.com/senyo888/thermal-intelligence/wiki/Configuration#follow-and-status-panels-in-v102) · [Tested versions and limits](https://github.com/senyo888/thermal-intelligence/blob/main/docs/compatibility.md#103-package)
