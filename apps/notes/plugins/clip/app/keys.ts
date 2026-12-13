/**
 * 剪藏插件自己接的快捷键（task-m73jf）：⌥⇧H 是网页里接的（page/ 那一半），表里列着、不能改。
 * 打开剪藏窗口、打开配对的笔记两条的默认键写在 manifest.json 的 contributes.commands 里（软件照清单进命令表，task-ubzwo）。
 * 界面上写键一律从命令表取（ctx.commands.useKey），不照这里抄。
 */
export const CLIP_KEYS = {
  popup: { id: 'clip-open-popup' },
  paired: { id: 'clip-open-paired' },
  highlight: { id: 'clip-highlight', keys: '⌥⇧H' },
} as const
