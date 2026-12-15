---
name: crankdex-troubleshooting
description: Diagnose missing Playdate alerts, voice, project visibility, approvals or connection to the Crankdex Bridge.
---

Start with playdate_diagnostics. Share only statuses and versions. If the service is absent, use playdate_configure and Apply and start. If the browser didn't open, tell the user to run node plugins/crankdex/bin/crankdex.cjs setup --manual locally from the extracted catalog. Keep the link private.

Compare plugin_version (the running MCP process), version (the local service), app_version and app_build (the connected Playdate app). Older devices and disconnected consoles may report null or omit device fields. Never infer the Playdate version from the plugin or service.

Check that Crankdex is open and unlocked, the host is awake, and both use the same private LAN. Check the selected interface and port 7341. Press B on the console home screen to edit the IP. Do not forward ports. On Windows use the same native environment for Codex, Node, the project and whisper-cli. Network isolation in WSL or containers can prevent connections.

For missing history check all_projects or the exact project root, Codex home and history_available. On RC2 snapshot_sessions counts recent chats (up to 12), snapshot_pinned counts shared pinned chats (up to 32), and snapshot_projects spans both lists. For missing pins, verify both ends run RC2, Node 22.13+ has SQLite support, and the chats are local to the selected Codex profile. Use left or right in the chat list. For voice verify whisper-cli on PATH, the model download and mic permission. For choices check desktop_replies. For approvals check the trusted hook and Bash toggle. Unsupported requests stay in Codex. Never read credentials, audio or transcripts to diagnose pairing.
