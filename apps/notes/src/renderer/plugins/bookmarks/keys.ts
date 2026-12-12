/**
 * 书签管家自己的快捷键和默认键（task-0cdg7）：和命令表一样是键的定义本身（test/keys-literal.test.ts 不查这里），
 * 界面上写键一律从命令表取（keys.ts 的 useKey / keyFor），不照这里抄。
 * 「为此标签页添加书签」没有默认键：⌘D 是「复制这一块」、⌥⌘D 是系统的「隐藏程序坞」。
 */
export const BOOKMARK_KEYS = {
  popup: { id: 'bookmarks-open-popup', keys: '⌥⌘B' },
  add: { id: 'bookmarks-add' },
} as const
