export type Pending = { at: number; tries: number }

declare module 'claude-code' {
  interface PluginState {
    'auto-resume': { pending: Pending | null }
  }
}
