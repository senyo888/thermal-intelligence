# Status panels and VT 12 Follow — unreleased

These additions are development source, not part of the published v1.0.1 package. They require a matching newer module. No backend is added to TI.

## Follow on VT 12

[Versatile Thermostat v12.0.0](https://github.com/jmcollin78/versatile_thermostat/releases/tag/12.0.0) moved **Follow underlying temperature changes** out of its core into the optional [VTherm Follow Device Changes integration](https://github.com/jmcollin78/vtherm_follow_device_changes). The plugin follows device temperature and HVAC mode changes.

Select **Follow** in the card’s VT readings. When the older core attribute is absent, TI looks for the plugin’s switch on the selected VT device using Home Assistant’s entity registry. Renamed switches work; similar names on other devices do not qualify. A missing, disabled, ambiguous or unavailable source stays explicit. No plugin means no verified Follow state, rather than Off. TI does not install, enable or operate the plugin.

Older VT entities continue to use `vtherm_over_climate.follow_underlying_temp_change` when it is present, including when that value is unknown. Registry changes and reconnects discard earlier plugin identity evidence before checking again. A hidden but enabled plugin switch remains readable; a disabled switch does not. If subscription fails, TI retries with a delay that increases from one second to a maximum of 30 seconds. Detaching the card or changing its session cancels that retry. Until a current source is verified, the details say **No verified source**, rather than naming the removed legacy attribute.

For setup, install and configure the optional plugin using its own instructions, then check its switch in Home Assistant. In TI, choose **Edit dashboard → Edit card → Readings and icons → Top row icon settings**, enable the VT **Follow underlying target** reading and save. Once the plugin source is verified, the icon is labelled **Follow device changes**. Open it to inspect the source. Off means the verified switch currently reports Off; Unknown means TI cannot establish a current value. Selecting or opening this reading never switches Follow on or off.

### Existing explicit Follow mappings

An older **Find VT sources** selection may have saved a separate telemetry row pointing to `vtherm_over_climate.follow_underlying_temp_change`. That attribute is absent in Versatile Thermostat v12, so the old row remains Unavailable. TI preserves the explicit mapping rather than silently switching its source.

Keep a copy of the card configuration for rollback. Enable the VT **Follow underlying target** reading as described above and open its icon to verify the plugin source. You can then hide or remove only the obsolete explicit Follow telemetry row in the dashboard editor, leaving the new VT reading enabled. This avoids two Follow icons and does not turn the plugin on or off. Older Versatile Thermostat installations can retain their working explicit mapping.

## A status icon with supporting readings

In **Edit card → Readings and icons → Status panels**, add a panel, choose its existing entity and optional attribute, then add supporting readings. Open the icon to see its reported state, explanation, source and update time. **Top row icon settings** controls its visibility and order separately on each card.

A controller may already publish whether a warm-room cutoff is limiting, why, and its threshold. TI can display those facts together. It does not calculate the cutoff, run a timer or enforce a limit. An enabled feature, an active restriction and physical heat delivery remain different facts. Sources and supporting readings degrade independently.

This synthetic example assumes the source has the attributes shown. Replace them with your source’s documented contract; TI does not create the entity.

```yaml
type: custom:thermal-intelligence-thermostat
entity: climate.example_room
status_panels:
  - id: warm_room
    label: Warm-room cutoff
    icon: mdi:thermometer-high
    description: Reported by the room controller.
    source:
      entity: sensor.example_protection
      attribute: limiting
      climate_attribute: climate_entity
      ready_attribute: ready
    states:
      - value: true
        label: Limiting
        tone: warning
      - value: false
        label: Not limiting
        tone: neutral
    details:
      - label: Enabled
        entity: sensor.example_protection
        attribute: enabled
      - label: Reason
        entity: sensor.example_protection
        attribute: reason
      - label: Threshold
        entity: sensor.example_protection
        attribute: threshold
        kind: temperature
        unit: °C
```

Each panel needs a unique `id`, a `label` and a `source`. IDs keep visibility/order settings stable when labels change. A source needs an `entity`; an empty entity keeps an unfinished setup visible as not configured. An optional `attribute` selects a nested value using dots.

| Optional setting | Meaning |
| --- | --- |
| `states` | Exact typed values, display labels, optional explanations and icon tones. Boolean `false` differs from text `"false"`. Unrecognised values show Unknown. Unknown, unavailable and stale evidence cannot be relabelled as healthy. |
| `kind` | `custom`, `temperature`, `humidity`, `trend`, `valve`, `energy` or `power`. Typed measurements validate their value and unit. |
| `unit` / `unit_attribute` | An explicit unit, or a live unit attribute for a typed measurement attribute. Conflicts are invalid; TI does not convert units. |
| `max_age_seconds` | Optional maximum age based on the HA entity’s `last_updated`. Use only a timeout defined by the source. An entity update is not necessarily a new measurement of every attribute. |
| `climate_attribute` | Optional source attribute which must equal this card’s selected climate entity. |
| `ready_attribute` | Optional source attribute which must be boolean `true`. This validates the observation only, not thermostat command readiness. |

Supporting readings accept the same source fields and their own `states` labels. Primary-source guards do not automatically apply to details: configure each detail’s guards or age limit where its contract requires them. Icon tones are `neutral`, `active`, `warning` or `error`; they do not change the card’s health LED or control permissions. Labels, reasons and source data are rendered as text, never executable templates or actions. Removing a panel, supporting reading or status label clears uncommitted input for the removed and shifted rows, so a surviving row shows its own configured values.

Limits are 16 panels, 12 supporting readings per panel and 32 labels per reading. Unknown plain configuration fields survive editing. Retain the previous module and saved configuration together for rollback: v1.0.1 preserves this new setting as unknown data but does not display these panels or recognise the VT 12 plugin automatically.

## Validation boundary

Automated source and browser fixtures cover legacy and plugin Follow, identity ambiguity, reconnects, missing/stale observations, editor round trips and phone/tablet/desktop rendering. These are frontend checks. [Dated manual checks](compatibility.md#unreleased-vt-12-display-support) identify the exact development module: VT 11 legacy display and VT 12 plugin-reported Off were observed in separate environments. Live Follow transitions, thermostat control, physical heating and Marketplace installation of this build remain unverified. The [v1.0.2 release note](v1.0.2.md) is a draft; no v1.0.2 download is available yet.
