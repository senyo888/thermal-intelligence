# Card configuration

Since v1.0.2, the card supports [status panels and Versatile Thermostat v12 Follow observations](status-panels.md).

This reference covers the [v1.0.3 Thermostat card](v1.0.3.md). For a guided first room, follow the [settings walkthrough](wiki/Configuration.md). If your picker shows **· RC** or **· Beta**, check the installed version before choosing an [earlier version’s guide](migration.md).

## What you need

Choose a Home Assistant `climate.*` entity for the room. For the dial, check that it reports current temperature and a target or target range in Home Assistant. The card uses the thermostat’s advertised modes and limits. Seeing the right current temperature is a good first checkpoint before mapping anything else.

| What you want | Minimum source |
| --- | --- |
| Thermostat dial and controls | A compatible climate entity. Automatic provider selection uses the Home Assistant entity registry. VT must also report ready for dependent controls. |
| Humidity or valve position | A humidity sensor or valve-opening sensor reporting a number from 0 to 100 with unit `%`. Map each to its own field. |
| Rising or falling temperature | A numeric temperature **rate** from a sensor, such as `°C/h` or `°F/min`. If you need to create a rate sensor, follow the [walkthrough](wiki/Configuration.md#set-up-temperature-response). |
| Extra indoor or outside temperature | A typed temperature observation from a sensor or a weather entity with both temperature and unit attributes. It adds a reading alongside the dial. |
| Confirmed owner, House policy or Schedule mode | An entity or attribute from the controller that reports the accepted value. Leave the mapping empty if you have no such source. |
| Orange response arc on VT | VT’s actual room sensor, matching recent slope and confirmed native target or supported TRV output. The [response setup](#temperature-response-arc) covers both routes. |

For the smallest usable configuration, replace the example with your own climate entity. The picker reads **Thermal Intelligence Thermostat**. The picker and card exports use the YAML type below. Saved cards using `custom:thermal-intelligence-beta-card` continue to work.

```yaml
type: custom:thermal-intelligence-thermostat
entity: climate.example_room
```

The card reads state during setup and preview. Your thermostat provider keeps regulating the room and running its schedules. [Provider contracts](provider-contracts.md) · [Command behaviour](command-contract.md)

## Visual configuration

Open the dashboard menu, choose **Edit dashboard**, then **Edit** on this card. **Save** keeps the accepted configuration; **Cancel** keeps the previously saved settings.

1. In **Thermostat**, select a climate entity and provider mode. Set the name, background and activity/detail visibility.
2. In **Readings and icons**, use **Top row icon settings** to select and order visible readings, and map trend, humidity and valve sensors. Preview each header icon, value, status and source. **Custom telemetry & features** and **Optional telemetry** retain their full fields, ordering and preset associations.
3. **Outside temperature** adds an explicitly selected temperature sensor or weather entity. It leaves the indoor dial unchanged. If **Add outside reading** shows a validation error, correct the indicated field in the card’s YAML, then add the source again. Your existing mappings stay in place. If the selected source disappears or a sensor stops reporting a temperature unit, choose a source again. **Find VT sources** lists verified suggestions; each needs a deliberate **Use this source** action.
4. In **Humidity display**, drag the four markers on one colour bar or enter exact percentages below it, inspect the gradient and current reading, or reset the guides. Legacy low/high guides remain two labelled fields; reset preserves unknown nested preferences.
5. In **Optional switch control**, search by friendly name or entity ID, select the exact switch, and enroll it separately. Searching alone changes no configuration.
6. **Preset display labels**, **Temperature response** and **Advanced display settings** retain preset labels, response mappings and the fallback temperature step.

The runtime **Top row icon settings** page provides the same icon selection and ordering controls, a draft preview, and **Copy configuration**. The **Readings and display** panel explains the general editor route and shows current readings. Its collapsed **Advanced draft and export** retains the full local editor and copy/export tools. The humidity panel shows the saved guide and history, with its original draft controls under the same disclosure. Runtime icon, advanced display/export and humidity drafts do not save dashboard configuration. Closing them discards unsaved edits; copy a valid draft into Home Assistant’s card editor to keep it.

Fields validate before emitting an accepted configuration. An incomplete or invalid draft shows an error and leaves the card on its last accepted configuration. The no-climate scenario remains a usable setup state. Configuration belongs to each card instance; editing one card does not update other copies.

Rejected edits to an enrolled switch label or icon restore the displayed saved value and explain the rejection before another field can be saved. Accepted optional-control data is copied at `setConfig`; later mutation of the caller's mapping does not change the active card until another explicit configuration update.

Dialog drafts copy configuration data without evaluating JavaScript getters or serialization hooks. Unknown plain data stays intact. If a configuration contains values that cannot be copied safely, dialogs keep working, the accepted configuration stays unchanged, and display/humidity export is disabled with an explanation. Edit that card in Home Assistant rather than exporting a partial configuration.

The YAML below describes the same configuration contract. The preview shows the normalized configuration as JSON; it does not include a YAML importer. Type and schema version are managed by the card and editor rather than exposed as ordinary display settings.

## Guided VT sources or manual mappings

On a VT card, **VT readings** lets you expose observations from the selected thermostat with a checkbox. For an entity or feature mapping, **Find VT sources** checks the thermostat’s registry identity and configured features. Review the suggested value and choose **Use this source**. A disabled slope sensor or ambiguous match needs attention in Home Assistant. Already mapped sources keep their place.

For independent sensors or a standard thermostat, choose the exact entity under **Readings and icons**. Use **Custom telemetry & features** for a named value with an optional icon or preset association. Use **Optional telemetry** for a reading with a defined type, attribute, unit or maximum age. Preview a value you recognise, save, then tap the icon on the finished card. You can mix explicit mappings with VT readings.

## Top row icon settings

Expand **Controls & features**, then choose **Top row icon settings**. Primary icons are existing mapped readings; VT readings are optional observations from the selected provider. Check a reading to include it, then drag its handle, use its arrow buttons, or focus the handle and press Up or Down. Presets and control source come first, including readings linked to a preset. Primary icons follow, then VT readings. The preview reflects the draft. Each card can keep up to 256 hidden icon keys. If you try to hide one more, both the card dialog and the dashboard editor restore the checkbox and keep your previous choices. Show a hidden icon to make room for another. If hidden sources are gone, open the card’s YAML editor and remove their unused keys from `header_icons.hidden`. The saved order also holds up to 256 keys. You can remove obsolete entries from `header_icons.order` there. Preset icons still appear only when their exact preset is selected.

Hiding or moving an icon changes only the header. It preserves sensor mappings, their priority, preset controls, expanded source details, the dial and response evidence. The lock indicator and health LED remain independent. Display keys follow source, type and preset identity, with separate occurrences for duplicate rows; source renaming does not reset visibility or order. Source replacement creates a different reading key.

**Add reading** appends a custom reported entity value to the draft. **Advanced configuration and export** carries the draft into the full editor for typed sources and other settings. Export alone does not save anything.

Save icon choices through **Edit dashboard → Edit this card → Readings and icons → Top row icon settings**, then choose Home Assistant’s **Save**. Home Assistant owns the selected card and persistence.

The runtime page is a draft workspace. **Copy configuration** copies the complete draft for this card’s configuration editor; if clipboard access is unavailable, the text opens selected for manual copying. Copying does not save or update the live card. Cancel discards the draft. The runtime page never looks up or rewrites dashboard storage, so matching, stale or template-generated copies cannot redirect a save to another card. Advanced export remains available.

[View the top-row settings in a synthetic room](../assets/presentation/v1-top-row-settings.png).

### Optional VT readings

| Selection key | Display |
| --- | --- |
| `temperature_seen` | Time since VT last received room-temperature evidence |
| `energy` | Estimated accumulated energy; no billing period inferred |
| `power` | Estimated mean power |
| `device_power` | Configured device power, distinct from measured consumption |
| `window`, `window_auto` | Separate physical-input and automatic window states |
| `motion`, `presence` | Accepted Motion and Presence states, with their distinct meanings |
| `power_management` | Provider-reported power limiting |
| `follow` | Legacy Follow underlying target, or verified VT 12 plugin Follow device changes; read-only. [Setup](status-panels.md#follow-on-vt-12). |
| `humidity` | Explicit humidity mapping or provider-declared humidity source |
| `external_temperature` | Outside temperature last accepted by VT, with its own receipt time |
| `auto_start_stop` | Configured/enabled state and automatic-stop detection |

All are opt-in and require VT identity or an explicitly selected VT adapter. Missing inputs, configuration flags and units remain unknown, unavailable or invalid. Explicitly disabled humidity and its configured freshness limit remain effective; a failed sensor never triggers a fallback. Energy/power use the provider’s live units and retain their estimated/configured labels. Temperature-report age uses VT’s receipt timestamp, not an unrelated thermostat update.

Tapping a displayed VT icon opens its current observation and available provider details, including window delays/bypass/action, motion delays/presets or power limits. **Open VT device settings** exposes Home Assistant’s existing provider settings route; TI does not edit those settings. See the [source contract](provider-contracts.md#optional-vt-header-readings).

<a id="before-moving-to-vt-13-alpha"></a>

### Before moving to VT 13

Upgrading from VT 12 to [VT 13.0.0](https://github.com/jmcollin78/versatile_thermostat/releases/tag/13.0.0) removes the old Auto Start/Stop, heating failure and Auto Fan settings. This migration also applies to [13.0.0-alpha1](https://github.com/jmcollin78/versatile_thermostat/releases/tag/13.0.0-alpha1). Keep a backup of the provider configuration and record the options you use. Check each optional plugin and any mapped sensors after migration. A missing Auto Start/Stop report leaves the reading **Unknown**. If Home Assistant cannot confirm the same thermostat throughout a switch lookup, the shortcut stays closed. Each registry request has a ten-second limit. After a timeout, try again in the same dialog or check Auto Start/Stop in the VT device settings. A removed sensor can leave its saved mapping **Unavailable**. TI keeps your mappings and does not install plugins or change provider settings.

The [VT Dashboard 0.5.0-beta1](https://github.com/bontiv/vtherm_dashboard/releases/tag/v0.5.0-beta1) configuration editor treats VT 11 and 12 as read-only. That restriction applies to Dashboard configuration editing. TI uses the selected climate entity's capabilities and readiness. See [native switch identity](provider-contracts.md#additional-vt-observations-and-native-controls) for the differences between v1.0.2 and the [v1.0.3](migration.md#updating-to-v103).

## Presets, provider and policy icons

The top row uses icons for categorical states, with colour for active states and grey for inactive states. Window Open/Closed uses the corresponding window shape. Hover or press an icon for its name, state, source and available actions. Numerical readings such as outside temperature and humidity retain their values. Missing or invalid observations keep their own status in the details and a small status marker where needed.

Provider, source and preset observations share **one combined control indicator**. A reported VT source can pair the VT mark with the selected Comfort icon; Manual can pair the hand with Eco; House can pair the house with its reported Boost policy. A circled **P** represents another reported Provider, Policy or Other source. These are TI marks, not upstream logos. The combined indicator's details retain provider identity, room preset, House policy and schedule activity as separate facts.

A steady glow around the larger symbol identifies a confirmed control source, even when there is no preset to display. A hand with a history marker records a past adjustment and stays unlit, as do pending and unknown sources. In forced-colours mode, the icon identifies the source without a glow.

Schedule can pair its calendar with an explicitly mapped **last confirmed schedule mode**: Frost, Eco, Comfort or Boost. This supports controllers that apply a numeric target while the thermostat reports preset `none`. The mapping must report accepted intent, not a requested selector or raw timetable metadata. It joins the icon only with confirmed Schedule ownership and a connected, available, ready thermostat in Heat. Its details identify it as the last confirmed mode, not proof that a period or Boost timer is still running. No target-temperature matching or timer inference is used.

Without a schedule-mode mapping, Schedule retains the existing exact selected thermostat-preset display. Once a mapping is configured, missing, invalid, unready, stale or hidden schedule-mode evidence suppresses that badge; it never borrows the thermostat or House preset. When another source is confirmed, a valid schedule reading shows **Not controlling** in the list and its details. If ownership is pending, unknown or stale, those views show the control-source state. **Show Last confirmed schedule mode** controls this badge independently in Top row icon settings.

Clearing **Schedule mode entity** leaves an explicitly disabled mapping and suppresses the badge. Remove the entire `schedule_preset` mapping in YAML to restore the exact thermostat-preset fallback.

The source comes from an explicit mapping reporting **House**, **Schedule**, **Manual**, **VT**, **Provider**, **Policy**, **Other**, **Pending** or **Unknown**. Unknown or degraded evidence from an explicitly mapped source shows only its source/status icon, without a provider, preset or local-action fallback. Without a mapping, the slot shows Unknown unless it is showing the confirmed last card action described below. Provider identity, matching targets and an active schedule do not establish ownership. House pairs only with the mapped effective House policy; it never borrows the room preset or claims that the room has applied that policy.

Advertised Frost, Eco, Comfort and Boost supply the room-preset part only while connected and ready in Heat with that exact preset selected. `preset_labels` changes its display label, not the provider value. Existing preset-temperature mappings remain available in the combined details and **Preset temperatures** chart. A visible mapping takes precedence over the built-in preset option; hiding it leaves the built-in option available. **Show Combined control indicator** hides the whole slot, using the existing `control:ownership` visibility key. Individual preset and House choices control which preset can join it. Provider identity and schedule activity remain in details rather than occupying separate slots.

After a temperature adjustment from this card is acknowledged and its target observed, the combined slot can show a hand with a small history marker. This identifies the **last confirmed card action**, not continuing Manual ownership. Its accessible name and details retain Unknown ownership. It retires on a new request, changed target/mode/preset, lost readiness, session/configuration change or detachment. An explicit control-source mapping takes precedence, including when that source is unknown or unready. A reported Manual owner uses the hand without the history marker.

Use **Control source, House policy and schedule** in the card editor to map these optional observations:

```yaml
control_source:
  entity: sensor.example_control_source
  climate_attribute: climate_entity
  ready_attribute: intent_ready
house_preset:
  entity: sensor.example_effective_policy
schedule:
  entity: schedule.example_room
schedule_preset:
  entity: sensor.example_control_source
  attribute: mode
  climate_attribute: climate_entity
  ready_attribute: intent_ready
  clear_attributes: [transaction_token, storage_problem]
```

Each mapping accepts `entity`, optional `attribute` (otherwise the entity state), `climate_attribute` (must equal the selected thermostat), `ready_attribute` (must be literal `true`) and `max_age_seconds`. Use binding/readiness fields for a backend contract that exposes them. Add an age limit only when the source defines one: a confirmation timestamp is not necessarily a heartbeat. Missing, stale, invalid and unavailable reports remain distinct. Unknown fields survive edits.

Optional `clear_attributes` lists up to 16 own-property paths that must each exist and be literal `null`. Use it only for contract-defined pending/error fields; missing, false or non-null values do not pass. The visual editor exposes these as comma-separated **clear attributes**. The example assumes a source whose ownership/readiness report already validates its recorded intent against the selected thermostat; the mapping does not install or create that controller.

House preset reads Frost/Eco/Comfort/Boost from the effective policy source; it does not infer that a room follows House. Avoid mapping a command selector that retains the last requested action. Schedule activity accepts on/off, active/inactive or booleans and remains separate from Schedule ownership. TI creates no schedules, policy writers or Hold behavior.

## Expanded controls

Quick presets come first, followed by Mode and any other advertised climate choices. **Preset temperatures** and **Top row icon settings** share the next row on both VT and standard cards. Compact **Readings**, **VT settings** (or **Thermostat**) and **Card settings** buttons keep less frequent actions available. Readings includes hidden top-row observations; humidity display settings and advanced export remain accessible through their existing dialogs.

## Top-level options

| YAML key | Visual field | Default | Accepted value and behavior |
| --- | --- | --- | --- |
| `type` | Managed by the card | `custom:thermal-intelligence-thermostat` | This exact card type. Include it in a complete YAML configuration. |
| `schema_version` | Managed by the card | `1` | Numeric `1` (existing cards) or `2` (explicit optional-control enrollment). Unsupported versions are rejected. |
| `entity` | Thermostat entity | Empty string | A `climate.*` entity ID. Empty is the safe setup state. Entity names do not establish provider identity. |
| `adapter` | Provider | `auto` | `auto`, `standard` or `vtherm`; see identity rules below. |
| `name` | Card name | No override | Plain text. When omitted or empty, use the entity's friendly name, then its entity ID. |
| `background` | Background | `blue` | `blue` (Midnight Blue), `plum` or `black`, preserving the existing TI palettes. |
| `show_activity` | Show activity | `true` | Boolean. Show the measured trend and reported output summary, with their distinct sources. |
| `show_details` | Show details | `true` | Boolean. Show the compact **Readings** button in expanded **Controls & features**. Provider details remain in the LED overview; displayed top-row icons still open their details. |
| `step` | Temperature step override | Unset | Finite positive number, used only when the provider omits `target_temp_step`. It does not override a reported provider step. |
| `preset_labels` | Preset display labels | `{}` | Object mapping exact provider preset values to plain-text display labels. Does not add capabilities or change service values. |
| `trend_entity` | Optional trend entity | Unset | Explicit `sensor.*` temperature-trend source; reported units are required. |
| `humidity_entity` | Optional humidity entity | Unset | Explicit `sensor.*` humidity source; finite percentage from 0 to 100 with unit `%`. |
| `valve_position_entity` | Optional TRV opening sensor (%) | Unset | Explicit `sensor.*` valve-position source; finite percentage from 0 to 100 with unit `%`. |
| `features` | Custom telemetry & features | `[]` | Ordered portable named observations for the header and expanded features; fields below. |
| `telemetry` | Optional telemetry | `[]` | Ordered list of explicit source rows; see fields and kinds below. |
| `vt_telemetry` | VT readings | `[]` | Opt-in provider observations listed below; selecting one never enables a VT feature. |
| `control_source`, `house_preset`, `schedule`, `schedule_preset` | Control source, House policy and schedule | Unset | Optional read-only ownership, effective House policy, schedule activity and last-confirmed schedule-mode mappings described above. No scheduling or ownership commands. |
| `header_icons` | Top row icon settings | No overrides | Display-only `hidden` and `order` arrays of reading keys, maintained by the editor. Unknown nested fields remain intact. |
| `response_arc` | Temperature response | Unset | Select a room sensor, one output confirmation route, optional heat-source thermostat and freshness window. See [response setup](#temperature-response-arc). |
| `mapped_controls` | Optional switch control | Unset | Explicit schema-2 enrollment of one eligible switch paired with a registered standard thermostat. See [switch setup](optional-switch-control.md). |
| `humidity_bands` | Four humidity guide boundaries, or explicit legacy low/high | Original `30/40/60/70` guides | `{dry_below, good_min, good_max, wet_above}` requires ordered integers within 0–100. Existing `{low, high}` remains an explicit legacy format. Local display classification only; details below. |

Names, labels, units and preset keys must be plain text without markup delimiters or control characters. Optional numbers use YAML numbers, not quoted numeric strings. Boolean options use `true` or `false`. Clear an optional setting by omitting it; `null` is not a substitute for a valid recognized value.

See [Optional switch control](optional-switch-control.md) for the visual editor, explicit `mapped_controls` schema, eligibility, confirmation and rollback. Ordinary editor saves do not enroll an existing card.

Unknown top-level options, unknown fields within feature/telemetry rows, and unknown fields within `humidity_bands` survive normalization and editor round trips. Preservation does not make an unknown option operational. The editor patches the selected field instead of rebuilding a reduced configuration. There are no implicit private entity bindings or shared card settings.

The earlier local preview's `theme` option is no longer the appearance control. A previously saved valid `auto`, `light` or `dark` value is retained as inert legacy data; it does not select the source UI's background. Choose `background` explicitly or accept Midnight Blue. See [local migration](migration.md#version-notes).

## Provider selection and temperature behavior

`auto` requires matching entity-registry evidence. While the registry lookup is pending or unavailable, an automatically selected provider cannot enable controls. An explicit `standard` or `vtherm` choice can identify an unregistered entity, but it cannot override conflicting registry evidence. A registry-identified VT always retains VT readiness restrictions, even if the configuration requests `standard`.

Identity lookup is tied to the active connection, socket and user session. A session change invalidates the previous lookup; reconnecting retries identity checks without replaying commands. Remembered VT restrictions stay scoped to their connection, preventing an unavailable lookup from silently relaxing a known provider's readiness requirements.

Where cached evidence is eligible, matching frontend registry metadata can restore controls after a failed lookup. Otherwise, later Home Assistant updates normally allow two more reads after delays of one and two seconds. There is no background retry loop. After a third failure, a [corrected VT identity](provider-contracts.md#vt-registry-correction) can justify one final check if the dashboard corrects the conflicting fields and a fresh mapping lookup confirms the replacement. TI never sends a thermostat command during recovery.

When a standard thermostat offers only a temperature range and the dashboard omits the integration name, TI listens for registry changes and checks the thermostat again. **Retry verification** appears only if Home Assistant has already verified that thermostat and three attempts to start the listener or three subsequent registry checks have failed.

If the integration name disappears after a successful check, **Retry verification** can still appear for the same thermostat. The button stays available when the same name returns. The name alone cannot confirm the thermostat. Choose it to try the failed step once. If the listener is already active, the card requests only a fresh identity check. Controls stay paused until verification succeeds. If the first identity check never succeeded or the button is missing, reconnect the dashboard once Home Assistant is available.

VT requires literal boolean `is_ready: true`. Unknown readiness, initialization in progress, applicable user locking, an unavailable climate entity or a disconnected session disables dependent controls. The model does not relax these restrictions to make a control appear usable.

The dial and target controls follow Home Assistant’s configured temperature unit (`°F` or `°C`). To use Fahrenheit, choose US customary in Home Assistant’s regional settings or set its temperature unit to Fahrenheit while keeping metric units elsewhere. An independent outside reading keeps its reported unit. [Home Assistant units and overrides](https://www.home-assistant.io/integrations/homeassistant/)

Limits, targets and advertised step come from the climate entity. If no step is advertised, `step` supplies a fallback; if neither exists, the display increment is `0.5°C` or `1°F`. A malformed advertised step does not silently fall back. The details view identifies the step's source.

The card quantizes target edits to the valid step grid within the provider limits. A range edit preserves the other endpoint and cannot cross it. Home and End choose the first and last feasible step for the selected endpoint. If a provider reports an off-grid sibling, the draft still respects it, but the final request remains blocked unless the complete payload satisfies the existing step validation. Unknown units or invalid temperature data disable temperature editing; independently valid mode or preset controls can remain available. No configuration option invents a temperature range, preset, fan mode or swing capability.

Frost is selectable only if the provider advertises its exact preset value. For example, `preset_labels: {frost: Frost}` changes that value's display label; it neither creates Frost support nor maps an unrelated preset to a different service value. Preset `none` and a coincident target temperature do not establish manual ownership or the absence of a schedule.

### Honeywell Lyric

In v1.0.3, the card can show **Lower** and **Upper** targets while Lyric reports Heat or Cool during automatic changeover. If you see **Range · read-only**, open the thermostat overview for details. Home Assistant needs to identify the entity as Lyric. No extra card setting is required.

You can still adjust a normal single target in Heat or Cool. When Lyric reports Auto, shown as **Heat & cool** (`heat_cool`) in TI, you can adjust either end of a valid range.

If an [optional switch](optional-switch-control.md) identifies the thermostat as Lyric first, TI shows the switch state and pauses thermostat adjustments until Home Assistant verifies the thermostat. Selecting **Standard** or refreshing the switch cannot bypass this check. If the results disagree, TI checks the thermostat again. Supported adjustments can resume while the switch is unavailable if both current checks confirm the provider and previously known identifiers. If both checks instead confirm that a disputed device or configuration link was removed, Lyric adjustments stay paused until Home Assistant verifies the thermostat and switch together. See [how TI verifies a changed link](provider-contracts.md#mapped-thermostat-recovery).

If a thermostat using the standard climate adapter changes to or from Lyric under the same entity ID, the card discards unfinished edits and checks the registry again. Controls stay paused until Home Assistant confirms the integration, even if you select the Standard adapter or the conflicting entry disappears. After a card edit or reconnect, a known Lyric thermostat also needs a fresh registry check. Once controls return, start a new adjustment.

When a device ID first appears or changes on a Lyric thermostat, TI pauses controls until it can verify the device. If Home Assistant has already verified that ID, its appearance alone does not end tracking. A missing integration name can still require another check. A new device cannot confirm a request sent to the previous thermostat. Check the current setting before making another adjustment.

If the entire registry entry disappears from the dashboard, TI cancels unfinished edits and pauses controls for a fresh check. An earlier request stays uncertain even if the target later matches. Check the current setting before trying again. TI can still use a thermostat that Home Assistant verifies directly when the dashboard has no cached entry.

If the integration name disappears, TI pauses controls and checks the registry again. A request already sent can still be confirmed if the same thermostat is verified in time. A confirmed replacement can then use its own temperature controls without a reconnect.

In v1.0.3, each thermostat registry check waits up to ten seconds. If it times out, thermostat adjustments stay paused until a fresh check confirms the thermostat. The card ignores late replies. If a device identifier changes or Home Assistant restores a missing integration name during reconnect, TI checks the latest entry once the earlier check finishes or times out. The discarded result does not count as a failed check. After three failed checks, choose **Retry verification** if it appears. Otherwise, reconnect the dashboard.

If Home Assistant updates the thermostat’s label or the thermostat changes which temperature controls it offers, TI can still confirm a pending request after verifying the same Lyric thermostat. The requested mode or target must still be valid. The check does not restart the ten-second timer. If the result is uncertain, check the current setting before trying again. TI never repeats the request.

If you replace a Lyric thermostat with one that only accepts a range, the card can check again when Home Assistant announces the replacement. If Heat or Cool still shows no editable targets, open the thermostat overview once the previous request has finished. The card checks the registry again when the integration name is missing. Opening the overview sends no thermostat command.

## Original source mappings and named features

A configured direct source selects its explicit sensor. If the direct key is omitted, the first matching `trend`, `humidity` or `valve` entry in `telemetry` can supply that surface. An explicitly empty direct key disables that mapping; an invalid or unavailable explicit source never triggers a search for a replacement. The editor clears a direct override by removing its key.

When the same entity state is also configured with the matching typed telemetry kind, its declared label, unit checks and maximum age are reused. This prevents a direct mapping from discarding an age limit already set for that observation. Direct source strings have no implicit freshness timeout. Use a matching typed telemetry row when an age limit is appropriate.

The original `features` array is portable named telemetry:

| Feature field | Default | Meaning |
| --- | --- | --- |
| `entity` | Required | Any exact HA entity ID, or `""` for a disabled setup row. |
| `label` | Source name | Plain-text label; an attribute path's final component is the fallback label for attribute observations. |
| `attribute` | Entity state | Optional dot-separated own-property path. Blank means entity state. |
| `unit` | Reported state unit | Optional unit for an attribute or state lacking metadata; no conversion or reinterpretation of a conflicting reported unit. |
| `icon` | Valid source icon or information icon | Named icon such as `mdi:thermometer`. URLs and markup are rejected. |
| `preset` | Unassociated | Optional exact advertised provider preset value. Associates this source with a preset-temperature reading; it never selects the preset or changes its temperature. |

Feature values can be finite numbers, reported text or booleans. Booleans display as **On**/**Off**. Missing, unknown and invalid evidence retains its status. Feature entity names and matching temperatures do not select presets, establish ownership or discover helper contracts. A mapped feature remains an observation; it does not become a service control.

Preset associations require a finite numeric reading and a reported or explicit `°C`/`°F` unit matching the selected climate display unit. No conversion is applied. An attribute source needs an explicit unit. One source may be associated with each exact preset; duplicate associations are invalid instead of choosing one. Unadvertised saved associations remain editable and report unsupported. All supported associated readings remain available for comparison, but a header indicator appears only while connected and ready in **Heat**, with that exact advertised preset selected. Off, other modes, unknown selection and disconnected states suppress preset indicators. Preset `none` and a target matching a preset temperature do not activate an indicator. Unassociated features remain independent observations.

For example, this mapping is explicit and portable; the synthetic number entity must exist in the chosen fixture or installation:

```yaml
type: custom:thermal-intelligence-thermostat
entity: climate.example
features:
  - entity: number.example_comfort_temperature
    label: Comfort
    preset: comfort
    icon: mdi:sofa
```

Measured temperature trend retains the existing TI labels and colours. Values within `±0.05°C/hour` or `±0.09°F/hour` display **Stable**; positive values display **Rising**, negative values **Falling**. The original stronger trend colours apply beyond `±2.5°C/hour` or `±4.5°F/hour`. Per-minute readings use the equivalent hourly rate for this display classification and retain their reported unit. This describes measured temperature change only; it is not HI Stability or proof of heating response. The trend surface requires a connected session, an available climate entity, finite current temperature and a valid available trend source. User locks and unknown control readiness do not hide valid observations and still block dependent commands. The historical RC.2 build also required thermostat readiness to display the trend.

**TRV** stands for **thermostatic radiator valve**. An explicitly mapped valve source retains **TRV Open/Closed** and its reported percentage. An open valve does not establish boiler firing or heat delivery. Without a valve mapping, the output summary uses the selected climate entity's reported activity; known VT heating remains **Heat requested**.

When VT explicitly reports a configured lock, its state appears as a small lock/unlock icon beside the card name. Explicitly disabled locking hides the icon and retires a residual locked flag; unknown configuration never clears a reported user lock. Hover text and an accessible label identify the state; a question-mark lock means the state is unknown or unavailable. Verified administrators can tap the icon for the [lock control dialog](lock-control.md); other accounts retain a read-only indicator. No per-card option is needed. User controls follow VT's reported lock scope, and missing state for a configured lock keeps them disabled.

### Temperature response arc

The outer arc follows the canonical TI response design; the fine ring around the sphere remains the independent measured-slope display. Open **Temperature response** in the visual editor to select explicit evidence sources for VT. These settings only read observations and never send heating commands.

| Arc | Meaning |
| --- | --- |
| Orange | Below target, current heat request accepted, and matching recent measurements show ordinary warming. |
| Cyan | The native thermostat reports cooling. A TRV opening observation is not a cooling action. |
| Green | At the effective target through `0.2` display degrees above it. |
| Lavender | More than `0.2` display degrees above the effective target. |
| Blue | Below target; warming is not corroborated, has expired, or is restricted. |
| Muted blue-gray / gray | Off / insufficient valid evidence. |

An Idle chip does not force a particular arc colour. Temperature relative to target, measured slope and reported activity remain separate facts. Tap the status LED or chip for **Temperature response**, including the reason warming is or is not established.

Under **Room temperature sensor**, choose the sensor whose measurement VT uses for this room. Under **Readings and icons**, map the room’s signed rate of change. For a VT response, its value must agree with VT’s own slope. A generic warming/cooling binary sensor cannot supply that rate. For VT over a native thermostat, select **Native thermostat (target confirmation)** and leave the valve and confirmed-output mappings unset. For a TRV path, select **Confirmed TRV output controller** and map the separate valve-position percentage. The confirmed output must implement the [documented acceptance contract](provider-contracts.md#temperature-response-evidence); a generic TRV entity or valve percentage alone is insufficient. An optional **Heat source** adds a Heat-mode check.

```yaml
# Synthetic example: replace every mapping with your own documented sources.
trend_entity: sensor.example_temperature_slope
response_arc:
  room_sensor: sensor.example_room_temperature
  native_thermostat: climate.example_native_thermostat
  freshness_minutes: 10
```

[View the native thermostat mapping in the editor](../assets/presentation/v1-temperature-response.png).

The freshness window defaults to 10 minutes, can be set above zero through 30, and is capped by a valid VT safety delay. The room sensor's last value change and the trend's last update must both be recent. Repeated VT attribute updates do not renew that evidence. Stricter typed telemetry age limits still apply. Orange expires without requiring another HA update, including during a target-marker draft.

VT must explicitly declare an internal temperature unit matching the card's display unit; the room and trend must also use matching units. Restrictions must be known and inactive. Missing, conflicting, rapid or stale evidence does not become orange. Accepted request plus recent warming is an observation, not proof of boiler firing or radiator flow.

Without `response_arc`, the existing display-unit comparison is retained: blue below target, green from target through `0.2` degrees above, lavender further above, and reported cooling/Off/unavailable treatments. Standard climate entities retain this fallback even if response settings are present. Delete the `response_arc` object to return a VT card to that fallback; empty source fields disable those individual evidence mappings. Existing legacy `overview` and `recovery_entity` fields are not activated by this feature.

## Telemetry row fields

| Field | Required / default | Meaning |
| --- | --- | --- |
| `kind` | Required | `temperature`, `humidity`, `trend`, `valve`, `energy`, `power`, `window`, `motion`, `presence`, `power_management`, `follow` or `custom`. |
| `entity` | Required | Exact HA entity ID, or `""` for a disabled row. Any entity domain can supply an observation. |
| `attribute` | Optional; entity state | Dot-separated attribute path, such as `diagnostics.temperature_slope`. Only own properties are read. |
| `label` | Optional; kind label | Display label. Defaults are Temperature, Humidity, Temperature trend, Valve, Energy, Power or Telemetry. |
| `unit` | Optional; reported state unit | Explicit unit for a value that has no state-unit metadata, particularly an attribute. It never requests a conversion. |
| `unit_attribute` | Optional; numeric telemetry kinds | Own-property path to a live measurement unit, such as weather’s `temperature_unit` or VT’s `power_manager.power_unit`. Requires `attribute`; missing or incompatible units are invalid. |
| `max_age_seconds` | Optional; no age limit | Finite positive number. Compares the entity's `last_updated` with observation time. Choose it from the source's reporting behavior. |

The entity's `unit_of_measurement` describes its state. It is not automatically applied to a nested attribute, so typed numeric attribute observations need an explicit unit, or a live `unit_attribute`. If both an entity-state unit and a configured unit exist, they must match. `__proto__`, `constructor` and `prototype` are prohibited attribute-path components.

| Kind | Valid data | Default label |
| --- | --- | --- |
| `temperature` | Finite numeric temperature with `°C` or `°F`; a sensor state must report its actual unit | Temperature |
| `humidity` | Finite percentage from 0 to 100; unit `%` | Humidity |
| `trend` | Finite signed value; `°C/h`, `°F/h`, `°C/hour`, `°C/hr`, `degC/h`, `°F/hour`, `°F/hr`, `°C/min` or `°F/min` | Temperature trend |
| `valve` | Finite percentage from 0 to 100; unit `%` | Valve |
| `energy` | Finite value; `Wh`, `kWh`, `MWh`, `J`, `kJ`, `MJ` or `GJ` | Energy |
| `power` | Finite value; `W`, `kW` or `MW` | Power |
| `window` | `on`/`off`, `open`/`closed`, or boolean; no unit | Window detection: Open / Closed |
| `motion` | `on`/`off`, `detected`/`clear`, or boolean; no unit | Motion detection: Detected / Clear |
| `presence` | `on`/`off`, `home`/`away`/`not_home`, or boolean; no unit | Presence detection: Home / Away |
| `power_management` | `on`/`off`, `limiting`/`normal`, or boolean; no unit | Power management: Limiting / Normal |
| `follow` | `on`/`off` or boolean; no unit | Follow underlying target: On / Off |
| `custom` | Finite number, reported text or boolean; optional unit | Telemetry |

Choose the semantic type in the visual editor to retain the canonical labels, state-dependent window/motion icons and active colours. Open windows and limiting power are amber, detected motion purple, presence at home green and Follow on teal. Inactive readings are muted; unavailable/unknown/invalid/stale observations stay gray. Energy is a cumulative reading, not an activity colour. No type is inferred from a source name or chosen icon.

Tapping these icons opens a focused read-only panel with the same state, observation status, source and a short explanation. Categorical panels omit measurement units. Selecting an icon never enables a VT feature. A mapping to a known VT's window, automatic-window, motion, presence or power-management state checks the corresponding provider configuration flag: false means **Not configured**; absent flags stay unknown.

For example, select `kind: window` and an explicit window binary sensor. To display VT's own window detector instead, select the thermostat entity with `attribute: window_manager.window_state`. These are distinct sources; the card does not treat a separate sensor as proof that VT's window protection is enabled.

### VT Presence and Motion are different features

VT **Presence** selects the home or away temperature for the selected preset. It is intended for household presence; its configured input can be a `person`, `binary_sensor` or `input_boolean`. VT 10.5.1 accepts `on`/`home` as present and `off`/`not_home` as absent. A room occupancy sensor can supply that input, but then its room occupancy drives the home/away temperature choice. A manual target (`none`) is not replaced by an away preset temperature.

VT **Motion** is intended for a room's motion or occupancy sensor. It selects the configured motion/no-motion temperatures only while the **Activity** preset is selected, after VT's configured detection and inactivity delays. When Presence is also configured, Activity uses the home or away version of that selected temperature. In other presets, the motion indicator can change without changing the target.

Map `presence_manager.presence_state` or `motion_manager.motion_state` on the VT entity to show VT's accepted feature state. A directly mapped binary sensor shows the raw input instead, potentially before VT's delay has elapsed. Home/Away is a temperature-selection label, not proof of whole-house occupancy, control ownership or alarm state.

For exact VT window/motion/presence manager mappings, TI also checks the input entity ID explicitly reported by that manager. A missing, unknown or unavailable input prevents an old retained detector state appearing as a current reading. The popup explains the input failure; it does not alter VT's control or substitute the raw sensor for the accepted state. Automatic window detection has no physical input dependency. Other telemetry mappings keep their explicit source contract.

These semantics were checked against the installed version's [Presence documentation](https://github.com/jmcollin78/versatile_thermostat/blob/10.5.1/documentation/en/feature-presence.md), [Motion documentation](https://github.com/jmcollin78/versatile_thermostat/blob/10.5.1/documentation/en/feature-motion.md). TI's observation labels also accept `away` and booleans; that does not extend VT's own accepted input states.

A missing entity or expected attribute is unavailable. Provider `unknown` values remain unknown; incompatible units or malformed numeric values are invalid. A blank entity is disabled. With an explicit maximum age, old data becomes stale and a missing or future timestamp makes freshness unknown. Without a maximum age, the card does not invent a timeout. `last_updated` is an HA entity-update timestamp, not proof of when a physical sensor sampled its environment.

Each source degrades independently. Missing humidity does not disable temperature control. A reported valve percentage is not proof of heat delivery, and a trend is not a prediction. These observations do not create a new controller or writer.

Each displayed row identifies its configured entity and optional attribute path alongside its status. This attribution remains distinct from the row's display label and from any local humidity-band classification.

## Outdoor temperature and verified source suggestions

The outside helper lists temperature sensors and weather entities; you decide which source measures outdoors. A weather mapping uses its scalar temperature and live unit, not its condition string:

```yaml
telemetry:
  - kind: temperature
    entity: weather.example
    attribute: temperature
    unit_attribute: temperature_unit
    label: Outside
```

Only finite numeric values and `°C`/`°F` units are accepted. Unit changes are followed without conversion; a conflicting explicit unit, lost metadata, boolean or nonnumeric value is invalid. This observation never supplies a target, control permission or indoor dial reading. Rollback to v0.1.0-rc.3 or earlier requires the previous compatible configuration as well as its module.

**Find VT sources** reads the entity registry when selected. A slope suggestion requires one enabled VT temperature-slope sensor associated with the selected thermostat’s config entry and device; names alone are not evidence. Humidity and accepted feature states need explicit provider declarations. Existing mappings, including explicitly disabled direct sources, stay unchanged. Each adoption rereads the registry and rejects changed identity, session, configuration or unavailable data. Disabled sensors stay disabled; configure them in Home Assistant if desired. No suggestion is selected automatically.

The editor withholds provider-dependent accepted feature interpretation until its identity has been checked. Independent raw sensors retain their own status. An HA entity-update timestamp is not a physical sample timestamp; no freshness interval is invented for slowly changing slope values.

## Complete synthetic example

This example uses entity IDs present in the bundled fixture. All identifiers are synthetic. It exercises the implemented top-level settings and every telemetry-row field without requiring extra entities:

```yaml
type: custom:thermal-intelligence-thermostat
schema_version: 1
entity: climate.fixture_thermostat
adapter: auto
name: Example thermostat
background: blue
show_activity: true
show_details: true
step: 0.25
preset_labels:
  none: No preset
  eco: Eco
  comfort: Comfort
  frost: Frost
humidity_bands:
  dry_below: 30
  good_min: 40
  good_max: 60
  wet_above: 70
trend_entity: ""
humidity_entity: sensor.fixture_humidity
valve_position_entity: sensor.fixture_valve
features:
  - entity: climate.fixture_thermostat
    attribute: hvac_action
    label: Provider activity value
    icon: mdi:radiator
telemetry:
  - kind: humidity
    entity: sensor.fixture_humidity
    label: Reported humidity
    unit: "%"
    max_age_seconds: 300
  - kind: valve
    entity: sensor.fixture_valve
    label: Reported valve position
    unit: "%"
```

The fixture advertises its own temperature step, so the example's `step: 0.25` remains a fallback. Its preset list is synthetic and does not imply that every real standard thermostat supports Frost. The maximum age deliberately makes the humidity observation stale if it is not refreshed within five minutes, including when selected through `humidity_entity`. Trend is explicitly disabled in this example; select a suitable synthetic trend sensor in the editor to exercise that surface.

For an empty setup state, the minimal configuration is:

```yaml
type: custom:thermal-intelligence-thermostat
entity: ""
```

For an explicit provider configuration, set `adapter: standard` or `adapter: vtherm` in a valid configuration. Changing that option configures presentation and validation only; it does not initialize, switch or reconfigure the underlying integration.

## Display preferences and operating limits

The original humidity guides use four strictly increasing integer boundaries: `dry_below: 30`, `good_min: 40`, `good_max: 60`, `wet_above: 70`. Omitting `humidity_bands` uses those defaults. Values below `dry_below` are **Too dry** (blue); from that boundary to below `good_min` are **Low humidity · warning** (amber); from `good_min` through `good_max`, inclusive, are **Good range** (green); above `good_max` through `wet_above`, inclusive, are **High humidity · warning** (amber); higher values are **Too wet** (red). Thus `30%` is low, `40%` and `60%` are good, and `70%` is high. Unavailable, invalid or stale readings have no valid classification and remain gray.

An existing `humidity_bands: {low: 35, high: 65}` retains the explicit legacy three-band format: below, within both inclusive bounds, or above. The editor identifies that format and offers an intentional reset to the original four boundaries. The formats cannot be mixed, and no automatic conversion invents the two missing boundaries. Unknown nested fields survive edits and reset. Canonical boundaries require integers; legacy bounds retain their finite numeric contract `0 ≤ low < high ≤ 100`.

All humidity colours are **Local display band** preferences. They are not HI seasonal targets, Stability, lanes, controller reasons or safety thresholds. This card has no automatic HI contract or HI service path.

Activity is kept separate from mode, preset and ownership. Standard `hvac_action` is integration-reported activity; VT `heating` is presented as **Heat requested**, with physical heat delivery unverified. To show who controls the room, map `control_source` to the entity or attribute that reports the owner. The card shows the reported owner when the source is available, passes its configured checks and reports a recognised value. If the mapping is empty, the report is unavailable or a value is unrecognised, ownership is **Unknown**. Provider identity, presets, matching targets and an active schedule do not identify the owner.

When details are enabled, applicable VT regulation observations include the provider's climate regulation mode/internal target or proportional function/demand and requested valve opening. These are read-only, type-gated observations with their own sources and availability states. The internal target retains its provider-declared unit, and requested valve opening is distinct from a measured valve-position source. See the [VT detail contract](provider-contracts.md#activity-and-vt-details) for exact paths and limitations; there is no regulation-setting control in this card.

Only deliberate runtime controls may request a supported service. Setup, visual editing, preview, configuration saves, rendering and reconnection do not request heating writes. Requests retain their captured target; acknowledgement, matching state and physical behavior are distinct. Successful actions do not leave a message below the card. An issue notice disappears after ten seconds; unresolved request issues remain amber on the LED, with details available by opening the thermostat overview. Disconnected or unavailable thermostats remain red. Notice expiry never retries a request or clears its underlying status. See the [command lifecycle](command-contract.md) for exact behavior.

Mouse and keyboard temperature drafts share context checks. A concurrent target, unit, mode, provider, readiness, configuration or session change cancels the draft instead of sending an edit derived from outdated context.

See [Compatibility](compatibility.md) for authenticated Home Assistant checks and the remaining HACS, physical-device and heating-response limits.

<details>
<summary>For contributors: run the synthetic preview</summary>

## Run the synthetic preview

Use Node.js 22 or newer. Run the following commands from a clean checkout of [v1.0.3](https://github.com/senyo888/thermal-intelligence/tree/v1.0.3).

```sh
npm ci
npm run build
npm run preview
```

Open [the local preview](http://127.0.0.1:4173). The server listens on the loopback interface at port `4173`; the page uses local synthetic state and a service recorder. It does not connect to Home Assistant or control physical devices. Stop the server with `Ctrl+C`.

The build writes the self-contained module to `dist/thermal-intelligence.js`. After source edits, run `npm run build` again and reload the page; the preview command does not rebuild or watch source files. If port `4173` is occupied, start a separate port with `TI_PREVIEW_PORT=4174 npm run preview` and open the printed address.

The fixture selector provides standard Celsius, standard Fahrenheit, temperature range with fan/swing, ready VT, initializing VT, unavailable climate and no-climate setup scenarios. Changing the scenario resets its configuration and request recorder. These names describe simulated behavior, not tested provider installations.

The page places the card beside its visual editor. Accepted editor changes update the card and the **Saved card configuration** panel. The **Recorded service requests** panel records deliberate runtime controls. Toggle **Preview / edit safety** to exercise the read-only preview state: configuration changes should remain usable while thermostat controls are disabled. The fixture's service acknowledgement and subsequent matching state are separate events; neither represents physical heating.

Run the repository's synthetic unit checks with:

```sh
npm test
```

This workflow is for local development. Installation, update, rollback and release acceptance are separate work described in [distribution](distribution.md) and [compatibility](compatibility.md).


</details>
