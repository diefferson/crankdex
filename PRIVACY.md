# Crankdex privacy


Crankdex enumerates the selected Codex home's sessions directory and reads session metadata to match exact project roots. By default only selected folders share history and notifications. Enabling All projects includes every current and future local project in that Codex profile. The service reads pin metadata from the local Codex state database or the older sidebar preferences file. For shared pinned chats without a session file, it reads user and assistant messages from the local history database. Both databases open in read-only mode. The service keeps recent text in memory. Anyone holding an unlocked Playdate can see shared data. The optional permission hook can show command arguments and paths. Keep it off when those may contain secrets.

Setup uses a temporary loopback browser page. Keep the link private. USB transfers a random key to the console, which deletes the ticket after importing it into saved data. The computer stores settings and keys in an unencrypted file inside the user profile. On Unix the directory is private (0700) and the file uses 0600. On Windows the folder inherits the LocalAppData profile permissions. Protect backups and disk access. Revoke a lost console. Use a trusted LAN. The encrypted transport has no forward secrecy. Programs running as the same user share the local trust boundary.

There is no Crankdex telemetry. Hugging Face sees the optional model download. The microphone sends audio to the computer. Whisper receives WAV through a pipe for local transcription. Confirmed replies enter Codex under its policies. Queued replies can briefly appear in local process arguments. Sideload and Codex have separate policies.

Settings, keys, choice identifiers, the optional model and drafts live in `%LOCALAPPDATA%\Crankdex` on Windows and `$XDG_STATE_HOME/crankdex` or `~/.local/state/crankdex` on Linux and macOS. Removing the service keeps drafts. Delete these and Playdate saved data separately for a full reset.
