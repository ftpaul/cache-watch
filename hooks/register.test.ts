import { expect, mock, test } from 'claude-code/testing'

const MIN = 60_000
const HOUR = 60 * MIN
const NOW = 1_800_000_000_000
const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const

type Setup = { id?: string; rows?: unknown[]; isAnswered?: boolean; isCopied?: boolean; during?: () => unknown; usage?: unknown }

// Hooks here stand for the engine beneath the plugin.
function engine(on: any, setup: Setup = {}) {
  const { isAnswered = true, isCopied = true } = setup
  const calls = { model: 0, copied: [] as any[], prompts: [] as string[] }
  const clock = mock.clock(on, { now: NOW })
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.measure', (_: any, e: any) => ({ changed: e.changed }))
  on('session.messages', () => ({ value: setup.rows ?? [] }))
  on('prompt.submit', (_: any, e: any) => ({ text: e.text }))
  on('model.complete', async (_: any, e: any) => {
    await setup.during?.()
    calls.model += 1
    calls.prompts.push(e.prompt)
    return { value: isAnswered ? { isAnswered, text: 'SUMMARY', usage: {} } : { isAnswered, reason: 'api-error' } }
  })
  on('session.id', () => ({ value: setup.id ?? 'one' }))
  on('session.usage', () => ({ value: setup.usage ?? { context: {} } }))
  // Like the real masking, this knows a whole key only, not a part of one.
  on('session.redact', (_: any, e: any) => ({ value: e.text.replace(/sk-ant-\w{6,}/g, '[REDACTED]') }))
  // The first response's size, split the way the API reports it.
  on('turn.step', async function* (_: any, e: any) {
    const usage = { input_tokens: 1000, cache_read_input_tokens: 0, cache_creation_input_tokens: e.messageCount - 1000 }
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage }
  })
  on('ui.copy', (_: any, e: any) => {
    calls.copied.push(e)
    return { value: isCopied ? { isCopied } : { isCopied, reason: 'no-clipboard' } }
  })
  return { calls, clock }
}

const begin = ($: any) => $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
const send = ($: any, text = 'hi') => $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })
const measure = ($: any, tokens: number | undefined, idleMs?: number, ttl: '5m' | '1h' = '1h') =>
  $.session.measure({
    context: { tokens, window: 1_000_000 },
    rateLimits: [],
    ...(idleMs === undefined
      ? {}
      : { promptCache: { isWarm: true, ttl, expiresAt: NOW - idleMs + (ttl === '1h' ? HOUR : 5 * MIN) } }),
    changed: ['context', 'promptCache'],
  })

// One model request. The mock reads the response's size from messageCount.
async function step($: any, tokens: number, agentId?: string) {
  const stream = $.turn.step({ turnId: 't', index: 0, model: 'opus', messageCount: tokens, agentId })
  for await (const _ of stream);
}

const mount = ($: any, surface = 'desktop', props = {}) =>
  $.ui.mount({
    plugin: 'stay-or-go',
    component: 'AbovePrompt',
    surface,
    props: {
      hasSurvey: false,
      isCollapsed: false,
      isWorking: false,
      maxRows: 10,
      bodyColumns: 100,
      scroll: { offset: 0, bodyRows: 10 },
      view: {},
      ...props,
    },
  })

async function row($: any, surface?: string, props?: object) {
  const ui = await mount($, surface, props)
  const text = await ui.find({ type: 'Text', text: /Cache|Context|Working/ })
  const button = await ui.find({ key: 'copy-summary' })
  await ui.unmount()
  return { text: text?.text, color: text?.props?.color, hasButton: button !== undefined }
}

// A new session: first response at `first` tokens, last one at `last`.
async function session($: any, first: number, last: number, idleMs: number, ttl?: '5m' | '1h') {
  await begin($)
  await send($)
  await step($, first)
  await measure($, last, idleMs, ttl)
}

const WARNING =
  'Cache expired 2 h ago · Context: 215K, started at 101K. For a new task, a new session costs less.'

test('no row before the first response', async ($: any, on: any) => {
  engine(on)
  await begin($)
  expect((await row($)).text).toBe(undefined)
})

test('warm: gray, no advice, at any size', async ($: any, on: any) => {
  engine(on)
  await session($, 101_000, 400_000, 18 * MIN)
  expect(await row($)).toEqual({ text: 'Cache: 42 min left · Context: 400K', color: undefined, hasButton: false })
})

test('the last minute', async ($: any, on: any) => {
  engine(on)
  await session($, 101_000, 130_000, HOUR - 30_000)
  expect((await row($)).text).toBe('Cache: less than 1 min left · Context: 130K')
})

test('expired below the limit: gray', async ($: any, on: any) => {
  engine(on)
  await session($, 101_000, 200_999, 3 * HOUR)
  expect(await row($)).toEqual({ text: 'Cache expired 2 h ago · Context: 201K', color: undefined, hasButton: false })
})

for (const surface of SURFACES)
  test(`expired at the limit: yellow with a button, on ${surface}`, async ($: any, on: any) => {
    engine(on)
    await session($, 101_000, 215_000, 3 * HOUR)
    expect(await row($, surface)).toEqual({ text: WARNING, color: 'yellow', hasButton: true })
  })

test('a 5-minute cache gives no advice before 60 idle minutes', async ($: any, on: any) => {
  const { clock } = engine(on)
  await session($, 101_000, 215_000, 30 * MIN, '5m')
  expect(await row($)).toEqual({ text: 'Cache expired 25 min ago · Context: 215K', color: undefined, hasButton: false })
  await clock.advance(31 * MIN)
  expect((await row($)).color).toBe('yellow')
})

test('days', async ($: any, on: any) => {
  engine(on)
  await session($, 101_000, 130_000, 73 * HOUR)
  expect((await row($)).text).toBe('Cache expired 3 days ago · Context: 130K')
})

test('a session from before this version never warns', async ($: any, on: any) => {
  engine(on, { rows: [{ role: 'assistant', text: 'old', toolUses: [] }] })
  await session($, 300_000, 400_000, 3 * HOUR)
  expect((await row($)).color).toBe(undefined)
})

test('an empty measurement keeps the saved size', async ($: any, on: any) => {
  engine(on)
  await session($, 101_000, 130_000, 3 * HOUR)
  await measure($, undefined)
  expect((await row($)).text).toBe('Cache expired 2 h ago · Context: 130K')
})

test('only the size is known', async ($: any, on: any) => {
  engine(on)
  await begin($)
  await measure($, 130_000)
  expect((await row($)).text).toBe('Context: 130K')
})

test('while Claude works: no countdown, no warning, no button', async ($: any, on: any) => {
  engine(on)
  await session($, 101_000, 215_000, 3 * HOUR)
  expect(await row($, 'desktop', { isWorking: true })).toEqual({
    text: 'Working… · Context: 215K',
    color: undefined,
    hasButton: false,
  })
  expect((await row($, 'desktop', { hasSurvey: true })).text).toBe(undefined)
  expect((await row($, 'desktop', { hasSurvey: true, isWorking: true })).text).toBe(undefined)
})

test('the first turn works before any number is known', async ($: any, on: any) => {
  engine(on)
  await begin($)
  expect((await row($, 'desktop', { isWorking: true })).text).toBe('Working…')
})

test('each request updates the numbers inside a turn', async ($: any, on: any) => {
  const setup: Setup = {}
  engine(on, setup)
  await begin($)
  await send($)
  setup.usage = { context: { tokens: 266_000 }, promptCache: { isWarm: true, ttl: '1h', expiresAt: NOW + HOUR } }
  await step($, 101_000)
  expect((await row($, 'desktop', { isWorking: true })).text).toBe('Working… · Cache: 1 h left · Context: 266K')
  setup.usage = { context: { tokens: 9_000 } }
  await step($, 101_000, 'subagent')
  expect((await row($, 'desktop', { isWorking: true })).text).toBe('Working… · Cache: 1 h left · Context: 266K')
})

test('a message is never stopped, and costs no model call', async ($: any, on: any) => {
  const { calls } = engine(on)
  await session($, 101_000, 215_000, 3 * HOUR)
  const sent = await send($, 'continue: go on')
  expect(sent.text).toBe('continue: go on')
  expect(sent.drop).toBe(undefined)
  expect(calls.model).toBe(0)
})

const ROWS = [
  { role: 'user', text: 'fix it', toolUses: [] },
  { role: 'assistant', text: '', toolUses: [{ tool_use_id: '1', tool: 'Edit', input: { file_path: 'src/a.ts' } }] },
]

test('the button copies a summary that names the files', async ($: any, on: any) => {
  const setup: Setup = {}
  const { calls } = engine(on, setup)
  await session($, 101_000, 215_000, 3 * HOUR)
  setup.rows = ROWS
  const ui = await mount($)
  await ui.press({ key: 'copy-summary' })
  expect((await ui.find({ type: 'Text', text: /Summary/ }))?.text).toBe('Summary copied. Paste it in a new session.')
  expect(await ui.find({ key: 'copy-summary' })).toBe(undefined)
  expect(calls.copied[0].text).toBe('SUMMARY')
  expect(calls.copied[0].surface).toBe('desktop')
  expect(calls.prompts[0]).toMatch(/Edit: src\/a\.ts/)
  await ui.unmount()
})

for (const [why, bad] of [
  ['the model fails', { isAnswered: false }],
  ['the clipboard fails', { isCopied: false }],
] as const)
  test(`when ${why}, the button comes back`, async ($: any, on: any) => {
    const setup: Setup = { ...bad }
    engine(on, setup)
    await session($, 101_000, 215_000, 3 * HOUR)
    setup.rows = ROWS
    const ui = await mount($)
    await ui.press({ key: 'copy-summary' })
    expect((await ui.find({ type: 'Text', text: /Summary/ }))?.text).toBe('Summary failed. Try again.')
    expect((await ui.find({ key: 'copy-summary' })) !== undefined).toBe(true)
    await ui.unmount()
  })

test('the start size is the first response, not the whole first turn', async ($: any, on: any) => {
  engine(on)
  await begin($)
  await send($)
  await step($, 50_000, 'subagent')
  await step($, 101_000)
  await step($, 150_000)
  await measure($, 215_000, 3 * HOUR)
  expect((await row($)).text).toBe(WARNING)
})

test('a second prompt before the first response keeps the start size', async ($: any, on: any) => {
  const setup: Setup = {}
  engine(on, setup)
  await begin($)
  await send($)
  setup.rows = [{ role: 'assistant', text: 'on it', toolUses: [] }]
  await send($, 'also this')
  await step($, 101_000)
  await measure($, 215_000, 3 * HOUR)
  expect((await row($)).text).toBe(WARNING)
})

for (const [kind, isCopied] of [
  ['task-notification', true],
  ['composer', false],
  ['bridge', false],
  ['sdk', false],
  ['slack-ping', false],
  ['auto-continuation', false],
] as const)
  test(`a ${kind} prompt during a summary ${isCopied ? 'keeps' : 'ends'} it`, async ($: any, on: any) => {
    const setup: Setup = {}
    const { calls } = engine(on, setup)
    await session($, 101_000, 215_000, 3 * HOUR)
    setup.rows = ROWS
    setup.during = () => $.prompt.submit({ text: 'x', wait: false, origin: { kind } })
    const ui = await mount($)
    await ui.press({ key: 'copy-summary' })
    expect(calls.copied.length).toBe(isCopied ? 1 : 0)
    await ui.unmount()
  })

test('credentials are masked before the summary call', async ($: any, on: any) => {
  const setup: Setup = {}
  const { calls } = engine(on, setup)
  await session($, 101_000, 215_000, 3 * HOUR)
  const command = 'x'.repeat(190) + ' sk-ant-secret123456'
  setup.rows = [
    { role: 'user', text: 'key is sk-ant-abcdef', toolUses: [] },
    { role: 'assistant', text: '', toolUses: [{ tool_use_id: '1', tool: 'Bash', input: { command } }] },
  ]
  const ui = await mount($)
  await ui.press({ key: 'copy-summary' })
  expect(calls.prompts[0]).toMatch(/REDACTED/)
  expect(calls.prompts[0].includes('sk-')).toBe(false)
  await ui.unmount()
})

test('an automatic prompt brings the button back after a copy', async ($: any, on: any) => {
  const setup: Setup = {}
  engine(on, setup)
  await session($, 101_000, 215_000, 3 * HOUR)
  setup.rows = ROWS
  const ui = await mount($)
  await ui.press({ key: 'copy-summary' })
  await $.prompt.submit({ text: 'x', wait: false, origin: { kind: 'task-notification' } })
  expect((await ui.find({ key: 'copy-summary' })) !== undefined).toBe(true)
  await ui.unmount()
})

test('a session resumed after an aborted first request records no start size', async ($: any, on: any) => {
  const setup: Setup = {}
  engine(on, setup)
  await begin($)
  await send($)
  setup.id = 'two'
  setup.rows = [{ role: 'assistant', text: 'old', toolUses: [] }]
  await step($, 300_000)
  await send($)
  await step($, 300_000)
  await measure($, 420_000, 3 * HOUR)
  expect((await row($)).color).toBe(undefined)
})

test('a long transcript stays within the masking limit', async ($: any, on: any) => {
  const setup: Setup = {}
  const { calls } = engine(on, setup)
  await session($, 101_000, 215_000, 3 * HOUR)
  setup.rows = Array.from({ length: 400 }, () => ({ role: 'user', text: 'y'.repeat(2000), toolUses: [] }))
  const ui = await mount($)
  await ui.press({ key: 'copy-summary' })
  const sent = calls.prompts[0]?.split('Under 300 words.\n\n')[1] ?? ''
  expect(sent.length > 90_000 && sent.length <= 100_000).toBe(true)
  await ui.unmount()
})
