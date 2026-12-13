/**
 * 左栏摘了哪些文件夹、文件夹的图标和颜色：库里的 .canvas-notes/左栏.json（和置顶同一个文件夹，跟着 Git 走）。
 * 读只走 readLeft，改只走 changeLeft（界面交来的一个操作 doLeft、文件夹改名挪走删掉时跟着换、历史里放回时加回那一项），
 * 改在同一个文件的写队里先读后写：前一处写完下一处才读，不会一处读到旧的、写回去盖掉另一处刚写的。
 */
import { readFile } from 'node:fs/promises'
import { applyLeft, cleanLeft, type LeftConfig, leftJson, LEFT_FILE, normalizeLeft, parseLeftOp, remapLeft, sameAsDefault } from '../shared/left'
import type { Vault } from './vault'
import { writeQueued } from '@cn/atomic'

/** 盘上的内容 → 设置：没有文件是还没设过；文件坏了（手改、合并冲突）当没设过，不挡着左栏 */
function parseLeft(text: string | null): LeftConfig {
  if (text === null) return normalizeLeft(null)
  try {
    return normalizeLeft(JSON.parse(text))
  } catch (e) {
    if (e instanceof SyntaxError) return normalizeLeft(null)
    throw e
  }
}

export async function readLeft(vault: Vault): Promise<LeftConfig> {
  const text = await readFile(vault.abs(LEFT_FILE), 'utf8').catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return null
    throw e
  })
  return parseLeft(text)
}

/** 照现在盘上的设置改一份写回去（排在这个文件的写队里）；fn 返回 null 是不用改；返回改完的设置和有没有写 */
export async function changeLeft(vault: Vault, fn: (cur: LeftConfig) => LeftConfig | null): Promise<{ left: LeftConfig; wrote: boolean }> {
  let left = normalizeLeft(null)
  let wrote = false
  await writeQueued(
    vault.abs(LEFT_FILE),
    (buf) => {
      const text = buf === null ? null : buf.toString('utf8')
      const cur = parseLeft(text)
      const changed = fn(cur)
      left = changed === null ? cur : cleanLeft(changed)
      if (changed === null) return null
      const next = leftJson(left)
      // 一样就不写，免得 Git 里多出假改动；还是默认的样子、也没有文件，不建文件
      if (next === text || (text === null && sameAsDefault(left))) return null
      wrote = true
      return next
    },
    { mkdir: true },
  )
  return { left, wrote }
}

/** 界面交来的一个操作（添加到图标栏、移除、上移下移、拖着排、换图标颜色、预设开关、它们的撤销）：在盘上现在的设置上照做 */
export async function doLeft(vault: Vault, raw: unknown): Promise<LeftConfig> {
  const op = parseLeftOp(raw)
  if (!op) throw new Error(`左栏操作不对：${JSON.stringify(raw)}`)
  return (
    await changeLeft(vault, (cur) => {
      const next = applyLeft(cur, op)
      return leftJson(next) === leftJson(cur) ? null : next
    })
  ).left
}

/** 文件夹改名、挪走、删掉之后：左边和图标跟着换路径或拿掉；返回有没有写 */
export async function relookAll(vault: Vault, map: (p: string) => string | null | undefined): Promise<boolean> {
  return (
    await changeLeft(vault, (cur) => {
      const next = remapLeft(cur, map)
      return leftJson(next) === leftJson(cur) ? null : next
    })
  ).wrote
}
