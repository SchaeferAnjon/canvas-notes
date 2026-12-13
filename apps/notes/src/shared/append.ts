/** 往一篇末尾接一段：中间空一行，最后留一个换行（剪藏接进配对的那篇、插件 notes.append 同一种接法） */
export const appendBlock = (text: string, md: string) => (text.trim() ? text.replace(/\s*$/, '') + '\n\n' : text) + md.trimEnd() + '\n'
