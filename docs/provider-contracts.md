# Provider and observation contracts

<a id="unreleased-follow-plugin-observation"></a>

## Follow plugin observation

When the core Follow attribute is absent, v1.0.3 uses the `vtherm_follow_device_changes` registry platform, the selected VT device and the plugin switch role to verify one eligible source. Multiple matching switches or VT climates on that device are ambiguous. The switch state is read separately; missing or restored state never means Off. A registry subscription precedes the list read, and registry/session changes invalidate old proof. This route is observation only. [Configuration and limits](status-panels.md).

The [v1.0.3 card configuration](card-configuration.md) supports a standard Home Assistant climate entity, optional Versatile Thermostat (VT) response inputs and mapped control-source evidence. The [compatibility record](compatibility.md#103-package) identifies the scenarios exercised on each build.

The adapter references below identify the Home Assistant 2026.10.0 climate API, VT 10.5.1 attributes and the VT 10.6.5 auto start/stop feature. Unit tests use synthetic entities.

## Identity and control eligibility

The card obtains one matching registry entry with the read-only WebSocket request `config/entity_registry/get`. The provider model receives its `entity_id` and `platform`. `versatile_thermostat` identifies VT; other registered platforms use the standard climate adapter. Names, friendly names and the presence of VT-like attributes never identify a provider.

`adapter: auto` remains read-only while registry identity is missing. Explicit `standard` or `vtherm` configuration can select an adapter for an unregistered entity. A mismatched registry entity, or an explicit VT adapter conflicting with a known non-VT platform, disables controls. A known VT registry entry always retains VT restrictions, including when the card configuration requests `standard`.

An available state and a connected Home Assistant session are required for every control. VT additionally requires a literal boolean `is_ready: true`. False, missing, numeric and string values do not satisfy readiness. VT defines readiness as completed startup and initialized underlying devices. A reported lock disables user commands unless locking is explicitly disabled (`is_lock_configured: false`) or `lock_manager.lock_users` explicitly says false. Missing or malformed configuration cannot retire a reported user lock; an explicitly configured lock with unknown state also disables commands. The administrator lock dialog checks eligibility for its own native VT command. Ordinary climate controls still require readiness. See [lock control](lock-control.md).

When `is_lock_configured` is explicitly true, the small lock/unlock icon beside the card name reports VT's `specific_states.is_locked` boolean. It has an accessible label and tooltip. It remains read-only for ordinary users or incomplete capabilities; verified administrators can open a compact dialog and deliberately request a native VT lock/unlock action. Opening the dialog sends no service call. Lock-only explanatory text stays in the overview and accessible status, keeping the collapsed card compact. A configured lock with missing or malformed state displays a question-mark lock; disconnected or unavailable observations cannot display an unlocked state. No icon is added to standard thermostats or an unconfigured VT lock. Lock state and lock scope remain separate: an automation-only lock may be shown while user controls remain enabled.

Each ordinary climate control requires its corresponding entry in `hass.services.climate`. Temperature service availability does not establish preset, mode, fan or swing availability. A failure in optional telemetry does not disable otherwise valid climate commands.

VT 10.5.1 declares `specific_states.hvac_off_reason` and `specific_states.hvac_mode_reason` as optional strings. An explicitly present null means **None reported** in provider details and does not create an amber warning by itself. Nonblank reason text is retained. Missing properties, unknown/unavailable sentinels and malformed values remain degraded; no other null observation receives this exception. Loss of the climate entity or connection takes precedence over retained reasons.

## Climate capabilities

| Surface | Required evidence | Service |
| --- | --- | --- |
| Single temperature | `TARGET_TEMPERATURE` feature, finite `temperature`, valid limits, unit and step | `climate.set_temperature` |
| Temperature range | `TARGET_TEMPERATURE_RANGE`; selected in `heat_cool` mode, or when no single-target feature exists; two valid endpoints | `climate.set_temperature` |
| HVAC mode | Nonempty `hvac_modes` list | `climate.set_hvac_mode` |
| Preset | `PRESET_MODE` and nonempty `preset_modes` | `climate.set_preset_mode` |
| Fan | `FAN_MODE` and nonempty `fan_modes` | `climate.set_fan_mode` |
| Vertical swing | `SWING_MODE` and nonempty `swing_modes` | `climate.set_swing_mode` |
| Horizontal swing | `SWING_HORIZONTAL_MODE` and nonempty `swing_horizontal_modes` | `climate.set_swing_horizontal_mode` |

Feature values follow HA's enum: target `1`, range `2`, fan `8`, preset `16`, swing `32` and horizontal swing `512`. Unsupported surfaces remain distinguishable from supported surfaces whose service or current data is unavailable. Option values pass through unchanged. Frost is offered only when advertised; labels can change display text, never the service value. Preset `none`, current mode and coincident temperatures establish neither manual ownership nor the absence of schedules.

The card reports the owner from the mapped `control_source` when the source is available, passes its configured checks and reports a recognised value such as `House`, `Schedule` or `Manual`. With no mapping, an unavailable source or an unrecognised value, the owner is **Unknown**. The source status explains stale, invalid or unavailable reports. Provider identity, presets, matching targets and schedule activation do not establish ownership.

HA serializes climate temperature state values and limits in its configured display unit. The model uses `hass.config.unit_system.temperature`, accepting `°C` and `°F`; it does not apply a second conversion using a provider's native unit. Temperature editing is disabled for an unknown unit, invalid limits or invalid current targets. Valid mode or preset controls remain independently usable.

Input increments prefer the entity's positive `target_temp_step`, followed by the card's optional `step`. If neither exists, the UI uses a display increment of `0.5°C` or `1°F`; `stepSource` exposes that fallback. This is an input convention, not a claim that the provider reported a precision. An explicitly invalid advertised step does not fall back silently. Quantization is anchored to `min_temp` and stays on the last valid step at or below `max_temp`. Range edits preserve the other reported endpoint and reject crossing. No target payload contains `entity_id`; the command coordinator owns the target captured at user intent.

The pure model does not call services. Setup, normalization, preview, editor save/reopen, rendering and reconnection must remain read-only. Dispatch, pending state, late results and observed convergence belong to the command coordinator described in [the architecture](../ARCHITECTURE.md).

<a id="lyric-automatic-changeover-in-development"></a>

### Lyric automatic changeover

When the entity registry identifies `lyric`, Heat or Cool can report both target features, an explicit null `temperature` and two ordered targets within the reported limits. TI displays that pair as read-only. The reported mode stays unchanged. Other controls retain their own eligibility checks. If the current registry row conflicts with a standard adapter’s verified Lyric identity, or now identifies Lyric instead, TI discards the previous identity and pauses climate controls.

Within that session the card requires a fresh `config/entity_registry/get` response matching the entity and the latest reported platform. Removing the conflicting row, changing the card configuration or selecting an explicit adapter cannot restore the old identity. A frontend row for that entity may omit the platform. If present, it must agree with the response.

An independently verified Lyric thermostat can work without a cached frontend row. Once the dashboard has shown a matching row, its removal invalidates the previous proof even when every optional identifier was absent. TI pauses edits until a fresh registry response verifies the current provider. A Lyric reply from a lookup that predates the removal cannot restore controls. This applies even when a service acknowledgement or rejection is the only update that reveals the missing row. If a partial row returns or a complete Lyric row appears and disappears during a required check, TI starts a fresh check when the old one ends. Even a rejection or timeout of the superseded check leaves the retry budget intact. An unverified, temporary label alone does not prevent a standard provider from being verified.

If a verified Lyric entity’s frontend row omits the platform, the card checks the registry before allowing another adjustment. A fresh response can confirm a standard replacement under the same entity ID. Registry identifiers supplied by both sides must agree. Changes to those identifiers or to single-target and range support trigger a new check while the platform remains absent. Repeated updates to the measured temperature do not trigger more reads.

A replacement can keep the same visible identifiers and range-only support. While its platform is omitted, the card listens for entity registry changes when the connection supports them. A relevant event invalidates an outstanding reply. A change to the visible registry identifiers can also invalidate it, even without an event. During reconnect, a change to the integration name on the same registry row prompts a fresh check even when all identifiers stay the same. This applies to single targets, ranges and thermostats advertising both. If several changes arrive during one read, TI discards that result and makes one fresh check when the read finishes or times out. Superseded reads do not count toward the three permitted failures. Without a notification or a visible change, opening the overview for an idle range-only Lyric card in Heat or Cool requests another check. The card does not poll for replacements. After confirming a standard replacement, the card checks again if its incomplete registry row changes or disappears. Conflicting identifiers between a thermostat and its mapped switch anchor block switch control.

When Home Assistant supports registry notifications, TI checks the range-only thermostat again as soon as the listener becomes active, including on the first connection. A provider change can occur between the first read and activation. An earlier Standard response cannot enable edits during this gap. If a read is still pending, TI waits for it to finish or time out before requesting a fresh response. A request already sent can still be observed if its identity and settings remain valid.

The Auto Start/Stop shortcut gives each registry request up to ten seconds, including a fresh check for a replacement thermostat. A timeout keeps the native controls closed. The user can try again in the same dialog. A late answer cannot open the controls or cancel the new attempt.

Each attempt to start the range-only registry listener has a ten-second deadline. TI tries up to three times on Home Assistant updates. It ignores callbacks from retired listeners and unsubscribes if setup finishes late.

**Retry verification** requires a successful registry read for the same standard range thermostat in the current session. The integration name can be missing from the start or disappear later. If only the name disappears and returns, TI keeps the listener and retry limits in place until a fresh read succeeds. The returning name cannot enable edits. A different integration name, changed identifiers, a change in target support or a new session invalidates that retry. After three failed listener attempts, a click tries to subscribe once. If the listener is active but three subsequent registry reads have failed, a click requests one new read without subscribing again. Neither action replenishes the automatic retry budget or sends a thermostat command. If the thermostat check for a mapped switch is still pending or gives conflicting evidence, both controls stay paused. Wait for the check to finish, then try again. A click does not restart the automatic checks. If the retry identifies a replacement VT, the mapped thermostat check must also identify VT before the button returns. A new read must agree with that evidence. VT readiness and lock checks still apply. A superseded or expired reply cannot restore editing. The active listener and a fresh matching identity check are both required before adjustments can resume. If the initial lookup never verified the thermostat, reconnect the dashboard to try again.

A display row that disappears during an initial lookup cannot grant controls after a failed read. If that temporary row and the initial response disagree about Lyric, controls stay paused for a new independent check.

A known Lyric thermostat or a disputed identity requires an independent registry read after a configuration change or reconnect. A cached row alone cannot restore controls, even with an explicit adapter. Each thermostat identity read has its own ten-second deadline. A reply or failure received at or after the deadline counts as a timeout even if the browser delayed the timer. A timeout on the current read counts as a failure and requires a fresh registry response. A temporary frontend row or an explicit adapter cannot replace that response. After three failed reads, reconnect to start a fresh check. TI ignores replies from expired reads and previous sessions.

If a card edit or reattachment interrupts an initial lookup, a fresh registry response can confirm a standard thermostat once the temporary row disappears. A conflicting row that is still present keeps controls paused. VT evidence continues to require VT readiness and lock checks.

A replacement thermostat provider cannot confirm an earlier climate request or inherit its confirmation. When target support changes or a range-only thermostat receives a registry update such as a label change, a pending [mode or temperature request](command-contract.md#lyric-request-feedback-in-development) can still be confirmed after the registry verifies the same Lyric thermostat. The original deadline still applies.

Even when the entity ID and Lyric platform stay the same, conflicting device, registry entry, unique or configuration entry IDs end tracking of the previous request. TI pauses edits until a fresh registry check succeeds. A matching target from the replacement cannot confirm the previous request, including when the frontend changes the registry row in place before the service responds.

For this confirmation, Home Assistant can omit an absent device ID or report it as `null`. A device ID appearing for the first time without prior registry evidence ends tracking and requires a fresh check, even if the cached row had no device field. A Lyric reply must confirm any real device ID visible during that check. A real device ID that changes or disappears from the verified response still ends tracking. The card continues to check the original registry fields for conflicting identifiers before enabling controls.

<a id="mapped-thermostat-recovery"></a>

The mapped switch and the thermostat run separate registry checks. If the mapping identifies Lyric or VT first, TI requires current thermostat verification before sending climate commands, even with Standard selected. This applies even if the switch lookup stalls or fails. If the two checks disagree about a standard thermostat, TI makes one independent recheck for that mapping result, whichever reply arrived first. Rendering the card does not repeat the check.

If the thermostat and mapping checks disagree on a registry identifier, both checks must supply and agree on the disputed fields. This applies to Standard, Lyric and VT thermostats. Omitted or blank identifiers cannot settle a dispute.

If both checks explicitly report that a disputed device or configuration entry is no longer linked, they must agree on the thermostat’s registry entry ID. On a Standard thermostat, that agreement can restore temperature adjustments while the switch remains unverified. In the same situation, Lyric and VT adjustments stay paused until Home Assistant verifies the pair. Where switch control is supported, open a new confirmation once the checks succeed.

If a refresh interrupts the first check or a disputed recheck, the card remembers unresolved Lyric or VT evidence. An older thermostat reply cannot restore controls on its own. A conflicting cached thermostat row triggers the same independent recheck as a conflicting registry reply.

If the switch lookup stalls or fails, thermostat adjustments can resume when both current thermostat reads agree on the provider and confirm the previously known identifiers. A cached row alone cannot settle a dispute. Neither can two replies that omit a previously known identifier. VT readiness and lock checks still apply. The switch stays disabled until Home Assistant verifies the pair.

A saved switch mapping can also reveal that VT has a new registry ID under the same climate entity. TI checks the thermostat independently once for that mapping result. After a reconnect or card edit, the dashboard may omit identifiers from the previous match. TI requests fresh evidence if those omissions leave the thermostat unverified. Matching VT evidence can restore thermostat controls without a card edit. The optional switch stays unsupported for VT.

<a id="vt-registry-correction"></a>

There is one exception to the three-failure limit. If the last VT read conflicts with the dashboard’s registry identifiers, TI can make one final read when the dashboard corrects those fields and a new mapping lookup confirms the same VT replacement. If a mapping refresh supersedes that read, TI discards its result and waits for the latest mapping. Only a matching mapping can start a new independent check. VT readiness and lock checks still apply. A failed check against the current mapping requires a new session.

For Lyric, TI shows the reported switch state and waits for both checks to agree before allowing a switch action. On first load, a complete matching registry entry in the dashboard can still verify the thermostat after a failed read. A timeout, a conflicting entry or a required independent recheck rules out that fallback. Later changes in target support can require another check. A switch request that TI already sent can still be tracked through those checks, including when Home Assistant represents an absent device ID by omitting the field or reporting `null`. New actions stay disabled until verification succeeds. A changed mapping, a different provider or an unavailable thermostat clears the earlier feedback.

For a configured Standard thermostat with an absent or partial dashboard entry, a timeout alone leaves a separately verified non-Lyric switch eligible. This requires a current registered pair, available states, both switch services and the usual confirmation. A rejected retry or an invalid reply ends the exception and invalidates any open confirmation. Auto, VT, Lyric and disputed identities retain their verification requirements. A late reply cannot authorise a climate command.

In [Home Assistant Core 2026.12.3](https://github.com/home-assistant/core/blob/88cf139e2cae5a6b00e7c4ee747b0cf28178b572/homeassistant/components/lyric/climate.py#L320-L362), Lyric reads both temperature arguments only in Auto (`heat_cool`). TI allows a pair only in that mode and a single target only in Heat or Cool. TI never derives a single command from the displayed range or switches modes to make an edit.

## Activity and VT details

Standard `hvac_action` is labelled as integration-reported activity. For VT, reported `heating` displays **Heat requested** with the limitation that physical heat delivery is unverified. Neither service success, target convergence, device activity nor valve opening establishes physical heat transfer.

VT details use these explicit fields from 10.5.1:

| Detail | Attribute path | Configuration flag when applicable |
| --- | --- | --- |
| Readiness | `is_ready` | — |
| Initialization | `specific_states.is_initialized` | — |
| Device activity / requested activity | `specific_states.is_device_active` / `specific_states.should_device_be_active` | — |
| Off / mode reason | `specific_states.hvac_off_reason` / `specific_states.hvac_mode_reason` | — |
| Lock / sleep | `specific_states.is_locked` / `specific_states.is_sleeping` | — |
| Window | `window_manager.window_state` | `is_window_configured` |
| Automatic window detection | `window_manager.window_auto_state` | `is_window_auto_configured` |
| Presence | `presence_manager.presence_state` | `is_presence_configured` |
| Motion | `motion_manager.motion_state` | `is_motion_configured` |
| Safety | `safety_manager.safety_state` | `is_safety_configured` |
| Power limiting | `power_manager.overpowering_state` | `is_power_configured` |

A false configuration flag yields **disabled**. A true flag with missing data yields **unavailable**. Missing or malformed configuration evidence yields **unknown**. These observations do not introduce control services, feature toggles or discovered sensor bindings. A provider `version` attribute, when present, is displayed only as reported metadata and does not certify the provider contract.

Regulation observations use the exact `configuration.type` published by VT 10.5.1. Missing type evidence remains **unknown**; a row outside that type's contract is **unsupported**. The supported read-only rows are:

| Detail | Attribute path | Applicability / unit |
| --- | --- | --- |
| Regulation mode | `vtherm_over_climate.regulation.auto_regulation_mode` | `over_climate`, with `vtherm_over_climate.is_regulated: true` |
| Regulated target | `vtherm_over_climate.regulation.regulated_target_temperature` | Same gate; internal temperature uses the explicit `configuration.temperature_unit` (`°C` or `°F`) |
| Proportional function | `configuration.proportional_function` | `over_switch`, `over_valve` or `over_climate_valve` |
| Regulation demand | `on_percent` | Same proportional types; provider fraction from 0 to 1 displayed as a percentage |
| Requested valve opening | `valve_open_percent` | `over_valve` or `over_climate_valve`; percentage from 0 to 100 |

An explicitly disabled climate regulation flag yields **disabled** for its mode/target rows; missing expected values are **unavailable**, unknown values stay **unknown**, and malformed numbers are **invalid**. The internal regulated target is separate from HA's serialized climate setpoint: it retains the provider-declared unit, without substituting HA's display unit or inventing a conversion. Regulation demand includes VT's reported safety and maximum-output adjustments. It is not measured power. Requested valve opening is not independently observed position or proof of heat delivery. No regulation mode, coefficient, valve command or underlying entity is changed or discovered by these details.

## Optional VT header readings

Choose the provider readings you want in **Top row icon settings → VT readings**. Selecting a reading changes only this card’s display. Manual and automatic window detection remain separate; false configuration flags mean **Not configured**, and absent flags remain unknown. Exact manager mappings retain the configured raw-input availability checks described above.

| Reading | Provider evidence |
| --- | --- |
| Temperature receipt age | `specific_states.last_temperature_datetime`; valid timestamp, independent of climate `last_updated` |
| Estimated energy | `specific_states.total_energy` with live `power_manager.energy_unit` |
| Estimated mean power | `power_manager.mean_cycle_power` with live `power_manager.power_unit` |
| Configured device power | `power_manager.device_power` with live `power_manager.power_unit` |
| Manual / automatic window | `window_manager.window_state` / `window_manager.window_auto_state`, with the corresponding configuration flag |
| Motion / Presence | `motion_manager.motion_state` / `presence_manager.presence_state`, with configured input health |
| Power management | `power_manager.overpowering_state` with `is_power_configured` |
| Follow | Legacy `vtherm_over_climate.follow_underlying_temp_change` when present; v1.0.3 otherwise observes the verified Follow plugin switch. Unsupported for known non-climate VT types. [Plugin contract](#follow-plugin-observation). |
| Humidity | Explicit direct mapping (including empty disable), otherwise existing typed mapping, then a provider-declared input or `current_humidity` |

Energy and power estimates do not depend on the power-limiting configuration flag. Compatible live units are required; units are neither inferred nor converted. Negative consumption/power observations are invalid. Estimated values retain their attribution in the header and details. Configured device power is not a meter observation.

Receipt age rejects invalid timestamps and timestamps more than one minute in the future. It advances with a passive display timer; other HA updates do not refresh the receipt time. The one-minute allowance accommodates clock skew, not a freshness guarantee.

Topic panels show reported window bypass/action/open-close delays, motion/no-motion presets and delays, Presence input, and power current/limit/limited-temperature fields when available. Their source links open HA details. These observations do not establish that a protection action ran or that heat was delivered. Native VT configuration remains provider-owned; private controller recovery, ownership, holds, timetables and cutoff settings are outside this catalogue.

## Optional telemetry

Telemetry is an explicit per-card list. Its supported configuration is `{kind, entity, attribute?, label?, unit?, unit_attribute?, max_age_seconds?}`. Kinds are `temperature`, `humidity`, `trend`, `valve`, `energy`, `power`, `window`, `motion`, `presence`, `power_management`, `follow` and `custom`. An empty entity represents a disabled row. Editor search and provider-backed suggestions require explicit selection; they do not automatically bind a source or infer one from similarly named entities. The card reads live unit attributes for temperature, humidity, trend, valve, energy and power. For rollback to v0.1.0-rc.3 or earlier, restore the configuration saved with that module. Those versions did not support the `temperature` kind. Categorical and custom rows preserve a saved `unit_attribute` as inert metadata.

`attribute` is a dot-separated own-property path. Prototype properties and the keys `__proto__`, `constructor` and `prototype` are rejected. With no attribute, the source is the entity state and its declared `unit_of_measurement`. An attribute requires its own explicit unit for typed numeric telemetry: the parent entity's unit does not necessarily describe a nested value. Numeric telemetry attributes may instead use `unit_attribute`, an own-property path to the live unit, such as weather's `temperature_unit`; it requires `attribute` and rejects missing or incompatible units. A configured unit conflicting with the reported state or live attribute unit is invalid; the card does not reinterpret or convert it.

| Kind | Accepted units / value |
| --- | --- |
| Temperature | `°C`, `°F`; finite value. Sensor states require a reported unit; attributes require an explicit or live unit. |
| Humidity or valve percentage | `%`, finite value from 0 to 100 |
| Temperature trend | `°C/h`, `°F/h`, `°C/hour`, `°C/hr`, `degC/h`, `°F/hour`, `°F/hr`, `°C/min`, `°F/min`; finite signed value |
| Power | `W`, `kW`, `MW`; finite value |
| Energy | `Wh`, `kWh`, `MWh`, `J`, `kJ`, `MJ`, `GJ`; finite value |
| Window | `on`/`off`, `open`/`closed`, or boolean; no unit |
| Motion | `on`/`off`, `detected`/`clear`, or boolean; no unit |
| Presence | `on`/`off`, `home`/`away`/`not_home`, or boolean; no unit |
| Power management | `on`/`off`, `limiting`/`normal`, or boolean; no unit |
| Follow underlying target | `on`/`off` or boolean; no unit |
| Custom | Finite numeric value, reported text or boolean; optional declared unit |

Every row carries status, source, value, unit and an explanatory detail. Missing entities or expected attributes are **unavailable**; provider `unknown` values stay **unknown**; invalid numbers and incompatible units are **invalid**. No arbitrary age threshold applies. Only an explicit `max_age_seconds` compares the entity's `last_updated` against the observation time. Old values become **stale**; missing or future timestamps leave freshness **unknown**. `last_updated` describes the HA entity update, not an independently verified physical sample time. A disconnected session makes configured telemetry unavailable for refresh.

Humidity presentation preserves the original five bands with default `{dry_below: 30, good_min: 40, good_max: 60, wet_above: 70}`. Canonical boundaries are strictly increasing integers within 0–100. Values below `dry_below` are dry; below `good_min` are low; through `good_max` inclusive are good; through `wet_above` inclusive are high; higher values are wet. Existing explicit `{low, high}` remains a distinct legacy three-band format with inclusive within bounds and finite numeric `0 ≤ low < high ≤ 100`. Mixed formats are rejected. Classification applies only to valid available humidity, never stale evidence. It is labelled **Local display band** and does not represent HI seasonal targets, Stability, lanes or decisions. There is no implicit HI contract or HI command path in this preview.

## Configuration and model interfaces

`normalizeConfig(raw)` accepts an empty climate entity for setup and otherwise requires a `climate.*` entity ID. Schema version defaults to `1`. Explicitly enrolled optional switch controls require `2`; other versions are rejected. Defaults are `adapter: auto`, `background: blue`, `show_activity: true`, `show_details: true`, empty preset label overrides, empty features and empty telemetry. Background accepts `blue`, `plum` or `black`, preserving the existing TI palettes. A previously supplied valid `theme` is retained as inert legacy data. Name and labels are plain text. `step` and `max_age_seconds` must be finite positive numbers. Omitted humidity guides use the original source defaults; the legacy format remains explicit.

Optional `trend_entity`, `humidity_entity` and `valve_position_entity` map explicit sensor states to the original card surfaces. Known compatible units and finite values are required; humidity and valve percentages must be within 0–100. The `features` array retains portable `{entity, label?, attribute?, unit?, icon?, preset?}` observations using own-property paths. Optional `preset` is an exact provider value; associated readings require one finite numeric source with a known `°C`/`°F` unit matching the climate display unit. Duplicate associations, missing units and unit conflicts are not resolved by inference. Unadvertised preset associations are unsupported. Header activation additionally requires connected, available, ready Heat mode and that exact selected advertised preset, excluding `none`. No name-based preset inference, target-coincidence activation or ownership is imported. A direct mapping overrides a different typed telemetry source; an explicitly configured matching state source retains its typed metadata and freshness checks.

Unknown top-level keys, feature-row keys, telemetry-row keys and humidity-band keys survive normalization. Normalization does not mutate the input. Editor patches must retain these unknown keys instead of rebuilding a minimal config. Recognized invalid values produce a useful error rather than being replaced with control defaults.

`buildModel(hass, config, identity, {now})` returns provider evidence, connection/availability/readiness, temperature capabilities, independent choices, activity, the ownership label and status from `control_source`, VT detail rows and optional telemetry. It also exposes read-only `attrs`, `state` and `action`, plus attributed `headerOptions` (before display filtering), `headerTelemetry`, `vtReadings`, `humidity`, `trend`, `output` and `arc` objects for the original visual surfaces. `presetReadings` is keyed by exact preset and contains `{preset, label, status, value, unit, source, selected, reason}`. Reading availability and selection remain distinct. Humidity rows expose `guides`, `guideMode` (`canonical` or `legacy`), `band`, `bandStatus: {key, label, colour}` and source colour; the header includes the matching activity label. Output distinguishes reported TRV position from thermostat demand. `arc` contains `{color, reason, label, explanation, responding, delta, expiresAt}`. It distinguishes the canonical corroborated response from the unmapped target-comparison fallback; it never claims ownership or proven physical heat delivery. `now` defaults to `Date.now()` and is injectable for deterministic freshness tests. The model has no timers, network access or service writes. `quantize(value, min, max, step)` and `targetPayload(model, key, proposedValue)` expose the same temperature rules to the command coordinator.

### Temperature-response evidence

The unmapped fallback requires connection, availability/readiness, a finite current temperature, known display unit, recognized mode and one finite target within valid reported limits. Ranges or insufficient evidence stay gray. It uses the selected climate's serialized target: Off `#7c8ba2`, reported cooling `#66cfff`, below target `#50c8ff`, target through `0.2` display degrees above `#62e3b0`, and further above `#c4a7ff`. It cannot produce orange.

Optional `response_arc` mappings activate the VT response contract. They contain `room_sensor`, `native_thermostat`, `confirmed_output`, optional `heat_source`, and optional `freshness_minutes`. All entity mappings are explicit. `configuration.temperature_unit` must be a known `°C`/`°F` value equal to the display unit before reading VT's internal effective target or slope. A present invalid effective target never falls back to the public target. Native acceptance reads `vtherm_over_climate.regulation.regulated_target_temperature` when that property exists; only an absent property permits the legacy `regulated_target_temperature` field. This supports the current VT schema without substituting older evidence for invalid current evidence.

Orange (`#ff9459`, `responding: true`) requires every applicable observation below:

- Ready VT, effective Heat, below its valid effective target, and current `hvac_action: heating`.
- Boolean safety/window/power configuration flags. Configured restrictions must report inactive; a reported window bypass can permit the window path. Unknown flags or active/unknown restrictions fail closed.
- Any mapped heat source must be available in Heat. A native path requires the mapped thermostat in Heat with a target matching the current VT regulated target within half its positive target step, or `0.05` if no valid step is reported.
- A TRV path requires a live valve observation above zero and at most 100%, plus an explicitly mapped confirmed-output climate listed in VT's `vtherm_over_climate.underlying_entities`. That output must be live in Heat with `command_confirmed: true`, `native_write_unconfirmed: false`, `control_fault: null`, `warm_cutoff_inhibited: false`, `manual_reconciliation_pending: false` and `physical_override_unadopted: false`. Optional `automatic_recovery` must be inactive and either idle, or recovered with `verified: true`.
- The actual mapped room reading must match VT current temperature within `0.05` degrees plus numeric tolerance. The mapped hourly-normalised trend must match `specific_states.temperature_slope` within `0.01`; room, trend and VT units must agree. Both readings must be available.
- Room `last_changed` and trend `last_updated` must be valid, not future, and within the configured window: default 10 minutes, greater than zero and no more than 30, capped by a positive VT safety delay. Matching typed telemetry age limits remain binding. A newer VT attribute timestamp cannot substitute for a new room value.
- Trend must be greater than `0.05°C/hour` (or `0.09°F/hour`) and no greater than `2.5°C/hour` (or `4.5°F/hour`). Flat, falling or unusually rapid change remains blue.

The canonical ordering is preserved: effective Off, native reported cooling, valid room source, above/at-target bands, then below-target response evidence. TRV valve telemetry has no cooling action. Optional unmapped output is not discovered from a similar entity name. Unknown declared units are handled explicitly, and current VT nested regulated-target support is explicit.

`expiresAt` is the earliest inclusive evidence deadline. The renderer schedules a refresh just after it, even with no HA events. During a held target draft only the arc, accent and explanation refresh; the input retains its capture and no command is sent. A disconnected or changed configuration cannot retain response certainty. The fine slope ring, activity chip and health LED keep their own meanings.

Orange describes an accepted request and a contemporaneous warming observation. It does not establish causation, boiler firing, radiator flow or a hardware acknowledgement beyond the provider's reported contract.

## Source references and validation limits

The source checks use pinned upstream versions:

- [HA 2026.10.0 climate entity implementation](https://github.com/home-assistant/core/blob/2026.10.0/homeassistant/components/climate/__init__.py) and [feature enum](https://github.com/home-assistant/core/blob/2026.10.0/homeassistant/components/climate/const.py).
- [HA entity-registry WebSocket handlers](https://github.com/home-assistant/core/blob/2026.10.0/homeassistant/components/config/entity_registry.py) and [registry serialization](https://github.com/home-assistant/core/blob/2026.10.0/homeassistant/helpers/entity_registry.py).
- [VT 10.5.1 base thermostat](https://github.com/jmcollin78/versatile_thermostat/blob/10.5.1/custom_components/versatile_thermostat/base_thermostat.py) and [manifest](https://github.com/jmcollin78/versatile_thermostat/blob/10.5.1/custom_components/versatile_thermostat/manifest.json).
- VT regulation implementations: [climate](https://github.com/jmcollin78/versatile_thermostat/blob/10.5.1/custom_components/versatile_thermostat/thermostat_climate.py), [proportional base](https://github.com/jmcollin78/versatile_thermostat/blob/10.5.1/custom_components/versatile_thermostat/thermostat_prop.py), [switch](https://github.com/jmcollin78/versatile_thermostat/blob/10.5.1/custom_components/versatile_thermostat/thermostat_switch.py), [valve](https://github.com/jmcollin78/versatile_thermostat/blob/10.5.1/custom_components/versatile_thermostat/thermostat_valve.py) and [climate with valve regulation](https://github.com/jmcollin78/versatile_thermostat/blob/10.5.1/custom_components/versatile_thermostat/thermostat_climate_valve.py).
- VT feature managers: [window](https://github.com/jmcollin78/versatile_thermostat/blob/10.5.1/custom_components/versatile_thermostat/feature_window_manager.py), [presence](https://github.com/jmcollin78/versatile_thermostat/blob/10.5.1/custom_components/versatile_thermostat/feature_presence_manager.py), [motion](https://github.com/jmcollin78/versatile_thermostat/blob/10.5.1/custom_components/versatile_thermostat/feature_motion_manager.py), [safety](https://github.com/jmcollin78/versatile_thermostat/blob/10.5.1/custom_components/versatile_thermostat/feature_safety_manager.py), [power](https://github.com/jmcollin78/versatile_thermostat/blob/10.5.1/custom_components/versatile_thermostat/feature_power_manager.py) and [lock](https://github.com/jmcollin78/versatile_thermostat/blob/10.5.1/custom_components/versatile_thermostat/feature_lock_manager.py).

From a checkout of [v1.0.3](https://github.com/senyo888/thermal-intelligence/tree/v1.0.3) with Node.js 22 or newer, run `node --test tests/unit/model.test.mjs`. The synthetic suite checks configuration preservation, identity conflicts, VT readiness/locks, advertised capabilities and services, Celsius/Fahrenheit targets, ranges, non-finite values, quantization, activity wording, own-property observations, units and explicit freshness. Browser integration, authenticated Lab behavior, provider-version upgrades and physical devices require separate evidence; these unit tests do not establish them.

<a id="disabled-vt-lock-configuration-in-beta5"></a>

## Disabled VT lock configuration

Only literal `is_lock_configured: false` retires a retained locked flag from the user-control readiness guard. Unknown or malformed configuration cannot do so. The header requires explicit configured-true; the detail row reports disabled or unknown separately. Provider availability and literal `is_ready: true` remain necessary. A configuration transition invalidates the captured lock action without sending an unlock, changing the provider or replaying a request.

<a id="optional-switch-eligibility-introduced-in-beta6"></a>

## Optional switch eligibility

The optional row requires an enrolled schema-2 mapping, an available registered thermostat and the exact registered switch. TI checks both identities and subscribes to registry updates in the current session. VT, group switches and template switches are excluded. A remembered VT cannot fall back to Standard.

An unknown switch state disables the switch. Missing or conflicting thermostat evidence can also pause climate controls. TI normally requires a ready thermostat. With **Standard** explicitly selected, an independently verified pair can still permit a fresh switch confirmation after an undisputed thermostat lookup timeout. The thermostat must remain available. This exception excludes Lyric, VT and Auto selection. It grants no permission to adjust the thermostat.

Climate Off and a disabled temperature adjustment alone do not prevent an otherwise eligible switch action. A reported switch state may be optimistic and cannot confirm physical association, heat delivery or authorisation. See [Optional switch control](optional-switch-control.md) for Honeywell mode effects and [thermostat recovery](#mapped-thermostat-recovery) for disputed links.

## Additional VT observations and native controls

The outside-temperature option reads `specific_states.ext_current_temperature` in `configuration.temperature_unit`, with reception time from `specific_states.last_ext_temperature_datetime`. It accepts negative temperatures. Other thermostat updates do not renew that reception time. This is VT's accepted reading, not a newly measured sample; TI does not guess the external sensor entity ID or alter VT input configuration. Independent outdoor/weather mappings remain available.

Auto start/stop reads `is_auto_start_stop_configured`, `auto_start_stop_manager.auto_start_stop_enable` and `is_auto_stop_detected`. Configuration, enabled state and detected stop are separate. The supported VT 10.6.5 shape is `configuration.type: over_climate` with `configuration.have_valve_regulation: false`; other types are unsupported, and missing/invalid capability evidence remains unknown. Stop details may report Off, Fan only or Dry, so detection does not establish heating-off or physical response.

**Open VT auto start/stop controls** requests a fresh entity registry list after an explicit click. TI keeps the thermostat identifiers from provider verification and the display row at the time of the click. The registry list must confirm a shared registry ID, unique ID or configuration entry ID. A device ID alone is insufficient. A conflicting identifier or loss of the displayed entry during the lookup cancels navigation even if the original row returns. If the display omits the platform, TI needs existing VT identity evidence and a matching registry list. An explicit platform conflict blocks navigation. After a replacement, a new click can verify the new thermostat using its displayed identifiers, an independent registry lookup and a fresh list. This check applies only to navigation. It cannot grant permission to send commands.

The selected VT climate and its switch must be enabled, visible and on the same identified device. The switch must report On or Off. Ambiguous results and late replies after dismissal or a change of session or thermostat open nothing. TI v1.0.3 also rejects restored switch data and conflicting or missing rows in an available frontend registry cache.

- The built-in VT switch shares the climate's config entry and has a unique ID ending in `_enable_auto_start_stop`.
- **v1.0.3** — the optional [Auto Start/Stop 1.1.0 plugin](https://github.com/jmcollin78/vtherm_auto_start_stop/releases/tag/1.1.0) owns a separate config entry, which may cover several thermostats. TI requires one VT climate on the device, its unique ID equal to its core entry ID, the `vtherm_auto_start_stop` platform, the `auto_start_stop_enable` translation key and the exact switch unique ID `<climate unique ID>_auto_start_stop_enable`. Reusing a previous entity name grants no access. The previous v1.0.2 link recognises only the built-in switch.

The link opens Home Assistant's native switch dialog. TI sends no switch service, and it does not govern later actions in that native dialog. Changing the switch can stop or resume provider behavior. The ordinary optional-switch enrollment remains separate and still excludes VT.

VT's [10.6.5 auto start/stop documentation](https://github.com/jmcollin78/versatile_thermostat/blob/10.6.5/documentation/en/feature-auto-start-stop.md) describes its configuration and enable switch.
