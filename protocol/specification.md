# CD2 protocol

Crankdex connects one Playdate at a time to a TCP listener on port 7341. The service binds to a specific private IPv4 address. The simulator can use loopback. Lines end in LF.

## Provisioning

The setup wizard generates a 32-byte key on the computer with Node's `crypto.randomBytes`. In Data Disk mode it writes one ASCII line to `Data/dev.diefferson.crankdex/crankdex.pair`, followed by LF.

```text
CD2 <private IPv4> <pt|en> <64 hexadecimal digits>
```

The wizard verifies the file and stores the key in the user's private state directory. Playdate imports the ticket into its datastore, verifies the saved record and deletes the transfer file. The device resets its counter only when it replaces the key. CD2 rejects CD1 clients. Migration preserves desk mode and sound preferences.

## Connection and framing

1. Before each attempt, Playdate increments its persistent counter and verifies the saved value. It sends the four-byte counter as eight hexadecimal characters. The maximum value is `0x7fffffff`. Pair again with a new key when the counter runs out.
2. The computer replies with `CD2`, a space and a fresh 16-byte random challenge encoded as hexadecimal.
3. The computer sends an encrypted `hello`. Playdate responds with `auth` and the computer confirms with `online`. An interactive client sets `interactive=true` in `auth`. The online message includes `input`, `voice`, `replies` and `seed`.

Starting with RC1 build 9, `auth` can include `app_version` (a version string) and `app_build` (a positive integer) from the Playdate app's own pdxinfo. The service exposes these optional values only for the current authenticated connection. Missing or invalid values are reported as null. Neither field determines access or protocol compatibility.

All frames after the challenge use XChaCha20-Poly1305. Each line encodes the ciphertext and its trailing 16-byte authentication tag in hexadecimal. The plaintext is a JSON object of up to 16 KiB or a binary voice chunk. The 24-byte nonce concatenates the 16-byte challenge, the four-byte client counter and a big-endian 32-bit frame number. Independent counters start at zero. The high bit marks frames from Playdate to the computer. Authentication or sequencing failures close the connection. This application-layer encryption over TCP provides no forward secrecy.

The computer sends `ping` every 15 seconds. The client replies with `pong`. The service disconnects after 42 seconds without incoming traffic.

## Sessions and alerts

After `online`, each `session.snapshot` replaces the chat index. The service selects up to 12 chats for `sessions`, prioritizing pending choices, running tasks and recent activity. With `pinned_tabs: true` in `auth`, RC2 also sends a disjoint `pinned` array in desktop order, with the same item schema and up to 32 chats. The combined snapshot is capped at 15,000 UTF-8 bytes. An empty array indicates no available pins. Omission preserves the earlier single list. Desktop choices require a verifiable session file. Selected folders match exact project roots by default. The optional **All projects** setting includes current and future local projects in the configured Codex home. Subagent sessions are excluded.

A change updates the message version or session state. The client requests history when the version changes. A `history.request` includes `id` and an optional `before` cursor. The `history` reply contains messages in chronological order and the next cursor. Zero means there are no older messages.

The state `failed` represents `task_failed`. A canceled turn (`turn_aborted`) becomes `stopped`. The optional flag `needsReply=true` distinguishes a completed task with a pending choice and avoids a second completion alert. Local reminders respect the original question and approval deadlines.

## Questions and drafts

Only interactive connections receive MCP questions. A `notification` carries a short informational alert without requesting a response.

- `question.requested` includes a unique ID, project, question, options, voice availability and remaining seconds. Up to five MCP questions may be pending. The server's 120-second deadline includes recording and review.
- `question.respond` returns the ID, text and source or `decision=mac` to defer to the host. The name `mac` is retained on all platforms. A `question.resolved` event clears the alert. Approval requests use separate IDs.
- `message.save` includes a unique message ID, a target session and text. The service validates the target and creates a private draft file exclusively before returning `message.saved`. An existing draft with that ID cannot be overwritten. Rejected requests receive `message.error`.

The client does not automatically resend replies after a disconnect.

### Desktop choices

The service reuses the question events for supported numbered cards in the last final assistant message. It extracts each card before paginating history and gives each presentation a random ID separate from MCP requests. A new message, turn or removal closes the old card. Reconnection restores eligible choices from the last 24 hours. Opening a chat can bring back a dismissed question.

The original session UUID identifies the destination. Before invoking a compatible Codex CLI directly, the service rechecks the file revision and decision identifier. An exclusive marker in the state directory prevents duplicate delivery after reconnection. The marker records only a derived identifier.

### Optional approvals

An `approval.requested` event includes a one-time ID, session, working directory, command, reason and deadline. The service binds the ID to the original hook invocation. An `approval.respond` message accepts `allow`, `deny` or `mac`. The first valid response consumes the ID. The event `request.resolved` clears the prompt. The socket accepts decisions for existing requests only. Bash approval forwarding requires the separate approval setting and a trusted hook.

## Audio

Playdate reserves up to 60 seconds of mono 44.1 kHz PCM in RAM (5,292,000 bytes plus the filter margin). Releasing A, finishing from the menu or reaching the limit stops recording. Discarding before transmission frees memory without sending audio.

After stopping the microphone, Playdate sends `voice.start` with an eight-character hexadecimal ID and a target session or question. A 49-tap FIR filter precedes conversion to 16 kHz mono signed 16-bit little-endian PCM. Each binary plaintext starts with the ASCII byte `V`, followed by eight ID bytes and up to 1,000 samples. Voice and JSON frames share the encrypted envelope and frame counter.

The client sends at most two chunks per update, pausing at 4,096 pending TCP bytes. The progress indicator measures bytes handed to the socket. The client cancels after 20 seconds without progress. The service enforces a 70-second inactivity timeout between chunks and a maximum of 1,920,000 PCM bytes.

The client closes the upload with `voice.finish`. The service sends `voice.processing` before transcription, then `voice.result` or `voice.error`. The client can send `voice.cancel`. The user reviews the text on Playdate before sending it.

## Local service and MCP

Codex launches the Node.js MCP server over stdio. A separate process maintains the Playdate connection. The configuration wizard uses a temporary link on a dynamic port at `127.0.0.1`, checks the request origin and requires local confirmation.

The service uses `bridge.sock` in the private state directory on Unix and a per-profile named pipe on Windows. MCP and the hook authenticate local requests with HMAC-SHA256 using a secret separate from the CD2 key. Project requests carry an absolute root. Status reports versions, availability and snapshot counts without paths or chat text.

The `ask_playdate` adapter keeps the underlying connection open for a pending question. After 45 seconds it returns `pending` and a random temporary continuation token bound to the process, project and question. Repeat the same call with `continuation` up to twice. This neither resends the question nor extends the 120-second deadline. On error or timeout, ask in chat.
