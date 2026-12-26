# HACS on earlier Home Assistant installations

Before downloading the card, back up Home Assistant and check who owns the installation folder and its resources. If switching from a manual installation, keep the previous module, URL and saved configuration, then close affected dashboard tabs. [HACS installation and resource checks](https://github.com/senyo888/thermal-intelligence/blob/main/docs/hacs.md)

Check the [latest published release](https://github.com/senyo888/thermal-intelligence/releases/latest). For a new installation, wait until HACS offers that version before downloading. If you already use the card, keep your current installation until the versions match.

Search HACS for **Thermal Intelligence**, open the **Dashboard** card by **senyo888** and download the published version. If HACS already manages your card, update its existing entry.

If the card does not appear in search, open **Custom repositories** and add `https://github.com/senyo888/thermal-intelligence` as **Dashboard**. Open the newly added **Thermal Intelligence** entry, select the published version and choose **Download**.

After downloading, check the HACS resource URL. If you manage resources in YAML, update the existing standalone entry or add the HACS URL once as a JavaScript module. Remove an old manual entry only if a separate duplicate remains. Confirm one standalone registration, then open a fresh dashboard tab and choose **Thermal Intelligence Thermostat**.

A test using HACS 2.0.5 on an isolated Home Assistant Core 2026.10.4 instance installed v1.0.3, updated v1.0.2 and restored the previous version with the same resource ID. It used simulated downloads. A live catalogue installation and full backup restore remain unverified. [Checksums and coverage](https://github.com/senyo888/thermal-intelligence/blob/main/docs/compatibility.md#103-package)

On Home Assistant 2026.11 or later, use [Marketplace](https://github.com/senyo888/thermal-intelligence/wiki/Installing-with-Marketplace). For recovery, follow the [update and rollback guide](https://github.com/senyo888/thermal-intelligence/blob/main/docs/migration.md).
