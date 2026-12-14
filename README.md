# cache-watch

A mod for Claude Code. It shows how long your prompt cache lasts and how large your context is. It never stops a message.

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
| The cache is warm | `Cache: 42 min left · Context: 130K` |
| The cache expired | `Cache expired 2 h ago · Context: 130K` |
| The cache expired, and the context is large | `Cache expired 2 h ago · Context: 215K, started at 101K. For a new task, a new session costs less.` |

The yellow line shows only when both are true:

- The session was idle for 60 minutes or more.
- The context is at least 100K tokens larger than at the first response of the session.

Press **Copy summary** to copy a summary of the session. Then start a new session and paste it.

Resumed sessions show the line too. A session from before version 0.2.0 does not show the yellow line, because its start size is unknown.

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
/plugin install cache-watch --marketplace ftpaul/cache-watch
```

Answer `y` to add the marketplace, then choose a scope.

In the desktop app: click **+** next to the message box, then **Plugins**. Add the marketplace `ftpaul/cache-watch`, then add the plugin.

## Change the limits

Edit these values at the top of `hooks/register.tsx`:

- `IDLE_MS`: idle time before the yellow line
- `GROWTH_TOKENS`: context growth before the yellow line

## Test

```
claude plugin test .
```
