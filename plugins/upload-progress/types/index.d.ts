/** One upload, as the band shows it. */
export type Upload = {
  pid: number
  file: string
  repo: string
  /** Place among the files of the same version in the same folder, from 1. */
  index: number
  count: number
  sent: number
  size: number
  /** Bytes a second over the last few seconds; 0 while unknown. */
  speed: number
  phase: 'sending' | 'sent' | 'stopped'
}

declare module 'claude-code' {
  interface PluginState {
    'upload-progress': { uploads: Upload[] }
  }
}
