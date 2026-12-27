# Honeywell Lyric changeover targets

If your Lyric thermostat shows **Heat** or **Cool** with two targets, the dial is showing the heating and cooling limits for automatic changeover. The room temperature is a separate reading. Thermal Intelligence v1.0.3 can display both limits even when Home Assistant supplies no single target.

[Set up the dial](https://github.com/senyo888/thermal-intelligence/wiki/Configuration#get-a-working-dial) with the Lyric climate entity. Leave **Provider** on **Automatic**. You can use Lyric without Versatile Thermostat or a separate Lyric setting in the card.

## Which targets can I change?

| Mode and reported targets | What you can do |
| --- | --- |
| Heat or Cool with one target | Adjust the single target within the thermostat’s limits and step. |
| Heat or Cool with a lower and upper target only | Read both values. The dial shows **Range · read-only**. Open the overview for details. Home Assistant’s Lyric integration accepts the pair in Heat & cool. |
| Heat & cool with a valid, supported range | Adjust either end. The card sends both limits together and preserves the other end. |

For example, **Lower 19°C** and **Upper 24°C** describe two limits. If the thermostat offers **Heat & cool** (Lyric Auto, `heat_cool` in Home Assistant), that mode allows range edits. Changing mode also changes how the thermostat operates. To inspect the limits, stay in the current mode.

## If an adjustment is unavailable

Check the current mode and targets in Home Assistant. If the thermostat was replaced or reconnected, let the card verify its identity again.

After three failed identity checks, reconnect the dashboard to Home Assistant to start a fresh check. If the card offers **Retry verification**, you can use that button instead. Adjustments stay paused until Home Assistant confirms the thermostat’s identity. Selecting **Standard** cannot override conflicting device information.

A mode or preset change cancels an unfinished edit. After an interrupted request, check the reported target before starting a new adjustment. The card never repeats an old request on reconnect.

## What was tested

The v1.0.3 checks used Home Assistant Core 2026.12.3 with aiolyric 2.2.1 and simulated LCC and TCC devices in Celsius and Fahrenheit. They checked which requests reached the integration. Physical Lyric devices, vendor acceptance and heating or cooling response remain unverified.

[Lyric identity checks](https://github.com/senyo888/thermal-intelligence/blob/main/docs/card-configuration.md#honeywell-lyric) · [Tested versions and limits](https://github.com/senyo888/thermal-intelligence/blob/main/docs/compatibility.md#103-package)
