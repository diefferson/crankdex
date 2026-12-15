# Crankdex 1.0.0-rc.2

[Download RC2](https://github.com/diefferson/crankdex/releases/tag/v1.0.0-rc.2) · [Upgrade instructions](../README.md#upgrading-to-rc2) · [Screen gallery](GALLERY.md)

## Changes

RC2 build 10 adds **Recent** and **Pinned** tabs. Use left or right in the list to switch. Pin or unpin in Codex to update the device. Recent keeps up to 12 other chats. Pinned follows desktop order for up to 32 shared local chats within the snapshot size limit. Current desktop databases require Node 22.13+ with built-in SQLite. A missing or unsupported database leaves recent chats available.

Install both RC2 packages and apply settings again to enable the tabs. Existing CD2 pairings remain valid. Verify `snapshot_sessions` and `snapshot_pinned` after reconnecting. Older clients keep the single list.

## Compatibility

RC1 build 9 reports the Playdate app version and build through the authenticated CD2 handshake. Check `app_version` and `app_build` with `playdate_diagnostics` after installation. The first RC1 review build (8) and earlier CD2 devices remain compatible and leave these fields empty.

All projects is optional and includes future local projects. Existing folder filters remain in effect until changed. Upgrading the plugin from beta.2 only requires applying settings again. The beta.2 console app remains compatible.

The same JavaScript MCP, local browser setup and service run on Windows, Linux and macOS. The service starts on explicit pairing or application of settings and optionally when Codex loads the plugin. USB key storage, settings and the optional whisper.cpp CLI are local to the computer. Migrating from 0.2.x or beta.1 requires a new USB pairing. CD2 retains the encrypted device protocol and the console bundle identifier.

## Build and verify

Use a clean checkout. Node 22.12+ and npm suffice for the plugin. Running `npm ci --ignore-scripts` and `npm run package` installs build dependencies and stages the catalog. No npm install happens during end-user setup. The source catalog lacks generated files. Install the extracted ZIP.

For both archives on x86-64 Linux use a recent system such as Debian 13 with Python 3, Node 22.12+, curl, GCC, ARM GCC, newlib, libpng and Lua 5.4. The console build uses SDK 3.1.2, the accented Roobert font from SDK 3.0 and Monocypher 4.0.2. The setup script verifies downloaded hashes. Review the SDK and font terms before publishing. The MIT license covers original code.

```sh
sudo apt-get install gcc-arm-none-eabi libnewlib-arm-none-eabi libpng16-16t64 lua5.4
bash scripts/linux-sdk.sh
npm ci --ignore-scripts
python3 scripts/build.py
npm run package
npm test
lua5.4 tests/pairing.lua
lua5.4 tests/alerts.lua
lua5.4 tests/recording.lua
(cd dist/portable && sha256sum -c SHA256SUMS)
```

For a manually installed toolchain, set PLAYDATE_SDK_PATH, PLAYDATE_FONT_SDK, MONO (the Monocypher src directory) and optionally ARM_GCC. The build uses the host pdc and produces only the ARM version of the Playdate application.

Run `python3 tests/catalog.py` using a plugin-capable CLI on PATH or `CODEX_BIN` pointing to the executable. This test installs into an isolated profile. For the optional Portuguese transcription test, set `TEST_PCM` to a synthetic 16 kHz mono s16le clip containing the Portuguese word for plan (`plano`) and `TEST_MODEL` to `ggml-small.bin` before running `npm test`.

## Reproduce the screen gallery

1. Build the plugin and install a local `whisper-cli`. Set `PLAYDATE_SDK_PATH`, `SIMULATOR` (the simulator executable), `SIM_EXTENSION` (the simulator pdex library built from the same C sources for that host) and `TEST_MODEL` (the local Whisper Small model).
2. Set `TEST_PCM` to **English** synthetic speech in raw 16 kHz mono s16le format. Use a short sentence containing “test”, such as “Yes, add the test first. Then update the filters and run the full suite.”
3. Run `node tests/smoke.mjs`. It uses loopback, fictional conversations and a disposable key. Check all 12 captures under `.local/preview/` before copying the PNGs to `docs/`. Never copy the demo bundle, ticket or voice sample into the repository.
4. With `rsvg-convert` from librsvg on PATH, run `node scripts/mockups.mjs` to render the device frames. Open `docs/index.html` locally to review the screens. Package again to include the updated gallery.

## Release checklist

- Match the version in package.json, plugin.json, pdxinfo and the release tag. Update the build number and guides.
- Check both CI jobs for Node on Windows and Linux and the Linux console build. Run the extracted package on native Windows, Linux and macOS with private profiles. Verify USB discovery, explicit project grants, first test alert, auto-start, update, pause, revocation and uninstall. Inspect file permissions and firewall prompts.
- Test two independent devices. Reject an old key and a project with the same basename. Verify address changes, network loss, lock, sleep and wake. Never ship a pairing ticket or a user profile.
- Exercise choices, queue unavailable, stale decisions, hook denial, fallback to the computer and 120-second timeout. Review both voice modes at 5, 12 and 60 seconds, mute and reduced flashing. Check both languages.
- Dispatch the release workflow on a matching tag for staging only. Share exactly Crankdex.zip, Crankdex-Plugin.zip, THIRD-PARTY.txt and SHA256SUMS from dist/portable. Keep the previous private builds out of distribution. No external publication or store submission happens automatically.
