export type CacheInfo = {
  /** When the cache expires, in $.clock.now() milliseconds. */
  expiresAt: number
  /** Cache lifetime after a request, in milliseconds. */
  ttlMs: number
}

/** Where the "Copy summary" button stands. */
export type SummaryStep = 'idle' | 'writing' | 'copied' | 'failed'

declare module 'claude-code' {
  interface PluginState {
    'cache-watch': {
      /** Kept with the conversation, so a resumed session shows the row. */
      cache: CacheInfo | null
      /** Context size at the last response, 0 when unknown. Kept. */
      tokens: number
      /** Context size at this session's first response, 0 when unknown. Kept. */
      start: number
      /** True from the first prompt of an empty session until its first response ends. */
      isNew: boolean
      /** The time the row is drawn for. */
      now: number
      summary: SummaryStep
    }
  }
}
