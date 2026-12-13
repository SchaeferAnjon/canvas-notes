/**
 * 受信任插件的看门（main/plugins/spec/watchdog.ts，task-ubzwo）：插件的代码卡住主线程超过时限，另一个线程把它记进 hang.json；
 * 主线程缓过来就拿掉；不在插件代码里卡住的不记。下次打开取走记录（取完就没了）。
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Watchdog } from '../src/main/plugins/spec/watchdog'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'cn-watchdog-'))
  dirs.push(d)
  return join(d, 'hang.json')
}
const spin = (ms: number) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    // 卡住主线程
  }
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe('看门', () => {
  it('插件代码卡住主线程：记下是哪个插件；缓过来以后拿掉', async () => {
    const file = tmp()
    const w = new Watchdog(file, 800)
    w.start()
    await wait(600)
    w.run('vim-keys', () => spin(2500))
    // 主线程刚缓过来：记录还在（看门线程每 500 毫秒看一次心跳）
    expect(JSON.parse(readFileSync(file, 'utf8')).id).toBe('vim-keys')
    await wait(1200)
    expect(existsSync(file)).toBe(false)
    w.stop()
  })

  it('不在插件代码里卡住的不记；套着跑时出来换回外面那一个', async () => {
    const file = tmp()
    const w = new Watchdog(file, 800)
    w.start()
    await wait(600)
    spin(2000)
    expect(existsSync(file)).toBe(false)
    w.run('outer', () => w.run('inner', () => undefined))
    const wrapped = w.wrap('outer', () => spin(2000))
    wrapped()
    expect(JSON.parse(readFileSync(file, 'utf8')).id).toBe('outer')
    w.stop()
  })

  it('下次打开取走上次的记录，取完就没了', () => {
    const file = tmp()
    const w = new Watchdog(file)
    expect(w.takeLast()).toBeNull()
    writeFileSync(file, JSON.stringify({ id: 'vim-keys', at: 5 }))
    expect(w.takeLast()).toEqual({ id: 'vim-keys', at: 5 })
    expect(w.takeLast()).toBeNull()
  })
})
