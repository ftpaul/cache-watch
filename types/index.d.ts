export type CacheInfo = {
  /** When the cache expires, in $.clock.now() milliseconds. */
  expiresAt: number
  /** Cache lifetime after a request, in milliseconds. */
  ttlMs: number
}

declare module 'claude-code' {
  interface PluginState {
    'cache-watch': {
      cache: CacheInfo | null
      now: number
      /** Context size at the last response, 0 when unknown. */
      tokens: number
    }
  }
}
