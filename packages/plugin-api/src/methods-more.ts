/**
 * A 线加的几个接口要哪项能力（task-ubzwo），并进 methods.ts 的接口表：取字幕、截画面、配上、拆开、列模型、菜单被点了。
 */
import type { MethodRule } from './methods'

export const METHODS_A: Record<string, MethodRule> = {
  'video.cues': { web: 'url' },
  'video.frame': { web: 'url' },
  'pairing.pair': { need: ['notes.write'] },
  'pairing.unpair': { need: ['notes.write'] },
  'ai.models': {},
}
