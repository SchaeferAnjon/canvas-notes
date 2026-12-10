/**
 * 右键普通表格的一格（task-84e7a）：文档的右键菜单（ctx/editor-menu.ts）从这里要表格那几项。
 * 菜单项和把手菜单是同一份（table-edit.ts 的 menuItems），这里只是一个挂钩：table-edit.ts 挂上，editor-menu.ts 来取。
 * 单放一个文件：右键菜单的单元测试在 Node 里载 editor-menu.ts，不能连带载表格的界面代码
 */
import type { LinkHit } from './link-at'
import type { TableMenuItem } from './table-menu'

export interface TableCtx {
  /** 这一格的行、列两组（分隔线是 sep），和把手菜单同一份 */
  items: TableMenuItem[]
  pick(id: string): void
  /** 点着的这一格里的链接（格子是部件，正文按位置认不出来） */
  hit: LinkHit | null
}

let provider: ((e: MouseEvent) => TableCtx | null) | null = null

export function setTableCtx(f: (e: MouseEvent) => TableCtx | null) {
  provider = f
}

/** 右键点在一张能改的表格的格子里：表格那几项；不在格子里给 null */
export const tableCtxAt = (e: MouseEvent): TableCtx | null => provider?.(e) ?? null
