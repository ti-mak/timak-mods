/** One upload or download, as the band shows it. */
export type Transfer = {
  pid: number
  direction: 'up' | 'down'
  /** The file, or the command when it moves many ("npm install"). */
  name: string
  /** Where it goes to or comes from; may be empty. */
  place: string
  /** Place among the files of the same version in the same folder, from 1 (GitHub release uploads only). */
  index: number
  count: number
  /** Bytes of the file moved so far. */
  done: number
  /** 0 when nobody can say. */
  size: number
  /** Bytes a second over the last few seconds; 0 while unknown. */
  speed: number
  phase: 'moving' | 'finished' | 'stopped'
}

declare module 'claude-code' {
  interface PluginState {
    'upload-progress': { transfers: Transfer[] }
  }
}
