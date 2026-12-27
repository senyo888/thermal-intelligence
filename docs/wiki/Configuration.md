# Configure your first thermostat

Start with one room and a `climate.*` entity. Thermal Intelligence works with a standard thermostat or Versatile Thermostat. Adding the card leaves your schedules in place.

**Already using the [built-in Home Assistant thermostat card](https://www.home-assistant.io/dashboards/thermostat/)?** Add Thermal Intelligence beside it and select the same climate entity. Compare the readings without changing the target. Each card has its own display settings, but both control the same thermostat.

If your existing card uses a `water_heater.*` entity, keep it. Thermal Intelligence requires a climate entity.

In v1.0.3, choose **Thermal Intelligence Thermostat** in the card picker. [Installation guide](https://github.com/senyo888/thermal-intelligence/wiki/Installing-with-Marketplace)

## Get a working dial

Using [Honeywell Lyric](https://github.com/senyo888/thermal-intelligence/wiki/Honeywell-Lyric) or [Versatile Thermostat](https://github.com/senyo888/thermal-intelligence/wiki/Versatile-Thermostat)? Check how your thermostat reports targets and optional features. [Latest release](https://github.com/senyo888/thermal-intelligence/releases/latest)

1. Open a dashboard you can edit. Choose **Edit dashboard → Add card → Thermal Intelligence Thermostat**. To change an existing card, choose **Edit** on that card.
2. Under **Thermostat entity**, choose the room’s `climate.*` entity. If you use Versatile Thermostat (VT), choose the VT that regulates the room. A standalone temperature sensor can supply a reading, but the dial needs a climate entity.
3. Leave **Provider** on **Automatic** for a registered thermostat. Check that the preview shows the right room, current temperature and target or target range. The provider supplies the available modes, presets, limits and step.
4. Select **Save**. Reopen **Edit** whenever you want to add readings. You can check the finished card without moving a target.

**Prefer YAML?** Replace the example thermostat with yours and paste this in the card’s code editor. The picker and exports use the type below. Dashboards saved with `custom:thermal-intelligence-beta-card` can keep that type.

```yaml
type: custom:thermal-intelligence-thermostat
entity: climate.example_room
```

## Add valve position and temperature trend

**Why does the card show a closed valve and a rising temperature?** A thermostatic radiator valve (TRV) reports its opening. A separate sensor measures how fast the room temperature is changing. The radiator can stay warm after the valve closes.

In the dashboard editor, open **Readings and icons**. Fill in either or both fields, check the preview and choose **Save**.

- **Optional TRV opening sensor (%)** — choose a sensor that reports valve position from 0 to 100%.
- **Optional trend entity** — choose a sensor that reports the room’s temperature change per hour or minute. If you only have a temperature in degrees, [create a rate with the Derivative helper](#set-up-temperature-response).

For a new card, paste this YAML into the code editor and replace the example IDs with your own. Keep each setting on one line and omit any sensor you don’t use.

```yaml
type: custom:thermal-intelligence-thermostat
entity: climate.example_room
valve_position_entity: sensor.example_valve_opening
trend_entity: sensor.example_temperature_rate
```

### Check the two readings together

Use **Developer tools → States** in Home Assistant to compare the two sensors above with the card preview. Check the value and the `unit_of_measurement` on each sensor. You can do this without adjusting the thermostat.

| Valve and trend | What the card shows |
| --- | --- |
| 0% and +0.30 °C/h | **TRV Closed** and **Rising**. The radiator may still be warm. |
| 35% and −0.36 °F/h | **TRV Open** and **Falling**. The room is still cooling at this reading. |
| 35% and 0.00 °C/h | **TRV Open** and **Stable**. The room temperature is steady. |

A valve position describes the opening. The trend describes the room. Neither reading establishes boiler operation or heat delivery.

- **TRV unavailable** — check the mapped opening sensor. A target temperature or a switch cannot supply a percentage. A missing reading differs from a reported 0%.
- **Trend unavailable** — check for a signed numeric rate such as `°C/h` or `°F/h`. A temperature in degrees alone cannot supply the trend. If you created a Derivative helper, allow the source to report changes and check the helper’s value before selecting it.
- **Trend looks too small or too large** — confirm the time unit. A rate of +0.01 °C/min is the same as +0.60 °C/h. Select the sensor with its own reported unit.

The fine trend ring works with a standard climate entity. The [optional VT temperature response arc](#set-up-temperature-response) uses additional provider and output evidence.

## Fahrenheit or Celsius

The dial and target controls follow Home Assistant’s temperature unit. For example, if your thermostat reports a 70°F target with a 1°F step, one tap on **+** requests 71°F. To use Fahrenheit, choose **US customary** in Home Assistant’s regional settings. You can also keep metric units elsewhere and set Home Assistant’s temperature unit to Fahrenheit. [Home Assistant regional settings](https://www.home-assistant.io/docs/configuration/basic/) · [Temperature unit override](https://www.home-assistant.io/integrations/homeassistant/)

An outdoor sensor or weather entity keeps the unit it reports, so an 8°C outdoor reading can sit beside a 70°F target. For the optional VT temperature response arc in a Fahrenheit home, use a room reading in °F and a matching slope in °F per hour or minute. VT must also report its internal temperature unit as °F.

## Choose your sources

**With VT**, expand **Readings and icons → Top row icon settings → VT readings** and tick an observation such as room-temperature receipt age or outside temperature. TI reads the selected VT’s report directly. For reusable sensor mappings, open **Readings and icons**, choose **Find VT sources**, inspect the suggested value and select **Use this source**. For example, a matching VT slope sensor can supply the trend ring. If that sensor is disabled, enable it in Home Assistant or pick a suitable existing rate sensor. TI leaves features and existing mappings as you configured them.

**With a standard thermostat**, start with the same dial. In **Readings and icons**, choose a humidity sensor reporting **%**, a trend sensor reporting **°C/h** or **°F/h**, or a valve-position sensor reporting **%**. Add just one and inspect the preview. You can also map independent sensors this way on a VT card. **Provider → Standard climate** or **Versatile Thermostat** explicitly identifies a provider when appropriate. A verified VT still needs to report ready before its controls work. Mapping sources manually is separate from a controller reporting **Manual** as the room’s control source.

| Reading or icon | What to select and what you’ll see |
| --- | --- |
| Humidity | Choose the room’s relative humidity sensor. Tap the reading for its current band and available history. Edit the colours for this card under **Humidity display**. |
| Temperature and trend | The dial uses the climate entity’s current temperature. Add another temperature as typed telemetry for comparison. A signed rate sensor drives the fine ring and Rising, Stable or Falling text. |
| Outside | In **Outside temperature**, choose a temperature sensor or a weather entity and select **Add outside reading**. With weather, TI reads its temperature and unit attributes. The optional VT outside reading shows the value VT last received. |
| Valve and activity | Map a valve opening from 0–100% to see **TRV Open/Closed** and its position. Without a valve mapping the card uses reported thermostat activity. **Heat requested** describes a VT request. |
| Window, presence and motion | Choose a contact or occupancy source as typed telemetry, or select VT’s accepted state. Open/Closed, Home/Away and Detected/Clear answer different questions. A VT delay can leave a raw motion sensor and VT’s accepted motion state temporarily different. |
| Power, energy and other VT readings | Use explicit telemetry for a meter. VT also offers estimated energy, estimated mean power, configured device power, power limiting, Follow, automatic window detection and auto start/stop when reported. Tap the icon to inspect its source. |
| Control source and preset | The larger icon glows when House, Schedule, Manual or another source has confirmed control. In forced-colours mode, the icon identifies the source without a glow. Its badge shows the applicable preset or mode. Tap for the separate reports. Unknown ownership and the history-marked hand for an earlier adjustment stay unlit. |

### Set humidity colours

In the dashboard card editor, open **Humidity display**. On a new card, drag the four markers on the colour bar or enter exact percentages below it. The defaults are 30%, 40%, 60% and 70%.

If your saved YAML uses `humidity_bands.low` or `humidity_bands.high`, the editor shows **Humidity legacy low (%)** and **Humidity legacy high (%)**. You can keep using those two fields, including decimal percentages. To switch to four markers, select **Reset humidity guides to source defaults**. This replaces the two legacy values with the four defaults. Adjust them if you like, then choose **Save** in the dashboard editor.

On the card itself, **Advanced draft and export** lets you preview and copy changes. Use the dashboard editor to save them.

## Arrange the top row

**Save a change to the dashboard.** Open **Edit dashboard → Edit** on the card, then **Readings and icons → Top row icon settings**. Tick the readings you want. Drag the handle within its group, use the arrow buttons, or focus the handle and press Up or Down. For example, move humidity above a second room reading. Compare the draft preview, choose Home Assistant’s **Save**, then reopen the card to check the result.

**Try an arrangement from the card.** Expand **Controls & features → Top row icon settings**. Preview, reorder or use **Add reading**. To keep the result, choose **Copy configuration**, edit this same dashboard card, open its code editor, paste the complete configuration and choose **Save**. Closing the runtime dialog discards its draft. The **Card settings** utility also opens **Readings and display**, which offers **Advanced draft and export**.

<details><summary>See the top-row draft and its copy button</summary>

<img src="https://raw.githubusercontent.com/senyo888/thermal-intelligence/fe8414957fd490fa412eaa80920ecfe84f5e9561/assets/presentation/v1-top-row-settings.png" alt="Version 1.0.0 top-row draft with the control source, Humidity and Valve in the preview, preset choices and Copy configuration" width="360">

This screenshot was captured with v1.0.0 using a synthetic room. The footer stays visible as you scroll through the groups.

</details>

The settings groups run **Presets and control source → Primary icons → VT readings**. Hiding a primary icon keeps its source available in expanded readings. VT checkboxes opt into provider observations. The combined indicator has its own visibility setting, and individual preset choices determine which badge can join it. The lock and status LED keep their own positions.

### Follow and status panels in v1.0.2

These settings are available from v1.0.2. The v1.0.1 card reads the older Versatile Thermostat Follow attribute.

**To display Follow on Versatile Thermostat v12**, first configure the optional [VTherm Follow Device Changes integration](https://github.com/jmcollin78/vtherm_follow_device_changes). In the dashboard card editor, open **Readings and icons → Top row icon settings**, enable **Follow underlying target** and save. Tap **Follow device changes** on the card to see which switch it found on that thermostat’s device. **Off** means the switch reported Off. **Unknown** means TI could not verify a current state. The icon only reads the switch.

**To explain a warm cutoff**, open **Readings and icons → Status panels**. Select the entity and attribute that report the cutoff state, then add any reason, threshold or temperature your controller exposes. Use **Top row icon settings** to place the icon. Tap it to read the details. Your existing controller still decides when to limit heating. [Panel configuration and examples](https://github.com/senyo888/thermal-intelligence/blob/efada90df336e84880a2985b48e531cff265625c/docs/status-panels.md).

## Set up temperature response

Start with the fine ring. Select the room’s measured slope under **Readings and icons**. An ordinary temperature sensor reports degrees. The ring needs a signed change in degrees **per hour or minute**. If your standard thermostat lacks a rate sensor, you can create one in Home Assistant under **Settings → Devices & services → Helpers → Create helper → Derivative**. Select your numeric room temperature sensor, use hours, leave the metric prefix empty and check the resulting unit and value before mapping it. [Home Assistant Derivative helper](https://www.home-assistant.io/integrations/derivative/)

**For the optional orange VT arc**, open **Temperature response** and select the actual **Room temperature sensor** VT uses. Map the trend that agrees with VT’s own slope. Then choose the route your hardware supports.

| VT controls | What to configure |
| --- | --- |
| A native thermostat | Pick **Native thermostat (target confirmation)**. Use the underlying climate entity reporting the regulated target. Leave valve-position and confirmed-output mappings unset for this route. |
| A thermostatic radiator valve (TRV) through a confirming controller | Map **Optional TRV opening sensor (%)** under **Readings and icons**, then select **Confirmed TRV output controller** under **Temperature response**. Its output confirmation must meet the documented contract. An ordinary valve percentage supplies the position display on its own. |

If your system has a separate thermostat for the heat source, **Optional heat-source thermostat** also checks its reported mode. Leave that field empty otherwise. Start with the default 10-minute **Response evidence freshness** window. A shorter VT safety delay takes precedence. The room reading, VT and card must agree on temperature units. Below target, orange requires a current accepted heat request and fresh, matching evidence of ordinary warming. If the arc stays blue, open the status chip or LED and read **Temperature response** for the missing or expired evidence. You can use the ordinary target comparison and the slope ring without setting up this optional VT feature. [Response fields, example and colour key](https://github.com/senyo888/thermal-intelligence/blob/main/docs/card-configuration.md#temperature-response-arc) · [Output confirmation requirements](https://github.com/senyo888/thermal-intelligence/blob/main/docs/provider-contracts.md#temperature-response-evidence)

<details><summary>See a native thermostat response mapping</summary>

<img src="https://raw.githubusercontent.com/senyo888/thermal-intelligence/f4bd1ce81e272d80823f7a1c64a0cb5ceafc345c/assets/presentation/v1-temperature-response.png" alt="Temperature response fields with a room sensor and native thermostat selected, the TRV controller empty, and default freshness of ten minutes" width="460">

This earlier screenshot shows example entities in the v1.0.0 editor. Use the entities that report these values in your room.

</details>

## Tune the remaining settings

| Setting | Use it when… |
| --- | --- |
| **Card name**, **Background**, **Show activity**, **Show details** | Give this room a short name, choose Midnight Blue, Plum or Black, show the activity summary, or show the compact **Readings** button under expanded controls. |
| **Custom telemetry & features** | Give an entity or attribute its own label and named icon. A numeric temperature feature can be associated with an exact advertised preset for comparison. |
| **Optional telemetry** | Select the reading’s kind, entity and optional attribute path. For numeric attributes, specify the actual unit or its unit attribute. Set a maximum age only when you know how often the source should report. |
| **Control source, House policy and schedule** | Map a controller’s confirmed owner, effective House preset, last confirmed Schedule mode or separate schedule activity. Use the controller’s thermostat binding and readiness attributes where available. These fields display reports. Schedule creation and owner selection belong to the controller. |
| **Preset display labels** | Rename an advertised preset on this card. The provider keeps its original preset and target. Open **Preset temperatures** to compare any available values. |
| **Optional switch control** | For an eligible registered standard thermostat, search for one supported switch, select it and explicitly enable it. Both On and Off require confirmation on the card. VT settings and lock controls have separate provider routes. |
| **Advanced display settings** | Set a fallback temperature step when the thermostat omits its own. Home Assistant’s display unit and the thermostat’s valid range still apply. |

See the [complete YAML and editor reference](https://github.com/senyo888/thermal-intelligence/blob/main/docs/card-configuration.md), [optional switch requirements](https://github.com/senyo888/thermal-intelligence/blob/main/docs/optional-switch-control.md) and [lock controls](https://github.com/senyo888/thermal-intelligence/wiki/VT-lock-control).
