import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderSurface, SessionPromptCache } from 'claude-code'

import type { CacheInfo, SummaryStep } from '../types'

// The row gives advice only after this idle time...
const IDLE_MS = 60 * 60 * 1000
// ...and only when the context grew this much since the session's first response.
// Below it, a new session can cost more than it saves (it repeats some work).
const GROWTH_TOKENS = 100_000
// Most transcript characters sent to the summary model (about 25K tokens).
// `session.redact` refuses a text longer than this.
const MAX_CHARS = 100_000

const cache = atom({ plugin: 'stay-or-go', key: 'cache' } as const, null)
const tokens = atom({ plugin: 'stay-or-go', key: 'tokens' } as const, 0)
const start = atom({ plugin: 'stay-or-go', key: 'start' } as const, 0)
const newSession = atom({ plugin: 'stay-or-go', key: 'newSession' } as const, '')
const now = atom({ plugin: 'stay-or-go', key: 'now' } as const, 0)
const summary = atom({ plugin: 'stay-or-go', key: 'summary' } as const, 'idle')

const TTL_MS = { '5m': 5 * 60 * 1000, '1h': 60 * 60 * 1000 } as const

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

function duration(ms: number) {
  if (ms < MINUTE) return 'less than 1 min'
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)} min`
  if (ms < DAY) return `${Math.floor(ms / HOUR)} h`
  const days = Math.floor(ms / DAY)
  return days === 1 ? '1 day' : `${days} days`
}

const thousands = (n: number) => `${Math.round(n / 1000)}K`

// Prompts a person sends. Task notifications and other automatic ones are not here.
const FROM_PERSON: readonly string[] = ['composer', 'bridge', 'sdk', 'slack-ping', 'auto-continuation']

// A cut can leave part of a credential that the masking no longer knows. So a text
// that is too long is masked before the cut. The rest is masked in one call later.
const cut = async ($: EngineInterface, text: string, max: number) =>
  text.length <= max ? text : (await $.session.redact(text.slice(0, 10_000))).slice(0, max)

// Kept values come back from the transcript file, which anyone can edit.
const isSize = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0
const isCache = (c: CacheInfo | null): c is CacheInfo => c !== null && isSize(c.expiresAt) && isSize(c.ttlMs)

async function keep($: EngineInterface, used: number | undefined, pc: SessionPromptCache | undefined) {
  // A resumed session has no figure before its first response: keep the saved one.
  if (isSize(used)) await update($, tokens, () => used, { lasts: 'transcript' })
  if (pc?.expiresAt !== undefined) {
    const info: CacheInfo = { expiresAt: pc.expiresAt, ttlMs: TTL_MS[pc.ttl] }
    await update($, cache, () => info, { lasts: 'transcript' })
    await refresh($)
  }
}

let tick: { cancel: () => void } | undefined

async function refresh($: EngineInterface) {
  const t = await $.clock.now()
  await update($, now, () => t)
}

async function writeSummary($: EngineInterface): Promise<string | null> {
  const rows = await $.session.messages({ last: 400 })
  if (!Array.isArray(rows)) return null

  const lines: string[] = []
  let size = 0
  for (const r of [...rows].reverse()) {
    const tools: string[] = []
    for (const u of r.toolUses) {
      const detail = u.input.file_path ?? u.input.command
      tools.push(typeof detail === 'string' ? `${u.tool}: ${await cut($, detail, 200)}` : u.tool)
    }
    const text = await cut($, r.text, 2000)
    if (!text && tools.length === 0) continue
    const line = `${r.role.toUpperCase()}: ${text}${tools.length ? ` [tools: ${tools.join('; ')}]` : ''}`
    if (size + line.length + 1 > MAX_CHARS) break
    lines.unshift(line)
    size += line.length + 1
  }
  if (lines.length === 0) return null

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
      (await $.session.redact(lines.join('\n'))),
  })
  return reply.isAnswered && reply.text.trim() ? reply.text : null
}

async function copySummary($: EngineInterface, surface: RenderSurface) {
  if ((await read($, summary)) === 'writing') return
  await update($, summary, () => 'writing')

  let step: SummaryStep = 'failed'
  try {
    const text = await writeSummary($)
    // A prompt sent meanwhile ends the offer: leave the clipboard alone.
    if ((await read($, summary)) !== 'writing') return
    if (text !== null && (await $.ui.copy({ text, surface })).isCopied) step = 'copied'
  } catch {
    step = 'failed'
  }
  await update($, summary, was => (was === 'writing' ? step : was))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    // Redraw once a minute, so the times stay true.
    tick?.cancel()
    tick = $.clock.every(MINUTE, () => {
      void refresh($)
    })
    await refresh($)
    return result
  })

  on('prompt.submit', async ($, e, next) => {
    // A person's prompt ends the offer. An automatic one makes a finished summary
    // old, but leaves one that is being written.
    const isPerson = FROM_PERSON.includes(e.origin.kind)
    await update($, summary, was => (was === 'writing' && !isPerson ? was : 'idle'))
    // Only a session with no reply yet can tell its own start size. The mark holds
    // the session's id, so it cannot pass to a conversation resumed later.
    if ((await read($, start)) === 0) {
      const id = await $.session.id()
      if ((await read($, newSession)) !== id) {
        const rows = await $.session.messages({ last: 50 })
        const isEmpty = Array.isArray(rows) && !rows.some(r => r.role === 'assistant')
        await update($, newSession, () => (isEmpty ? id : ''))
      }
    }
    return next(e)
  })

  // The start size is what the first response was answered over. `session.measure`
  // comes only after the whole turn, which can be much larger.
  on('turn.step', async function* ($, e, next) {
    const result = yield* next(e)
    const u = result.usage
    if (e.agentId === undefined && u && (await read($, newSession)) === (await $.session.id())) {
      const first = u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0)
      if (isSize(first)) {
        await update($, start, () => first, { lasts: 'transcript' })
        await update($, newSession, () => '')
      }
    }
    if (e.agentId === undefined) {
      const { context, promptCache } = await $.session.usage()
      await keep($, context.tokens, promptCache)
    }
    return result
  })

  // A turn can end without a response, and the figures still move.
  on('session.measure', async ($, e, next) => {
    await keep($, e.context.tokens, e.promptCache)
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const info = await read($, cache)
    const t = await read($, now)
    const used = await read($, tokens)
    const first = await read($, start)
    const step = await read($, summary)

    const hasCache = isCache(info) && t > 0
    const size = isSize(used) ? `Context: ${thousands(used)}` : ''
    if (e.props.hasSurvey || (!e.props.isWorking && !hasCache && !size)) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    const join = (...parts: string[]) => parts.filter(Boolean).join(' · ')

    if (e.props.isWorking) {
      // Until the first response, a long-idle session still holds the old, expired time.
      const warm = hasCache && info.expiresAt > t ? `Cache: ${duration(info.expiresAt - t)} left` : ''
      return <Text dimColor>{join('Working…', warm, size)}</Text>
    }

    if (!hasCache) return <Text dimColor>{size}</Text>

    const left = info.expiresAt - t
    if (left > 0) return <Text dimColor>{join(`Cache: ${duration(left)} left`, size)}</Text>

    const expired = join(`Cache expired ${duration(-left)} ago`, size)
    const idle = t - (info.expiresAt - info.ttlMs)
    const isLarge = isSize(first) && used - first >= GROWTH_TOKENS
    if (idle < IDLE_MS || !isLarge) return <Text dimColor>{expired}</Text>

    return (
      <Box flexDirection="column">
        <Text color="yellow">
          {`${expired}, started at ${thousands(first)}. For a new task, a new session costs less.`}
        </Text>
        {step === 'writing' ? <Text dimColor>Writing summary…</Text> : null}
        {step === 'copied' ? <Text dimColor>Summary copied. Paste it in a new session.</Text> : null}
        {step === 'failed' ? <Text color="yellow">Summary failed. Try again.</Text> : null}
        {step === 'idle' || step === 'failed' ? (
          <Button key="copy-summary" label="Copy summary" onPress={press => copySummary($, press.surface)} />
        ) : null}
      </Box>
    )
  })
}
