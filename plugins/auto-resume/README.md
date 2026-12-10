# auto-resume

When a Claude Code chat stops because the usage limit was hit, this mod waits until two minutes after the limit resets and then sends the chat a short "carry on" message, so the work picks up by itself. The status line shows "Auto-resume at <time>" while it waits. If the reset time is unknown it tries again every 30 minutes, up to 12 times. Sending a message yourself cancels the wait. It works only while the Claude app is open and the computer is awake, and only in Claude Code chats (not the Chat tab).
