# Crankdex

Follow Codex on your [Playdate](https://play.date/). Turn the crank to scroll through a chat, pick an answer with the D-pad, or hold **A** to dictate a reply. Review the text before you send it.

<p align="center">
  <a href="docs/mockups/home.png"><img src="docs/mockups/home.png" width="48%" alt="Crankdex home on Playdate, showing one task running and three chats"></a>
  <a href="docs/mockups/menu.png"><img src="docs/mockups/menu.png" width="48%" alt="Reply menu with two choices, voice recording, quick replies and text input"></a>
</p>

[Download RC2](https://github.com/diefferson/crankdex/releases/tag/v1.0.0-rc.2) · [Installation](#installation) · [Screen gallery](docs/GALLERY.md) · [Privacy](PRIVACY.md) · [Protocol](protocol/specification.md) · [Build guide](docs/RELEASE.md)

Crankdex pairs a Playdate app with a local Codex plugin for Windows, Linux and macOS. Pair once over USB. After that, the two devices communicate over your private Wi-Fi network. The plugin uses your existing local Codex profile. Crankdex needs no separate account, relay or API key.

## Recent and pinned chats

Press **A** on the home screen, then press **left** or **right** on the D-pad to switch tabs. Turn the crank to highlight a chat and press **A** to open it.

| Recent | Pinned |
| --- | --- |
| [![Recent tab with a running search task and a completed export fix](docs/mockups/sessions.png)](docs/mockups/sessions.png) | [![Pinned tab with the weekly forecast chat selected](docs/mockups/pinned.png)](docs/mockups/pinned.png) |
| Up to 12 unpinned chats. Pending questions and running tasks come first. | Up to 32 shared local chats in the same order as your Codex sidebar. |

Pin or unpin a chat in Codex and the list updates over Wi-Fi. Each chat appears in one tab. Both tabs respect your project selection. Inside a chat, **left** and **right** move between chats in the current tab. Press **B** to return to the list.

## What you can do

- **Follow work across projects.** Choose specific project folders or turn on **All projects** to include future local projects automatically.
- **Answer questions.** Choose an option, type a response or use a quick reply. Codex can ask questions through the plugin's Model Context Protocol (MCP) server.
- **Dictate a reply.** Record up to 60 seconds. Optional local Whisper transcription runs on your computer. Edit the result on Playdate before sending.
- **Keep the screen on your desk.** Use desk mode and set alerts to repeat, sound once or stay muted. Audio and on-screen alerts require the app to be open and the device unlocked. Playdate OS controls the LED.

<p align="center">
  <a href="docs/mockups/question.png"><img src="docs/mockups/question.png" width="32%" alt="Codex asking whether to add a test for an edge case"></a>
  <a href="docs/mockups/voice.png"><img src="docs/mockups/voice.png" width="32%" alt="Recording a spoken answer on Playdate"></a>
  <a href="docs/mockups/review.png"><img src="docs/mockups/review.png" width="32%" alt="Reviewing the transcribed reply before sending"></a>
</p>

The screens above come from the Playdate Simulator with fictional projects and synthetic speech. The app and setup wizard support English and Portuguese.

## Installation

### 1. Get both packages

Use Playdate OS 3.1.2, a USB data cable, Node.js 22.13 or later with built-in SQLite for pinned chats and a Codex build with plugin support. Check `node --version` and `codex plugin --help` in a terminal. On Windows, run PowerShell, Node and Codex on the same host as the USB drive and workspace.

Download both packages from [Crankdex RC2](https://github.com/diefferson/crankdex/releases/tag/v1.0.0-rc.2).

- [Crankdex.zip](https://github.com/diefferson/crankdex/releases/download/v1.0.0-rc.2/Crankdex.zip) contains the Playdate app (build 10).
- [Crankdex-Plugin.zip](https://github.com/diefferson/crankdex/releases/download/v1.0.0-rc.2/Crankdex-Plugin.zip) contains the Codex plugin, local service and setup wizard.

GitHub's source archives omit the generated plugin executable. To build both packages yourself, follow the [build guide](docs/RELEASE.md). Already paired? See [Upgrading to RC2](#upgrading-to-rc2).

Install **Crankdex.zip** through [Playdate Sideload](https://help.play.date/games/sideloading/) or copy the extracted `Crankdex.pdx` folder into `Games` in Data Disk mode. Launch the app once.

### 2. Install the Codex plugin

Extract **Crankdex-Plugin.zip** to a permanent folder. In the extracted `Crankdex` directory containing the hidden `.agents` folder, run these commands in PowerShell, Bash or Zsh.

```sh
codex plugin marketplace add "$PWD"
codex plugin add crankdex@crankdex-local
```

Restart Codex, open a local project and ask **“Use Crankdex to connect my Playdate.”** A local setup page opens. If it does not open, run `node plugins/crankdex/bin/crankdex.cjs setup --manual` from the extracted directory. Open the private link on the same computer within 15 minutes. Keep it private.

### 3. Choose what appears on Playdate

Select the Codex home containing `sessions`. By default, enter one absolute project path per line, such as `C:\Projects\Shop` or `/home/alex/projects/shop`. Each worktree and subfolder requires its own entry.

**All projects** includes history and alerts for current and future local projects in this profile. Clear it to restore your previous list of folders. Voice and Bash approvals are separate options and start off.

### 4. Pair over USB

1. Connect Playdate and select **Settings → System → Reboot to Data Disk**.
2. Refresh setup on your computer. Select the network shared with Playdate and the root of the PLAYDATE volume, such as `E:\` or `/media/alex/PLAYDATE`.
3. Choose **Pair via USB** and confirm. Each pairing replaces the previous key.
4. Eject the drive, reopen Crankdex and allow local network access. Keep the computer awake and Playdate unlocked.
5. In Codex, ask **“Use ask_playdate to ask whether to test now or later.”** Select an answer on Playdate and confirm it.

## Controls

| Control | Action |
| --- | --- |
| **A** | Open a chat, choose a reply or confirm the reviewed answer |
| **B** | Go back, cancel a recording or leave a question for the computer |
| Crank | Scroll through the chat or a list |
| Left / right | Switch Recent and Pinned in the list, switch chats in a conversation, or select an action during review |
| Hold **A** in a chat | Dictate a message and release to finish |
| System menu | Change desk mode and alert preferences |

### Replies and drafts

A direct MCP question stays open for 120 seconds, including recording and review. Supported numbered `question_for_user` cards in a final Codex reply use `codex queue` when available. A queued reply may still be waiting to run. Other forms and questions can stay in Codex.

**Send reply** answers the pending question. **Save on PC** writes a local draft without posting it to the chat.

### Optional voice input

Install a recent [whisper.cpp](https://github.com/ggml-org/whisper.cpp) build with `whisper-cli` or `whisper-cli.exe` on PATH. It must read WAV from standard input and write text to standard output. Restart Codex, enable voice and apply the settings. The setup wizard downloads Whisper Small (about 465 MB) and verifies its SHA-256 checksum. Transcription uses the CPU.

Choose **Record message** and press **A** to finish, or hold **A** in a chat. Press **B** to cancel. Check the transcript before sending.

### Optional command approvals

To use Bash approvals, review and trust the hook in Codex and enable the separate toggle in setup. Command arguments and paths may appear on the unlocked device. Read the entire command and hold **A** for one second to allow it once, or select **Deny**. Pressing **B**, losing the connection or waiting 30 seconds leaves the decision on the computer. Existing Codex policies still apply.

## Troubleshooting

Run `playdate_diagnostics` to compare the active MCP plugin (`plugin_version`), the local service (`version`) and the connected Playdate app (`app_version` and `app_build`). RC1 build 9 is the first device build that reports these fields. They are null while disconnected or unavailable on an older app. The setup page also shows the connected app version and build.

| Symptom | What to check |
| --- | --- |
| Playdate is offline | Run `playdate_diagnostics`. Check the selected private network, firewall and TCP port 7341. Never forward the port. Press **B** on the home screen to update the computer's IP address. |
| Chats are missing | Check the Codex home, folder paths or **All projects**. Check `history_available` and `snapshot_projects`. The last lists sent to Playdate are counted separately in `snapshot_sessions` (Recent) and `snapshot_pinned` (Pinned). |
| Pinned is empty | Pin a local chat in the shared Codex profile. Check the project folder and Node.js version. Current desktop profiles need built-in SQLite. |
| Only one list appears | Check that the Playdate app and local service both run RC2. Follow the upgrade steps below. |
| Replies are unavailable | Check `desktop_replies`. Set `CRANKDEX_CODEX` to the absolute path of a compatible Codex CLI before launching Codex if it is outside PATH. |
| The language changed but menu labels did not | Reopen Crankdex on Playdate. |

## Maintenance

**Service.** Pairing starts a separate Node process that can outlive a chat. Automatic startup happens when Codex loads the plugin. **Stop** pauses the service until you choose **Apply and start**. If you disable automatic startup, resume manually after reboot.

### Upgrading to RC2

Existing CD2 pairings from beta.2 onward remain valid. Keep your Playdate saved data.

1. Choose **Stop** in Crankdex setup. Replace the extracted plugin folder with the new one at the same path.
2. Run `codex plugin add crankdex@crankdex-local` again. Fully quit and reopen the application hosting Codex so it loads the new MCP process.
3. Open Crankdex setup and choose **Apply and start**. Your project settings still apply.
4. Update the [Playdate app](#1-get-both-packages) and reopen it on Wi-Fi. Run `playdate_diagnostics` in Codex. Look for `1.0.0-rc.2` in `plugin_version`, `version` and `app_version`, and `10` in `app_build`.

### Older installations and removal

**Migrating from older builds.** For 0.2.x, stop the old terminal process or remove its agent and hook using the old installer. Run `codex mcp remove crankdex` only if you registered that standalone MCP. For beta.1, use **Remove service and data** in the old setup. Preserve drafts, install both new packages and pair again. Keep old private archives out of distribution.

**Removing Crankdex.** Use **Revoke** to forget a console. For full removal, call `playdate_uninstall` and confirm locally. Then run `codex plugin remove crankdex@crankdex-local` and `codex plugin marketplace remove crankdex-local`. Delete the extracted folder, Playdate app and saved data separately. Local drafts survive removal.

## Source map

| Directory | Contents |
| --- | --- |
| `playdate/` | Playdate Lua app, C audio capture and encryption |
| `plugins/crankdex/` | Codex plugin manifest, MCP registration, skills and hook |
| `bridge/` | Local service, setup wizard, session reader and voice transcription |
| `protocol/` | [CD2 wire protocol](protocol/specification.md) |
| `scripts/` and `tests/` | Build tools, packaging and integration tests |

Crankdex is an independent project. Original code is available under the [MIT license](LICENSE). See [Privacy and permissions](PRIVACY.md) before sharing a device.
