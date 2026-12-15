---
name: crankdex-setup
description: Pair, install, configure, pause, update, revoke or remove Crankdex for a Playdate and local Codex on Windows, Linux or macOS. Use for requests like “Conecte meu Playdate”.
---

Use playdate_diagnostics first. For first use, call playdate_setup. Explain that the browser page runs on this computer and needs local confirmation. Give the user the current workspace root to paste if requested. Use exact absolute paths, one per line, by default. All projects includes current and future local projects in the chosen Codex profile. Do not select projects for the user. USB provisioning needs the Crankdex app on the console and Settings → System → Reboot to Data Disk. Select the PLAYDATE drive root, eject it and open Crankdex on the same Wi-Fi. Never ask for a key or read the transfer file or settings.

Use playdate_pair for a replacement device. Use playdate_configure and Apply and start for an update. Automatic start happens when Codex loads the plugin. Optional voice requires whisper-cli from whisper.cpp on PATH and downloads a validated Whisper Small model. Approvals require hook trust and a separate toggle.

For pause, revocation and removal, use playdate_disconnect, playdate_unpair and playdate_uninstall respectively. Verify status after user confirmation. Remove the service before the plugin. Drafts are retained. Never put a private setup URL in the chat.
