/** 置顶列表存在库里的 .canvas-notes/置顶.json（和首页设置同一个文件夹，跟着 Git 走） */
import { readFile } from 'node:fs/promises'
import { movePin, normalizePins, pinsJson, PINS_FILE, setPin } from '../shared/sidebar'
import type { Vault } from './vault'
import { writeQueued } from '@cn/atomic'

/** 盘上的内容 → 置顶列表：没有文件是还没置顶过；文件坏了（手改、合并冲突）当没置顶，不挡着左栏 */
function parsePins(text: string | null): string[] {
  if (text === null) return []
  try {
    return normalizePins(JSON.parse(text))
  } catch (e) {
    if (e instanceof SyntaxError) return []
    throw e
  }
}

export async function readPins(vault: Vault): Promise<string[]> {
  const text = await readFile(vault.abs(PINS_FILE), 'utf8').catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return null
    throw e
  })
  return parsePins(text)
}

/**
 * 照现在盘上的置顶改一份写回去，排在这个文件的写队里先读后写（同左栏的 changeLeft）：连着点几下、改名时跟着换路径，后一处读到的一定是前一处写完的。
 * fn 返回 null 是不用改；返回改完的列表和有没有写
 */
export async function changePins(vault: Vault, fn: (cur: string[]) => string[] | null): Promise<{ pins: string[]; wrote: boolean }> {
  let pins: string[] = []
  let wrote = false
  await writeQueued(
    vault.abs(PINS_FILE),
    (buf) => {
      const text = buf === null ? null : buf.toString('utf8')
      const cur = parsePins(text)
      const changed = fn(cur)
      pins = changed === null ? cur : normalizePins(changed)
      if (changed === null || changed.join('\n') === cur.join('\n')) return null
      const next = pinsJson(pins)
      // 一样就不写，免得 Git 里多出假改动；还没置顶过、也没要置顶的，不建文件
      if (next === text || (text === null && pins.length === 0)) return null
      wrote = true
      return next
    },
    { mkdir: true },
  )
  return { pins, wrote }
}

export async function pinNote(vault: Vault, path: string, on: boolean): Promise<string[]> {
  vault.abs(path)
  return (await changePins(vault, (cur) => setPin(cur, path, on))).pins
}

/** 文件夹改名、删掉之后：里面的置顶一起换路径（map 返回新路径）或拿掉（返回 null）；返回有没有写 */
export async function repinAll(vault: Vault, map: (p: string) => string | null | undefined): Promise<boolean> {
  return (
    await changePins(vault, (pins) =>
      pins.flatMap((p) => {
        const to = map(p)
        return to === undefined ? [p] : to === null ? [] : [to]
      }),
    )
  ).wrote
}

/** 改名、挪走、删掉之后：置顶跟着换路径或拿掉；没置顶这篇就什么都不写 */
export async function repin(vault: Vault, from: string, to: string | null): Promise<void> {
  await changePins(vault, (pins) => (pins.includes(from) ? movePin(pins, from, to) : null))
}
