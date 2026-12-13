/**
 * 中间开着的那块白板（task-5rk3i，AI 回答里的图「⋯ › 添加到白板」）：前面那块白板把自己登记在这里，图存好后放一张卡在看得到的地方。
 * 没开白板时是 null（菜单那一项灰着）
 */
export interface BoardPut {
  /** 白板那篇（库里的路径，嵌入的相对路径照它算） */
  path: string
  /** 放一张卡：md 是卡里的字（一行嵌入），name 是提示里的名字 */
  put(md: string, name: string): void
}

let cur: BoardPut | null = null
export const setBoardPut = (b: BoardPut | null) => (cur = b)
/** 拿掉登记（只拿自己那份：换到另一块白板时那块已经登记上了） */
export const clearBoardPut = (b: BoardPut) => {
  if (cur === b) cur = null
}
export const boardPut = () => cur
