# Thermal Intelligence Wiki

<img src="https://raw.githubusercontent.com/senyo888/thermal-intelligence/e5b3693982ebbf6b029ba7baa0c3648833744be9/assets/presentation/thermal-intelligence-header.png" alt="Thermal Intelligence — thermostat control for Home Assistant" width="100%">

[![Latest published release](https://img.shields.io/github/v/release/senyo888/thermal-intelligence?label=Release&color=725691)](https://github.com/senyo888/thermal-intelligence/releases/latest) [![Latest published package manifest version](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fgithub.com%2Fsenyo888%2Fthermal-intelligence%2Freleases%2Flatest%2Fdownload%2Fmanifest.json&query=%24.version&label=Manifest&color=536b87)](https://github.com/senyo888/thermal-intelligence/releases/latest/download/manifest.json)

## Start here

Search for **Thermal Intelligence** by **senyo888** in the Dashboard catalogue. [Install the card through Marketplace](https://senyo888.github.io/thermal-intelligence/install/) once it offers the [latest published release](https://github.com/senyo888/thermal-intelligence/releases/latest). Then choose **Thermal Intelligence Thermostat** in the card picker. [HACS on older Home Assistant systems](https://github.com/senyo888/thermal-intelligence/wiki/HACS-custom-repository)

**Updating an existing installation?** If v1.0.3 is unavailable in the published releases or your installer, keep your current card. Once both list the release, update the existing Marketplace or HACS entry and reopen your saved dashboard in a fresh tab. [Release notes](https://github.com/senyo888/thermal-intelligence/releases/latest) · [Update and rollback](https://github.com/senyo888/thermal-intelligence/blob/main/docs/migration.md)

**New in v1.0.3** · Open VT 13 Auto Start/Stop controls from the card. See both Lyric targets during automatic changeover. [Check your thermostat and settings](https://github.com/senyo888/thermal-intelligence/blob/main/docs/migration.md#updating-to-v103).

## Set up your first room

[Honeywell Lyric changeover targets](https://github.com/senyo888/thermal-intelligence/wiki/Honeywell-Lyric) · [VT 13 Auto Start/Stop and VT 12 Follow](https://github.com/senyo888/thermal-intelligence/wiki/Versatile-Thermostat)

Follow the [first-room guide](https://senyo888.github.io/thermal-intelligence/first-room/) to set up the dial, or open the [configuration walkthrough in the Wiki](https://github.com/senyo888/thermal-intelligence/wiki/Configuration).

1. **Set up your room.** Select a climate entity and save. Expose [VT readings or your own sensors](https://github.com/senyo888/thermal-intelligence/wiki/Configuration#choose-your-sources), then [arrange the header](https://github.com/senyo888/thermal-intelligence/wiki/Configuration#arrange-the-top-row).
2. **Read the result.** Learn what the [arc, slope ring, status chip and LED](https://github.com/senyo888/thermal-intelligence/wiki/Reading-the-card) tell you. To enable the optional warming response, follow the [temperature response walkthrough](https://github.com/senyo888/thermal-intelligence/wiki/Configuration#set-up-temperature-response).

[Complete settings and YAML](https://github.com/senyo888/thermal-intelligence/blob/main/docs/card-configuration.md)

## Find your way

- [Thermal Intelligence in your home](https://github.com/senyo888/thermal-intelligence/wiki/Architecture-and-ownership) explains the sources, observations and control boundaries.
- [VT lock control](https://github.com/senyo888/thermal-intelligence/wiki/VT-lock-control) covers administrator actions and provider behaviour.
- [Marketplace](https://github.com/senyo888/thermal-intelligence/wiki/Installing-with-Marketplace) covers Home Assistant 2026.11 and later; [HACS](https://github.com/senyo888/thermal-intelligence/blob/main/docs/hacs.md) covers older installations.
- [Troubleshooting](https://github.com/senyo888/thermal-intelligence/wiki/Troubleshooting) helps with resource loading, observations and rollback.

[Compatibility by version](https://github.com/senyo888/thermal-intelligence/wiki/Compatibility) covers stable releases and earlier prereleases.

[Website](https://senyo888.github.io/thermal-intelligence/) · [Repository](https://github.com/senyo888/thermal-intelligence) · [Changelog](https://github.com/senyo888/thermal-intelligence/blob/main/CHANGELOG.md)
