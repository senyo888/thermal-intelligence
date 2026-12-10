# Reading the card

For example, a room can be below target, its valve can be closed, and the temperature can still be rising. Read the arc, chip and fine ring together. [Choose the sources for your room](https://github.com/senyo888/thermal-intelligence/wiki/Configuration).

## Every detail has a purpose

The everyday view stays simple: the room temperature, your target, a clear status and controls within reach. Behind that simplicity, the dial, colour, icons and small indicators each have a purpose. Tap for context, expand for controls, then return to the quiet overview.

### Read the room at a glance

| Detail | What it tells you |
| --- | --- |
| **Glass dial and outer arc** | The large reading is the current temperature; the pearl marker locates your target on the scale. The arc changes with the room's reported state and temperature response: orange for corroborated warming below target, cyan for reported cooling, green in the target band and lavender above it. Blue below target means warming is not yet established; Off and unavailable states are muted. Drag the marker or use minus/plus within the thermostat's reported limits. |
| **Temperature-slope ring** | The fine ring around the sphere shows the direction of temperature change from your configured trend source. Warm orange/red tones indicate rising readings, blues indicate falling readings, and green or pale tones indicate a near-flat trend. The accompanying Rising, Falling or Stable label gives the rate and units, so the colour has an explanation. Missing trend data is shown as unavailable. |
| **Dynamic status chip** | The chip adapts to the available evidence: reported Heating, Cooling or Idle; **Heat requested** for VT; or **TRV Open/Closed** with a reported valve percentage when mapped. **Heat enabled** means the mode is selected when activity is not reported. Tap the chip for the overview and the source behind the status. |
| **Status LED** | The small LED summarises connection and readiness: green for the card's ready state, amber when controls or observations need attention, and red when disconnected or unavailable. Tap it to open temperatures, modes, provider details and request status. A press-and-hold opens the registered device's Home Assistant settings, with thermostat details as the fallback. |

### The health status LED

The small LED is a shortcut to the thermostat’s health and request evidence. If something looks wrong, tap it before changing a setting: the overview brings the connection, readiness, provider restrictions and request status together.

| LED | What it means | What to inspect |
| --- | --- | --- |
| **Green** | The card is connected, the thermostat is available and ready, temperature controls pass their checks, and no tracked provider observation or card request needs attention. | The overview still shows the current temperatures, limits, step, provider and reported output. |
| **Amber** | Something needs attention: readiness or temperature-control checks are not satisfied, a tracked provider observation is unknown, unavailable, invalid or stale, or a card request is pending, failed or uncertain. | Read the explanation and request status. A restriction and a lost connection are different conditions; an uncertain request is not confirmation that nothing happened. |
| **Red** | Home Assistant is disconnected, or the selected climate entity is missing, unknown or unavailable. | Check the connection and climate entity before attempting another action. |

Tap the LED to open **Thermostat overview**. Its sections separate temperatures and limits, control source and modes, provider and readiness, activity and confirmation, and temperature-response evidence when configured. Press and hold to open the registered device’s Home Assistant settings; if that device cannot be identified, TI opens thermostat details instead.

The LED describes the evidence available to the card. Green does not verify physical heating, sensor accuracy or continuing control ownership. Each top-row reading has its own status. In the v1.0.2 candidate, a custom panel can show a cutoff as Limiting while the health LED stays green. Tap the cutoff icon for its reason, or the LED for thermostat readiness. Opening the overview sends no thermostat command.

**Clear provider details.** When VT explicitly reports no optional Off reason or Mode reason, the overview shows **None reported**. Missing, unknown, unavailable or malformed observations still need attention. Readiness and command guards are unchanged.

The outer arc, slope ring and activity chip are deliberately independent: the arc combines the room's state with corroborated temperature response, the fine ring shows measured temperature slope, and the chip reports activity. Idle is a reported activity, not a universal arc colour. A rising temperature slope can continue after the valve closes; the closed TRV does not establish an orange response arc.

**Orange has a specific meaning.** With the optional VT response sources configured, the room must be below its effective target, the current heat request must be accepted, and fresh room and trend readings must agree that it is warming. An open valve or a heating request alone is insufficient. When those observations expire, the arc returns to blue and the LED overview explains why. Standard thermostats and cards without response mappings retain the temperature comparison and reported cooling colours; they do not invent accepted-output evidence. [Response setup and colour meanings](https://github.com/senyo888/thermal-intelligence/blob/main/docs/card-configuration.md#temperature-response-arc).

The staggered glint of the small lights around the dial and the slope ring's gentle breathing preserve the original glass-and-light character. They add depth without replacing readable values or status text, and respect reduced-motion preferences.

<table>
  <tr><th>TRV open · rising</th><th>TRV closed · still rising</th></tr>
  <tr>
    <td valign="top" align="center"><img src="https://raw.githubusercontent.com/senyo888/thermal-intelligence/main/assets/presentation/trv-open-warming-example.png" alt="Anonymised TI example showing 19.9°C, rising temperature and TRV Open at 100%" width="260"></td>
    <td valign="top" align="center"><img src="https://raw.githubusercontent.com/senyo888/thermal-intelligence/main/assets/presentation/trv-closed-rising-example.png" alt="Anonymised TI example showing 19.4°C, a blue outer arc, orange slope ring and TRV Closed at 0%" width="260"></td>
  </tr>
</table>

*Anonymised installation examples, with source builds unrecorded. The right-hand card shows why these indicators are independent: a closed valve and a rising room temperature can occur together. Neither image alone proves physical heat delivery.*

### Your readings, arranged your way

Each configured icon combines a compact reading with colour that follows its meaning. Humidity follows your display bands; window, presence and motion distinguish **Open/Closed**, **Home/Away** and **Detected/Clear**; supported presets retain their own Frost, Eco, Comfort and Boost colours. Active, inactive and unknown observations receive distinct treatments, with missing information muted.

The combined control indicator puts a reported owner and its applicable preset or last confirmed Schedule mode in one place. In v1.0.1, the larger icon glows softly when its source is confirmed. For Schedule with Eco, the calendar glows behind the green leaf. In forced-colours mode, the icon identifies the source without a glow. A stale source or a hand marking an earlier card action stays unlit. Open the indicator to inspect the evidence. The history-marked hand records a confirmed action from this card. An ordinary hand can identify a controller reporting Manual. [Choose the icon and map its source](https://github.com/senyo888/thermal-intelligence/wiki/Configuration#arrange-the-top-row).

Choose which readings appear, their order, labels and icons for each card. Humidity, temperature, valve position and provider features can sit beside the room name without filling the main dial with detail. Tap a reading for its focused panel or Home Assistant source details. The compact VT lock indicates its reported state and opens [Lock/Unlock controls](https://github.com/senyo888/thermal-intelligence/blob/main/docs/lock-control.md) for verified administrators when supported.

**Humidity colours belong to each card.** New cards use four boundaries for too dry, the start and end of the good range, and too wet. The five bands run from blue through amber and green to amber and red. Older cards with two saved limits show below, within or above that range. In the dashboard editor, open **Humidity display** to edit the limits or switch to four markers. Tap the humidity reading to see its band and preview a change. You can copy that draft or save your settings through the dashboard editor. These colours only change how humidity looks on this card.

<details>
<summary>Explore window details and administrator lock controls</summary>

<table>
  <tr><th>Window details</th><th>Administrator lock controls</th></tr>
  <tr>
    <td valign="top" align="center"><img src="https://raw.githubusercontent.com/senyo888/thermal-intelligence/main/assets/presentation/window-detection-example.png" alt="Window detail panel showing Closed, bypass Off, Frost temperature action, delays and reported valve opening" width="280"></td>
    <td valign="top" align="center"><img src="https://raw.githubusercontent.com/senyo888/thermal-intelligence/main/assets/presentation/lock-controls.png" alt="Administrator lock dialog for a locked synthetic thermostat with an explicit Unlock thermostat action" width="280"></td>
  </tr>
</table>

The window panel separates detector state, configured response and reported valve opening. The lock dialog exposes the provider's scope and explicit action; a code field appears only when VT reports a configured code. [Lock behavior and limits](https://github.com/senyo888/thermal-intelligence/blob/main/docs/lock-control.md).

*Left: anonymised installation example, source build unrecorded. Right: actual beta.2 component with synthetic data and no configured code.*

</details>

### Open only the controls you need

The chevron reveals **Controls & features**: the thermostat's supported HVAC modes and presets, fan or swing choices where advertised, and relevant provider and telemetry details. VT can also expose its preset-temperature comparison, Follow setting information and configured feature observations. Top-row icon settings are available here too. Tap the centre temperature to open the thermostat's native Home Assistant details.

This keeps occasional settings close without putting every control on the everyday face of the card. Home Assistant and the selected thermostat remain in charge.

<details>
<summary>Explore expanded controls and preset details</summary>

<table>
  <tr><th>Expanded controls</th><th>Preset detail</th></tr>
  <tr>
    <td valign="top" align="center"><img src="https://raw.githubusercontent.com/senyo888/thermal-intelligence/main/assets/presentation/thermostat-expanded.png" alt="Actual beta thermostat with Controls and features expanded" width="280"></td>
    <td valign="top" align="center"><img src="https://raw.githubusercontent.com/senyo888/thermal-intelligence/main/assets/presentation/preset-details.png" alt="Actual beta preset detail panel with reported Eco, Comfort and Boost temperatures" width="280"></td>
  </tr>
</table>

*These captures show the beta.2 component with synthetic data. The response-arc guide above explains the behaviour in v1.0.1.*

</details>
