import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { CacheInfo } from '../types'

// A session idle longer than this gets its next message stopped.
const STALE_MS = 60 * 60 * 1000
// Prefix that sends a message to a stale session anyway.
const OVERRIDE = 'continue:'
// Most transcript characters sent to the summary model (about 30K tokens).
const MAX_CHARS = 120_000
// From this context size, the band suggests a new session.
const LARGE_TOKENS = 150_000

const cache = atom({ plugin: 'cache-watch', key: 'cache' } as const, null)
const now = atom({ plugin: 'cache-watch', key: 'now' } as const, 0)
const tokens = atom({ plugin: 'cache-watch', key: 'tokens' } as const, 0)

const TTL_MS = { '5m': 5 * 60 * 1000, '1h': 60 * 60 * 1000 } as const

let tick: { cancel: () => void } | undefined

const minutes = (ms: number) => Math.max(0, Math.round(ms / 60_000))

// Redraw the band once a minute, so "expires in N min" stays true.
async function arm($: EngineInterface) {
  tick?.cancel()
  const t = await $.clock.now()
  await update($, now, () => t)
  tick = $.clock.after(60_000, () => {
    void arm($)
  })
}

export const register: Register = on => {

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    await arm($)
    return result
  })

  on('session.measure', { changed: 'promptCache' }, async ($, e, next) => {
    const pc = e.promptCache
    if (pc?.expiresAt !== undefined) {
      const info: CacheInfo = { expiresAt: pc.expiresAt, ttlMs: TTL_MS[pc.ttl] }
      await update($, cache, () => info)
      await arm($)
    }
    return next(e)
  })

  on('session.measure', { changed: 'context' }, async ($, e, next) => {
    await update($, tokens, () => e.context.tokens ?? 0)
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const info = await read($, cache)
    const t = await read($, now)
    if (e.props.hasSurvey || e.props.isWorking || info === null || t === 0) {
      return next(e)
    }

    const { Box, Text } = $.ui.resolve(e)
    const left = info.expiresAt - t
    const idle = t - (info.expiresAt - info.ttlMs)
    const used = await read($, tokens)
    const isLarge = used >= LARGE_TOKENS
    const size = used > 0 ? ` · context ${Math.round(used / 1000)}K` : ''

    if (left > 0) {
      return (
        <Box>
          <Text color={isLarge ? 'yellow' : undefined} dimColor={!isLarge}>
            Cache warm · expires in {minutes(left)} min{size}
            {isLarge ? ', consider a new session' : ''}
          </Text>
        </Box>
      )
    }

    return (
      <Box>
        <Text color="yellow">
          Cache expired {minutes(-left)} min ago{size}.
          {idle > STALE_MS
            ? ` Your next message gets a summary to start a new session (type "${OVERRIDE}" first to continue here).`
            : ' The next message re-sends the whole context.'}
        </Text>
      </Box>
    )
  })

  on('prompt.submit', async ($, e, next) => {
    // Check only messages a person sent (app, terminal, phone); skip automatic ones.
    const HUMAN = ['composer', 'bridge', 'sdk']
    if (e.command || (e.origin && !HUMAN.includes(e.origin.kind))) return next(e)

    const trimmed = e.text.trimStart()
    if (trimmed.toLowerCase().startsWith(OVERRIDE)) {
      return next({ ...e, text: trimmed.slice(OVERRIDE.length).trimStart() })
    }

    const info = await read($, cache)
    const t = await $.clock.now()
    if (info === null || t - (info.expiresAt - info.ttlMs) <= STALE_MS) {
      return next(e)
    }

    $.ui.toast('Session idle over 1 hour. Writing a summary with Haiku…')

    const rows = await $.session.messages({ last: 400 })
    if (!Array.isArray(rows)) return next(e)
    const lines: string[] = []
    let size = 0
    for (const r of [...rows].reverse()) {
      if (size >= MAX_CHARS) break
      const tools = r.toolUses.length ? ` [tools: ${r.toolUses.map(u => u.tool).join(', ')}]` : ''
      const text = r.text.slice(0, 2000)
      if (!text && !tools) continue
      const line = `${r.role.toUpperCase()}: ${text}${tools}`
      lines.unshift(line)
      size += line.length
    }

    const reply = await $.model.complete({
      model: 'haiku',
      maxTokens: 1500,
      system:
        'You write hand-off notes so a new coding session can continue work. ' +
        'Use short, plain sentences. Never invent facts that are not in the transcript.',
      prompt:
        'Summarize this Claude Code session so a fresh session can continue it. Sections: ' +
        'Goal; What was done (files, commits, PRs); Decisions the user made; Open work and next step; ' +
        'Key file paths. Under 300 words.\n\n' +
        lines.join('\n'),
    })

    if (!reply.isAnswered) {
      return {
        drop:
          `This session has been idle for over an hour, and the cache expired. ` +
          `The summary failed (${reply.reason}). Start a new session, or type "${OVERRIDE}" before your message to continue here.`,
      }
    }

    const id = await $.session.id()
    const home = await $.env.get('HOME')
    const path = `${home}/.claude/session-handoffs/${new Date(t).toISOString().slice(0, 10)}-${id.slice(0, 8)}.md`
    let isSaved = true
    try {
      await $.fs.write(path, `# Hand-off: session ${id}\n\n${reply.text}\n\nYour unsent message:\n\n${e.text}\n`)
    } catch {
      isSaved = false
    }

    // The blocked-message notice cannot carry long text, so the summary goes to
    // the Mac clipboard. Without a UTF-8 locale, pbcopy garbles non-ASCII text.
    let isCopied = false
    try {
      const copy = await $.process.run(['/usr/bin/pbcopy'], {
        stdin: `${reply.text}\n\nMy next message:\n\n${e.text}\n`,
        env: { LANG: 'en_US.UTF-8', LC_CTYPE: 'UTF-8' },
      })
      isCopied = copy.exitCode === 0
    } catch {
      isCopied = false
    }

    const where = isCopied
      ? 'Summary copied. Start a new session and paste it.'
      : isSaved
        ? 'Start a new session and give it the summary file.'
        : `The summary could not be copied or saved. ${reply.text}`

    return {
      drop:
        `Session idle over 1 hour. ${where} ` +
        `To stay here, type "${OVERRIDE}" before your message.` +
        (isSaved ? ` File: ${path}` : ''),
    }
  })
}
