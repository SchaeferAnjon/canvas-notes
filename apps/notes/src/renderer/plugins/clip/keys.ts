/**
 * 剪藏插件自己的快捷键和默认键（task-m73jf）：和命令表一样是键的定义本身（test/keys-literal.test.ts 不查这里），
 * 界面上写键一律从命令表取（keys.ts 的 useKey / keyFor），不照这里抄。
 * ⌥⇧H 是网页里接的（preload/plugins/clip.ts），表里列着、不能改。
 */
export const CLIP_KEYS = {
  popup: { id: 'clip-open-popup', keys: '⌥⌘S' },
  paired: { id: 'clip-open-paired', keys: '⌥⌘P' },
  highlight: { id: 'clip-highlight', keys: '⌥⇧H' },
} as const
