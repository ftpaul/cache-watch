# cache-watch

A mod for Claude Code. It helps you avoid expensive messages in old or large sessions.

**This mod blocks messages.** Read "What it does" before you install it.

## What it does

- Shows a line above the message box: cache time left and context size.
- Turns the line yellow when the context reaches 150K tokens.
- Blocks your message if the session was idle for more than 1 hour. It then writes a summary, so you can start a new session.

When it blocks a message, the summary and your unsent message are:

- copied to the clipboard (macOS only)
- saved in `~/.claude/session-handoffs/`

To send the message in the old session anyway, start it with `continue:`.

## Cost and data

The summary is one call to Claude Haiku on your account. It sends up to 120,000 characters of the session. The line above the message box makes no model calls.

The saved summaries stay on your computer until you delete them.

## Install

In a terminal session of Claude Code:

```
/plugin install cache-watch --marketplace ftpaul/cache-watch
```

Answer `y` to add the marketplace, then choose a scope.

In the desktop app: click **+** next to the message box, then **Plugins**. Add the marketplace `ftpaul/cache-watch`, then add the plugin.

## Change the limits

Edit these values at the top of `hooks/register.tsx`:

- `STALE_MS`: idle time before a message is blocked
- `LARGE_TOKENS`: context size that turns the line yellow

The messages say "1 hour". If you change `STALE_MS`, change that text too.
