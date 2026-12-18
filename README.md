# stay-or-go

**Continue this Claude Code session, or start a new one?**

After a long break, your prompt cache expires. Your next message then writes the whole context again, which is expensive in a long session. This mod shows the time left on your cache, and tells you when a new session is likely to cost less. One button copies a summary to take with you.

It never stops a message. It nudges you to make the right decision.

![stay-or-go: the line turns yellow after the cache expires](assets/stay-or-go.gif)

[Watch the full-quality video](assets/stay-or-go.mp4)

## What it does

It shows one line above the message box.

While the cache is warm, the line is gray:

![Gray line above the message box: Cache: 42 min left, Context: 130K](assets/line-gray.svg)

After the cache expires in a large session, the line is yellow and has a button:

![Yellow line above the message box with a Copy summary button](assets/line-yellow.svg)

The images are drawn from terminal output with sample numbers. The desktop app shows the same text in its own style.

All the lines:

| When | Line |
|---|---|
| Claude is working | `Working… · Cache: 59 min left · Context: 130K` |
| Claude is working, first turn of the session | `Working…` |
| The cache is warm | `Cache: 42 min left · Context: 130K` |
| The cache expired | `Cache expired 2 h ago · Context: 130K` |
| The cache expired, and the context is large | `Cache expired 2 h ago · Context: 215K, started at 101K. For a new task, a new session costs less.` |

The yellow line shows only when both are true:

- The session was idle for 60 minutes or more.
- The context is at least 100K tokens larger than at the first response of the session.

Press **Copy summary** to copy a summary of the session. Then start a new session and paste it.

Resumed sessions show the line too. A session that started before you installed this mod does not show the yellow line, because its start size is unknown.

## Why 100K tokens

When the cache expires, the next message writes the whole context again. A new session also writes its starting context, and it repeats some work. With less than about 100K tokens of growth, a new session can cost more than it saves.

This limit is an estimate from a small sample. The effect on subscription limits is unknown.

## Cost and data

The line makes no model calls.

The **Copy summary** button makes one call to Claude Haiku on your account. It sends up to about 100,000 characters of the session: messages, tool names, file paths and the start of commands. Claude Code masks the keys, tokens and passwords that it finds before the text goes out. This masking can miss some. The summary goes only to your clipboard.

The mod saves four numbers with the conversation: the cache expiry time, the cache lifetime, the context size and the start size.

## Install

In a terminal session of Claude Code:

```
/plugin install stay-or-go --marketplace ftpaul/stay-or-go
```

Answer `y` to add the marketplace, then choose a scope.

In the desktop app: click **+** next to the message box, then **Plugins**. Add the marketplace `ftpaul/stay-or-go`, then add the plugin.

## Change the limits

Edit these values at the top of `hooks/register.tsx`:

- `IDLE_MS`: idle time before the yellow line
- `GROWTH_TOKENS`: context growth before the yellow line

## Test

```
claude plugin test .
```
