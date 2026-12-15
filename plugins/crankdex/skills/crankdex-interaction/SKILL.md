---
name: crankdex-interaction
description: Send a clarification, choices or a requested notification to a paired Playdate. Use when a user wants to answer on the console or has requested Playdate input for this task.
---

Call playdate_status before asking. Use the current workspace's absolute root as project. Respect project_not_selected and unavailable by continuing in chat. Never substitute another workspace. Use ask_playdate for one concise question with up to six options in the user's language. On pending, call ask_playdate again with the same arguments plus the returned continuation, up to twice. Never reissue a new question while waiting. Only status answered represents a user answer. Fall back to chat on cancellation, timeout or disconnection. Never ask for secrets or permission to execute commands through this tool.

Use playdate_notify for an explicit informational alert. Queued means accepted for delivery. The bridge already announces completed and failed tasks and supported choices. Avoid duplicate alerts. Saving a local draft does not post it into a conversation.
