# Install with Home Assistant Marketplace

Thermal Intelligence is a **Dashboard** card. On Home Assistant 2026.11 or later, open **Settings → Marketplace** and search for **Thermal Intelligence** by **senyo888**. On an older system with HACS, use the [HACS guide](hacs.md).

Check the [latest published release](https://github.com/senyo888/thermal-intelligence/releases/latest). For a new installation, wait until Marketplace offers that version before downloading. If you already use the card, keep your current installation until the versions match.

Already have a Marketplace-managed card? Update its existing entry, then reopen your saved dashboard in a fresh tab. If you added the standalone JavaScript module manually, complete the resource transition below before opening the dashboard. [Update and rollback](migration.md)

## Before installation

Create a fresh backup, export it and verify the downloaded archive. Retain your card configuration, previous module and resource URL. Check which installer or manual registration owns `www/community/thermal-intelligence/` and its resource URLs. Stop if another installation or unrelated files share that directory. Marketplace updates and removes resources by repository-folder prefix. [Marketplace resource manager](https://github.com/home-assistant/core/blob/74cf5a49c63ed8d4d87717844bf14f79c28c9cea/homeassistant/components/marketplace/repositories/plugin.py)

**Moving from a manual installation?** Keep affected dashboard tabs closed from installation until you have checked the resource URL in step 3 below.

<a id="install-100"></a>
<a id="install-the-stable-card"></a>
<a id="add-the-repository-and-select-a-version"></a>

## Find the card and select a version

1. Open the **Dashboard** listing by **senyo888** in Marketplace. Connect GitHub through Home Assistant if prompted.
2. Choose **Install** and confirm that the version matches the published release. If the catalogue is behind, wait for the listing to update.
3. Check that the standalone module uses the installer URL. For storage-managed resources, keep the registration Marketplace creates or updates in place. For YAML-managed resources, update the existing standalone entry to the installer URL or add it once as a JavaScript module. Remove an old manual registration only if it remains as a separate duplicate. Confirm the installer URL is registered once and preserve separate legacy TI and unrelated resources. If Home Assistant reports that the new `www` directory requires a restart, plan that separately.
4. Open a fresh dashboard tab on each affected client, including any that reloaded during installation. Choose **Edit dashboard → Add card → Thermal Intelligence Thermostat**, select the room’s thermostat and save. [Set up your first room](wiki/Configuration.md)

If the catalogue search returns no match, use **Add from link** with `https://github.com/senyo888/thermal-intelligence` and choose **Dashboard** if prompted. [Official Marketplace instructions](https://www.home-assistant.io/integrations/marketplace/)

## Verify the installation

Check the installed version, the room’s current and target temperatures, and the entity selected in the editor. The v1.0.3 package contains the card module, GPL licence and manifest. Compare the served module with the published size and SHA-256 if the picker or card looks out of date. [Downloads and checksums](compatibility.md#103-package)

## Update and recovery

Use the existing Marketplace entry to update. Keep its generated resource URL and open the saved dashboard in a fresh tab. An [isolated Marketplace test](compatibility.md#103-package) covered installation, update from v1.0.2 and rollback with local downloads. Live installation of v1.0.3 remains unverified. An [earlier upgrade](compatibility.md#101-package) from v1.0.0 to v1.0.1 on Home Assistant 2026.11.2 preserved the dashboard configuration and single resource ID.

Use a verified backup to recover installer state after a failed update. Replacing a JavaScript file recovers only the frontend. [Update and rollback](migration.md)

## Existing HACS installations

Home Assistant 2026.11 takes over HACS repositories and update entities through Marketplace. Existing `/hacsfiles/` resource URLs are supported. Keep working URLs and verify the installed version before changing resources. [How Marketplace handles HACS](https://contributors.home-assistant.io/marketplace/how-it-works/)
