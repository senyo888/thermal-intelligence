# Compatibility

## 1.0.3 package

[v1.0.3 release notes](v1.0.3.md) · [Update and rollback](migration.md#updating-to-v103) · [Latest published files](https://github.com/senyo888/thermal-intelligence/releases/latest)

The tested v1.0.3 standalone module is 318,482 bytes with SHA-256 `b8b9c85e7c32a99b35a9fee67ff09ca491f9515226de667e6105dd1b22275568`. The [GPL licence](../LICENSE) is 34,674 bytes with SHA-256 `fb981668c18a279e285fc4d83fba1e836cc84dd4daa73c9697d3cfd2d8aca6e0`. Compare both files with the manifest for the version you installed. If v1.0.3 is unavailable, use the [v1.0.2 checksums](#102-package) for v1.0.2. Each manifest records the source revision used to build those files. Isolated checks on 26 December 2026 covered the card and its providers. Provider migration and plugin checks also ran independently of the card.

| Configuration | Observation |
| --- | --- |
| Home Assistant Core 2026.12.3, standard thermostat without VT | The generic thermostat accepted a 21.5°C target. Saved card settings and the earlier standalone alias loaded in both browsers. |
| Standard range thermostat, simulated registry | After a successful initial check, **Retry verification** recovered from three failed subscriptions or three failed identity checks. The retry remained available when the same integration name returned. With an active listener, the card made one new registry read. No retry sent a thermostat command. |
| VT 11.0.1 and 12.1.1 | In Fan Only and Dry, VT forwarded the stored setpoint and its subsequent adjustment to the simulated equipment. |
| VT 13.0.0-alpha1 and 13.0.0 | VT retained the change from 24°C to 24.1°C without sending equipment temperature commands in Fan Only or Dry. It still sent mode commands. Returning to Heat or Cool resumed regulation. |
| VT Dashboard 0.5.0-beta1 and 0.5.2 | TI uses the thermostat’s advertised capabilities and readiness independently of Dashboard configuration restrictions. VT 11 and VT 13 alpha were paired with Dashboard 0.5.0-beta1. VT 12 and VT 13 stable used Dashboard 0.5.2. |
| VT plugins | Checks included Auto Start/Stop 1.1.0, Follow Device Changes 0.1.4 and Auto Fan Extended 1.2.0. Missing, renamed and unavailable sources were exercised for the card’s optional readings and shortcuts. With Heating Failure Detection 1.1.0, the sensor became unavailable after reload on both VT 12.1.1 and 13.0.0. Check the source before relying on its reading. |
| Honeywell Lyric, Core 2026.12.3, aiolyric 2.2.1 | The Core service and Lyric handlers used simulated LCC and TCC devices in Celsius and Fahrenheit. Single edits and Heat & cool pairs reached the expected handler. Heat and Cool changeover ranges remained read-only. |
| Marketplace on Core 2026.12.3 and HACS 2.0.5 on Core 2026.10.4 | Local release fixtures exercised fresh installation, update from v1.0.2 and rollback with the original resource ID. Standalone module loads were checked separately. |

All 64 deliberate card requests in the VT scenarios went to the selected climate entity. The provider chose the underlying setpoint. A stored target, reported activity or valve position does not establish physical heat delivery. Live installer selection, real Lyric devices and full backup restoration were outside these checks.

### Display and browser limits

Without a valve mapping, the activity label can read **Off** while Heat is selected. Check the selected mode separately. Chromium 161 and WebKit 27.2 covered the new thermostat and switch cases. WebKit did not consistently restore focus after pointer activation of the device indicator, copy action or lock dialog. Keyboard activation passed. Taps selected adjacent humidity sliders, but the Chromium drag driver cannot verify native WebKit touch dragging. The same limitations were observed on v1.0.2.

<a id="honeywell-lyric-in-development"></a>

### Honeywell Lyric

The [Core Lyric integration](https://github.com/home-assistant/core/blob/88cf139e2cae5a6b00e7c4ee747b0cf28178b572/homeassistant/components/lyric/climate.py#L226-L289) can report a pair of targets with no single target in Heat or Cool. The earlier v1.0.2 card shows the target as unavailable in this case. [Lyric controls in v1.0.3](card-configuration.md#honeywell-lyric)

<a id="prepared-v102-candidate"></a>

## 1.0.2 package

[v1.0.2](https://github.com/senyo888/thermal-intelligence/releases/tag/v1.0.2) was built from [`8dc48dc4`](https://github.com/senyo888/thermal-intelligence/commit/8dc48dc44f587201cb2818ca29857c6ab4105b27).

| Download | Bytes | SHA-256 |
| --- | ---: | --- |
| [LICENSE](https://github.com/senyo888/thermal-intelligence/releases/download/v1.0.2/LICENSE) | 34,674 | `fb981668c18a279e285fc4d83fba1e836cc84dd4daa73c9697d3cfd2d8aca6e0` |
| [manifest.json](https://github.com/senyo888/thermal-intelligence/releases/download/v1.0.2/manifest.json) | 1,436 | `66637eda195785db9fe83f9e18fc2526cd6677201ab5f7299e524ab1c583bb22` |
| [thermal-intelligence.js](https://github.com/senyo888/thermal-intelligence/releases/download/v1.0.2/thermal-intelligence.js) | 285,817 | `621056bebf2e52bf7f8d34061305961b9f018713548c3da040cbe6526d10d758` |

The [HACS Dashboard validation](https://github.com/senyo888/thermal-intelligence/actions/runs/48642853277) passed on the v1.0.2 release commit. It checked plugin packaging. Live installation and recovery are separate tests.

The v1.0.2 release module is 285,817 bytes with SHA-256 `621056bebf2e52bf7f8d34061305961b9f018713548c3da040cbe6526d10d758`. Its package and card-registration version are 1.0.2. It adds recovery after a failed Follow registry subscription, retains hidden but enabled Follow sources, removes absent legacy source attribution and prevents stale editor input from moving to a surviving status-panel row. Failed cleanup of a retired subscription cannot restore its evidence or produce an unhandled rejection.

On 10 December 2026, these corrected bytes passed 217 unit and 277 synthetic Chromium browser checks, including all four row-removal cases, retry recovery and phone, tablet and desktop layouts. Package and Marketplace regression checks also passed. These are offline results, not live installation or heating acceptance.

On 10 December the same module passed manual frontend checks on Home Assistant Core 2026.12.0 with VT 11.0.1, then on Core 2026.12.1 with VT 12.0.0. With VT 11, 13 cards rendered across five views, the legacy Follow attribute reported Off and the editor preserved the surviving row’s value after an invalid row was removed. With VT 12, three cards rendered after reload. Both configured Follow panels named the switch on the correct device and showed Off. Both cutoff icons showed Limiting. Thermostat settings matched before and after in both trials. Live Follow transitions, physical heating, installer-managed v1.0.2 upgrades and rollback remain unverified.

On 9 December 2026, the preceding versioned candidate (285,228 bytes, SHA-256 `03fff3cdd3a13ae30bc91d9cd29cc0a20519f0363f10c1d97ff12950da0c576a`) passed 213 unit and 271 synthetic Chromium browser checks, including phone, tablet and desktop layouts. Packaging, Marketplace metadata and release-tooling regression checks also passed. Those results apply to that earlier candidate.

<a id="unreleased-vt-12-display-support"></a>

## 8 December development-module checks

The 8 December development module recognised the optional VT 12 Follow plugin through its Home Assistant registry identity and added read-only status panels. Synthetic model/browser checks covered their observation and configuration boundaries. The dated manual checks below cover the exact development module, including passive VT 12 Follow display. Live control and physical heating have not been tested for this module. The earlier v1.0.1 release expects the older core Follow attribute. See [setup, source requirements and limits](status-panels.md) and the [v1.0.2 release note](v1.0.2.md).

On 8 December 2026, the development module from [`4b9abae`](https://github.com/senyo888/thermal-intelligence/commit/4b9abaecc4101be400bf05e33b176c7e0b872ac4), 285,228 bytes with SHA-256 `c3be710c3069f4ee9e4ce47f16a18a3a6c0aebe4b482b4e7a4561a8161954c13`, passed bounded manual frontend checks on Home Assistant 2026.12.0 with VT 11.0.1. Rendering, legacy Follow observations, status-panel details and unavailable/stale states, editor cancellation and a fresh browser reload passed. Saved thermostat settings stayed unchanged, and independent service observation recorded no calls during those checks.

Later on 8 December, the same module passed bounded passive checks on Home Assistant 2026.12.1 with VT 12.0.0 across three existing trial cards. Two plugin-backed Follow readings displayed Off; the detail panel identified the matching plugin switch and its read-only meaning. Fresh-document rendering, reload, health details and editor cancellation passed. Saved card configuration and thermostat mode, preset and target stayed unchanged. The task issued no heating commands; independent observation also retained unrelated household activity rather than treating the environment as idle. A mapped valve sensor became unavailable before the update and remained explicitly unavailable, separate from VT readiness and the frontend result.

Both checks used an immutable manual module and its licence, with the published Marketplace release files retained. They do not establish named-release selection, Marketplace installation of this development build, live Follow On/Off transitions, physical heating, backup restoration or a formal soak. That earlier development module identifies itself as 1.0.1; identify it by its commit and hash, not by the version label alone. Any later package with different bytes needs its own acceptance evidence.

## 1.0.1 package

[Thermal Intelligence v1.0.1](https://github.com/senyo888/thermal-intelligence/releases/tag/v1.0.1) was published on 27 November 2026 from [`b9150b7`](https://github.com/senyo888/thermal-intelligence/commit/b9150b79bbc378af5542e39b6ee42de730d6dcfd). All three public downloads matched the package built from that commit.

| Public download | Bytes | SHA-256 |
| --- | ---: | --- |
| [thermal-intelligence.js](https://github.com/senyo888/thermal-intelligence/releases/download/v1.0.1/thermal-intelligence.js) | 269,376 | `7d5b40c49bc5ee922661296f4f35433bb3bdd0f11b11e5b71cace1366de774c2` |
| [LICENSE](https://github.com/senyo888/thermal-intelligence/releases/download/v1.0.1/LICENSE) | 34,674 | `fb981668c18a279e285fc4d83fba1e836cc84dd4daa73c9697d3cfd2d8aca6e0` |
| [manifest.json](https://github.com/senyo888/thermal-intelligence/releases/download/v1.0.1/manifest.json) | 1,436 | `9d60f93f33ed69a998b5c4d83b977bcf6dab742656b345231b7904f6e6a8e7a8` |

On Home Assistant 2026.11.3, isolated WebKit sessions loaded these bytes at phone, iPad portrait and iPad landscape sizes. All 21 display cases passed, including unknown and stale sources. On 2026.11.2, three saved cards showed the reported temperatures, targets and control sources through a fresh phone reload and both iPad orientations. Both checks used the package in the browser.

On a disposable Home Assistant 2026.11.2 installation, the default Marketplace Dashboard catalogue offered v1.0.1 to an installed v1.0.0 card. Updating through the existing Marketplace entry preserved the saved dashboard configuration and the single resource ID. In fresh Chromium sessions before and after the upgrade, the card and editor reported the selected version and the card showed the same current and target temperatures. All three installed files matched their public downloads on disk and over HTTP for both versions.

Older HACS installation and recovery, a full backup restore and physical heating were outside the v1.0.1 upgrade check. A minimum supported Home Assistant version has not been established.

## Report a compatibility issue

Include your TI, Home Assistant, provider and browser/Companion versions, installation method, a minimal redacted card configuration and reproduction steps. State whether the issue affects rendering, controls, provider observations or resource loading. Use the [issue forms](https://github.com/senyo888/thermal-intelligence/issues/new/choose).

## Historical validation records

The following results describe the identified earlier builds and the environments in which they were checked. Each observation belongs to its recorded release or untagged candidate.

<a name="unreleased-100-package"></a>

### 1.0.0 package

The [Dashboard catalogue entry](https://github.com/hacs/default/pull/14872) was accepted on 26 November 2026. A clean installation through **Marketplace → Add from link** on Home Assistant 2026.11.2 selected the public v1.0.0 tag and served the card, GPL licence and manifest byte for byte. Separately, an existing installation upgraded to the rebuilt 1.0.0 card through Marketplace. Three existing thermostats displayed the temperatures Home Assistant reported, including after a fresh browser reload. The top-row draft and humidity editor checks also passed. [Final installation and display checks](v1.0.0-package.md#validation-boundaries).

The table records the previous 265,844-byte candidate, verified at SHA-256 `2f838e7ed3d59d4dc87f7e156872b2b820ca8cc19fa24410d66b6759190cdeba`. Use the [1.0.0 package and upgrade notes](v1.0.0-package.md) for the matching picker and resource.

| Check | Coverage for the earlier candidate |
| --- | --- |
| Home Assistant and VT | A manual test installation on HA 2026.11.2 with VT 10.6.5 exercised eight control actions on inert fixtures. A second installation used Marketplace with the exact source commit. |
| Editor and room controls | Save and reload, invalid humidity draft, room target adjustment, VT Boost and clearing the preset were checked. A five-minute scheduled Boost started and returned to Comfort automatically. |
| Whole-house policy supplied by a separate controller | Comfort confirmed across eight rooms. Boost confirmed in seven. A thermostat with its user lock enabled kept its target. After the house timer expired all eight confirmed Comfort, then their original settings were restored. Physical heat delivery was outside these checks. |
| Marketplace rollback and reinstall | On HA 2026.11.2, an in-place rollback to RC.4 and reinstall of 1.0.0 preserved the resource ID and loaded the expected card and editor. Removal preserved the dashboard and unrelated resource. Home Assistant served the exact installed card and full licence. A local named-release rehearsal also delivered both files. See the [installer results and package checks](v1.0.0-package.md#validation-boundaries). |
| Devices and observation | Phone, tablet and desktop layout fixtures passed. The 48-hour Lab soak finished on 22 November 2026. All nine checkpoints reported healthy for Home Assistant Core, the exact 1.0.0 module, VT and the expected HA/VT versions. A minimum supported HA version has not been established. |

### Published RC.3

[RC.3](rc-3.md) corrects request ordering, configuration editing and presentation while preserving schema-1/schema-2 configurations and existing control restrictions.

On 13 November 2026, the exact released module passed passive manual Lab checks on HA 2026.11.0: six inert fixture renders, humidity editing/manual export, clearing a visual valve mapping and browser reconnect, with no observed thermostat commands or observation gaps. The independent observation exceeded its planned five-minute limit, lasting about 10 minutes 43 seconds. This is a pass for the completed checks, not full timing-plan compliance or a soak. See the [exact package and validation limits](rc-3.md#validation-limits).

The Lab used a manual overlay while Marketplace retained RC.2. RC.3 named-release Marketplace acceptance, physical clients, wider providers, installer update/removal/recovery and backup restore rehearsal remain incomplete. Explicitly empty YAML valve sources, range controls and delayed clipboard/stale-registry cases retain synthetic or historical coverage. A minimum supported HA version has not been established.

### Unreleased RC.4 candidate

The RC.4 packaging-preparation module was `2c7dc3e7eb63715de0e1a14004db0798b4f41e944406d76d97448ebde3d814c6` (265865 bytes). Its stable-version packaging and picker support preserve the RC.4 runtime version and existing card/editor types. These bytes have not been installed on Lab or Stable. It retains the explicit last-confirmed Schedule mode mapping from source `61c299a`, separate from the thermostat preset and House policy. A calendar can show Frost/Eco/Comfort/Boost even when the thermostat preset is `none`; the details retain the confirmed-intent boundary. Optional null-valued source guards suppress pending or storage-error evidence. Modules predating `61c299a` do not enforce these guards; retain a compatible module and saved configuration together for rollback. This revision also corrects malformed-guard editing and combined-icon expiry during a dial draft. The preceding reconciliation module `c7deef911f85cdbd7deb3d8017635f19cf81eeea45207e3d0ee14ade4fd99229` (265805 bytes) passed bounded manual Lab controls and malformed-guard editing checks on 20 November. Its held-pointer Schedule-expiry gesture retains synthetic coverage. The same reconciliation module passed bounded Stable Marketplace installation, rollback/restoration, rendering and configuration-preview checks without thermostat commands. See [exact Lab coverage](rc-4.md#final-reconciliation-lab-checks--20-november-2026) and [Stable coverage and limits](rc-4.md#final-reconciliation-stable-checks--20-november-2026).

The preceding `61c299a` module (`25e47e4bdca8328469a1aecf488dd84344ca31854ba921fdc83dafc0e896b9a5`, 265389 bytes) passed immutable-commit Marketplace installation and bounded Stable checks on HA 2026.11.2 with VT 10.6.5: sixteen inert icon combinations, real Schedule/Comfort, Eco and Frost, natural five-minute Schedule/Boost and confirmed Comfort handback, with original settings restored. A separately corrected installation-specific ownership error and an automatically recovered startup output fault precede the successful trial. See [exact coverage and limits](rc-4.md#stable-marketplace-and-schedule-checks--1819-november-2026). This is not physical-heating, uninterrupted restart-health, named-release installer or formal-soak acceptance.

The earlier 17 November revision combined source and preset into one icon, adds VT outside temperature and auto start/stop observations, and refines the expanded controls. Its dedicated icon page supports preview and export; Home Assistant’s selected-card editor owns saving. No runtime dashboard writes are made. Module `d7701409…` passed bounded Lab checks on 17 November, including 27 card requests, two native VT switch actions, intentional rejection/recovery and a fresh load with no replay. Fixture controls and saved configuration were restored. Exact identities, earlier native-editor evidence and the unverified loaded VT version are recorded in [RC.4](rc-4.md#lab-tested-revision--17-november-2026). Stable was not changed by this trial.

The preceding 16 November revision used quiet button feedback: routine actions leave no banner, issue notices expire after ten seconds, and unresolved issues remain on the LED and in the overview. Module SHA256 `718e6f5f076c9471bbc6a634fa3dd515255a02c1db7365d3d982d65a6cdc3cff` passed 178 unit and 171 synthetic browser tests. These bytes have not been loaded on HA Lab or Stable; the live results below remain tied to the earlier module.

The earlier [RC.4](rc-4.md) module consolidated beta.8 usability improvements and the request-tooltip correction. Its SHA256 is `c5c88f6f662095f1bd0a11254bea1401c2ff8b15a13da500d894fdbb664130ae`. It passed 178 unit, 164 synthetic browser, 14 foundation, 13 package and eight Marketplace distribution tests, including phone/tablet/desktop layouts and preserved advanced export. This revision was tested by commit and was never tagged.

On 15 November 2026, those exact bytes passed manual Lab checks on HA 2026.11.0 with VT 10.6.4: editor Save/Cancel and export, Generic/VT controls, an eligible inert optional switch, range/fan/swing controls and deliberate error paths. All 35 card requests and eight fixture setup/restoration requests had acknowledgements and independent server events, including two intended rejections. Original fixture settings and saved configurations were restored; no card-runtime defect was found. At that trial, RC.4 used a manual resource overlay while Marketplace retained RC.2. See [coverage and limits](rc-4.md#validation-limits); physical-device, installer and formal-soak acceptance remain separate.

### Unreleased beta.8 usability candidate

The candidate added visible press feedback, a clearer HA editor route, humidity editor controls, searchable switch selection, verified source suggestions and typed temperature observations. Synthetic fixtures cover phone, tablet and desktop widths, reduced motion and command recording.

On 15 November 2026, module SHA256 `84e380283e159a93ca98ce51d53867d9ba34ef901cb50313bc7dca883e7fc936` passed bounded passive checks on HA 2026.11.0: six inert cards, visible button activation, manual export, humidity preview/reset, switch search, weather temperature preview, explicit VT source adoption into a draft, and Home Assistant Save/Cancel. A temporary card-name change persisted across a fresh frontend connection and was restored exactly. Independent observation recorded no service calls, frontend errors or observation gaps. An earlier build exposed a collapsed clipboard fallback; it was rolled back, corrected and retested.

The manual overlay remained separate from the installed Marketplace package. Physical phone/tablet and Companion acceptance, wider providers, installer lifecycle, physical heating, backup restore rehearsal and formal soak remain unverified for beta.8. Published RC.3 evidence above does not apply to these bytes.

Switch search uses a labelled search input and native select. No undocumented HA picker API or new minimum HA version is assumed. Source suggestions require registry access; failure leaves manual mapping available. Slope suggestions use the VT registry role, config entry and device association and require a compatible live numeric observation. Temperature telemetry requires the new module; restore compatible configuration and module together on rollback.

#### Inert control checks — 15 November 2026

The same beta.8 module also passed control checks on a Generic Thermostat and a switch-based VT, whose outputs were verified to lead only to software helpers. The corrected observation recorded 22 deliberate requests, each with a positive service acknowledgement, an independent service event and a matching reported setting.

| Control | Observed result |
| --- | --- |
| Temperature buttons | Increment and decrement reached the requested target on both providers. |
| Generic dial | Keyboard and pointer adjustments committed correctly and were restored. |
| Presets and HVAC mode | Both providers accepted preset changes and Heat/Off; original modes, presets and targets were restored. |
| VT locking | Dialog cancellation sent nothing. Explicit unlock/lock succeeded; automatic relocking invalidated an old action without sending a redundant request. Locked controls stayed disabled. |
| Reconnect and preservation | A fresh document loaded six cards without replaying commands. Saved dashboards, resources, protected configuration and output-helper states were preserved or restored. |

An initial test recorder missed acknowledgements delivered in batched WebSocket frames. Its decoder was corrected and the affected control paths were repeated; no card-runtime defect was found. At that stage, the available Lab switches were template or VT entities, which are ineligible for optional switch enrollment. The subsequent optional-switch checks are recorded below. Range, fan/swing, interrupted-draft and forced transport-failure cases were not exercised in this live test. These are bounded fixture results, not physical heating, installer or soak acceptance.

#### Optional switch checks — 15 November 2026

A registered Command Line switch with local file readback and no physical output was enrolled through the visual editor beside an inert Generic Thermostat on HA 2026.11.0. Initial checks found that an invalid confirmation retained an unavailable-state explanation after the switch recovered. The correction updates that explanation while keeping the confirmation disabled.

Corrected module SHA256 `66b247fe500a959c79dcb2c288174c4250ca27b15ac64e2dec49fbc0702f4235`, built from [source `5278a26`](https://github.com/senyo888/thermal-intelligence/commit/5278a26e4e04085fe171a71b21a620d732b4cd07), passed the repeated recovery check, fresh confirmed On/Off, cancellation and a fresh frontend connection. The observed sequence was Pending → Accepted → Observed. Two deliberate requests each had a positive acknowledgement, an independent service event and matching software readback. Recovery and reconnect sent no commands; the fixture finished Off. Existing dashboard content, unrelated resources and thermostat settings were preserved.

The corrected observation lasted about 4 minutes 26 seconds with no recorded frontend errors or observation gaps. This manual overlay trial establishes the inert switch's frontend and service path. It does not establish physical response, real Honeywell behavior, provider-wide health, installer lifecycle or formal soak acceptance. The broader beta.8 display and thermostat checks above retain their original module identity.

#### Range and error-path checks — 15 November 2026

Module SHA256 `66b247fe500a959c79dcb2c288174c4250ca27b15ac64e2dec49fbc0702f4235` was tested on a dedicated Template climate with local helper readback and no physical outputs, on HA 2026.11.0.

| Path | Observed result |
| --- | --- |
| Range controls | Buttons sent both endpoints; keyboard Home/End respected limits and the other endpoint. Unchanged boundary presses sent nothing. |
| Fan and swing | Advertised fan modes and both swing directions reached the selected settings and returned to their starting values. |
| Service rejection | Negative acknowledgement produced failure, including when matching state arrived before the rejection. |
| Missing or delayed readback | Acknowledgement without a state change became uncertain. A delayed response kept controls busy until transport settled and did not upgrade the timed-out request to success. |
| Invalid or unavailable state | Crossed ranges and unavailable entities disabled affected controls; recovery sent no commands. |
| Interrupted input and connection | A concurrent target change cancelled a held-key draft without dispatch. Closing the frontend connection during an in-flight request caused no replay; HA reconstructed the card and resynchronised current state. The new instance does not retain the old request's history. |

The first pass recorded 23 deliberate climate requests: 20 positive acknowledgements, two intentional rejections and one acknowledgement lost during the deliberate frontend disconnect. Independent server observation recorded all 23 service events and the delayed state change after disconnect. Fixture setup calls were counted separately.

The held-key test exposed duplicate accessible status text. [Source `5851fcf`](https://github.com/senyo888/thermal-intelligence/commit/5851fcf71bc2f0f3ccba1e112644bf6847c83a05) corrects only that rendering. The corrected module, SHA256 `b6d1a2a9c6c0639a255e14ac7a25b56bb3cf55de6a7a5a22339a3eb8bcb145bd`, passed a focused Lab retest of cancellation, pending/uncertain feedback and a fresh Off action. Each captured status had one accessible status region; the cancelled draft sent nothing. All three deliberate retest requests had positive acknowledgements and independent service events. Actual screen-reader speech was not tested.

The inert fixture finished Off with its original range, fan and swing settings. Existing thermostat settings, provider configuration and dashboard content were preserved. These are bounded manual overlay checks, not provider-wide permissions, physical-device response, installer lifecycle, backup restore or formal soak acceptance. Earlier checks retain their original module identities.

### Historical RC.2 validation

The [dated RC.2 record](rc2-validation.md) covers its exact package, Marketplace Lab installation and two-card trial on HA 2026.11.1 with VT 10.6.4 plus local provider extensions. Both cards passed bounded controls and followed a natural 25-minute house-policy Boost return, with 16m38s of subsequent observation. The maintainer confirmed physical heating for that RC.2 trial.

One external output adapter was unavailable for about 10m16s before automatic recovery. This is not an uninterrupted controller-health pass or a formal soak. These RC.2 observations do not establish RC.3 physical or installer acceptance.

### Historical beta.4 and RC.1 baseline

The following table and results describe their original builds and observation periods. Later RC.2 evidence above does not retroactively validate them.

| Environment or feature | Coverage |
| --- | --- |
| Home Assistant 2026.10.0 · VT 10.5.1 | Dedicated test environment with Generic Thermostat, VT switch, climate, valve and combined climate/valve configurations using inert outputs |
| Home Assistant 2026.10.4 · VT 10.5.1 | Passive frontend trial alongside existing TI cards; beta.4 readings, health LED and provider details checked |
| Installation and rollback | Manual resource installation, removal/reinstallation, update, rollback and reapplication exercised in the test environment |
| VT lock without a code | Deliberate native Lock/Unlock and provider automatic relocking checked on an inert fixture |
| VT lock code/error paths | Synthetic tests only; see [provider logging limitation](lock-control.md#code-handling-and-provider-limits) |
| VT response arc | Synthetic positive, restricted, mismatching, stale and expired evidence; real HA checks cover unmapped configurations |
| Phone, tablet and desktop widths | Responsive Chromium fixtures, keyboard and reduced-motion checks; physical devices and Companion apps remain unverified |
| HACS | Installation, updates and catalogue inclusion were unverified for this historical baseline |
| Home Assistant Marketplace | HA 2026.11.0b1 source reviewed; metadata and offline package checks prepared. Installation, migration, update and recovery remain unverified; see [Distribution](distribution.md) |
| Other climate integrations | Provisional; require integration-specific checks |
| Physical heating response | Unverified; activity and valve readings do not prove heat delivery |

Beta.4 passed **135 unit tests, 81 browser tests and 5 packaging tests**. Coverage includes configuration preservation, provider identity and readiness, command races, no replay after reconnect, escaped rendering and degraded observations. The built module's health checks retain amber for incomplete observations and red for disconnected or unavailable thermostats. A completed scoped security review reported no findings.

These results apply to the recorded versions and scenarios. They do not establish compatibility with every thermostat, browser or Home Assistant release.

RC.1 changed release identity and packaging and preserved thermostat commands, provider interpretation, response-arc rules or the health LED. A timed RC observation must record its own build identity, start and checkpoints. Historical beta checks do not count as an RC soak.

### Beta.5 disabled-lock correction

The correction covered VT reporting `is_lock_configured: false` with a residual true locked flag, plus unknown configuration and removal while a lock dialog is open. Synthetic source and built-module checks are recorded in the [beta.5 guide](beta-5.md). No beta.5 installation, physical control or HACS lifecycle acceptance is claimed.

### Optional switch development coverage

The tested optional control targeted one registered standard climate plus one registered switch, with both-direction confirmation and visual enrollment. Synthetic fixtures cover Honeywell-like On/emergency-heat and Off/system-Off effects, unknown identity/state, registry/session invalidation and explicit-target request ordering. This is not real Honeywell, HACS/Marketplace or physical-device acceptance. Unsupported helpers, VT, group/template switches and multiple mappings remain explicit. Accounts unable to read/subscribe to the entity registry cannot use this optional row.

### Beta.6 observations and beta.7 correction

On HA 2026.11.0 with VT 10.6.3, a manual beta.6 trial passed passive rendering, editor cancellation and browser reconnect checks. An inert VT fixture confirmed that explicitly disabled locking permits deliberate temperature changes and that restoring the original lock settings blocks them again. These checks do not prove physical heating or installer lifecycle behavior.

The optional switch test found that HA frontend metadata used an own `device_id: undefined` while its registry API returned `device_id: null`. Beta.6 falsely reported unavailable registry proof. Beta.7 accepts only those equivalent absent device IDs; actual device changes and other identity mismatches remain blocked. Synthetic tests cover both selected entities and confirmation invalidation.

### Beta.7 Lab acceptance — 6 November 2026

The [exact beta.7 module](beta-7.md#exact-package) was manually installed on HA **2026.11.0** with VT **10.6.3**. A registered generic thermostat and a dedicated built-in Command Line switch both exposed the absent device-ID shapes above; registry proof was verified for both. The switch ran only inert commands and reported state optimistically, with no physical device attached.

| Check | Recorded result |
| --- | --- |
| Passive rendering and editor open/cancel | No TI service requests in the monitored window |
| Confirmation cancellation | No request; the fixture remained Off |
| Confirmed On and Off | Each sent one TI request and one corresponding HA service event; acknowledgement plus a newer matching switch state reached the observed result |
| Passive reconnect | Current attached card regained registry proof; no replay |
| Thermostat commands during the isolated functional test | None observed |
| Cleanup and coexistence | Temporary fixture and enrollment removed; original dashboard configuration restored; other resources and legacy TI preserved |

One Core restart loaded the test fixture; a frontend module update itself does not require a Core restart. Startup/provider events and the later fixture cleanup reload were recorded separately from the functional On/Off pair. These results do not claim globally zero climate activity or uninterrupted observation during the restart.

At the end of the recorded interval, HA was connected, Repairs was empty and the captured log response had no ERROR records. Startup output-availability warnings recovered within the interval; known VT native-temperature deprecation warnings remained. This is dated, bounded health evidence, not a warning-free or continuous-uptime claim.

The test establishes the real-HA registry, frontend and service path for this inert fixture. Its reported state is not independent physical feedback or proof of causation. Real Honeywell behavior, broader backend permissions, physical phone/tablet and Companion acceptance, HACS/Marketplace installer lifecycle, backup restore rehearsal and a new controller-managed soak remain unverified. TI remains a standalone card; the Lab controller is test infrastructure, not a product dependency.

### RC.2 acceptance boundary

Named-release Marketplace selection, passive installation checks, bounded controls and maintainer-observed heating had [dated RC.2 evidence](rc2-validation.md). Earlier beta.7 inert-switch tests remain specific to beta.7. At the time of RC.2, default catalogue admission, wider physical-device support, a formal RC.2 soak and complete update/removal/recovery acceptance were unverified.

### Unreleased RC.4 control-icon refinement

The unreleased RC.4 build added exact advertised preset indicators, read-only ownership/House/schedule mappings, a combined source/preset icon with VT and circled-P marks, VT outside temperature and auto start/stop observations. The latter uses the inspected VT 10.6.5 attribute shape and opens only a uniquely verified same-device/config-entry native switch. It does not broaden ordinary optional-switch eligibility.

Synthetic browser coverage includes state separation, acknowledgement without observation, contrary-preset retirement, wrong/missing registry targets, delayed replies after context loss, native-editor mapping round trips, and phone/tablet/desktop plus a 250px card layout. The 17 November Lab trial also verified the native auto start/stop dialog and its explicit Off/On actions on an inert fixture. This result applies to the exact `d7701409…` module and recorded paths; Stable installation, physical response and formal soak remain separate.
