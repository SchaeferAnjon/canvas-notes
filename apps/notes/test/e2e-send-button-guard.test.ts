import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * e2e 找 AI 问框发送键的守门（task-7nt4e）：一律用 e2e/app.ts 的 sendButton（精确名字「发送」）。
 * 按包含找（getByRole('button', { name: '发送' })）在 AI 在答、框里有字时会同时找到「立即发送」「更多发送选项」，当场报重名；
 * 12-13 的全套里 r2/r3/step25-read-ai 就是这么挂的
 */
const DIRS = [join(__dirname, '../e2e'), join(__dirname, '../flicker-probe')]
const LOOSE = /getByRole\(\s*'button',\s*\{\s*name:\s*'发送'\s*\}\s*\)/

describe('e2e 找发送键', () => {
  it('不按包含「发送」找按钮，用 sendButton', () => {
    const bad = DIRS.flatMap((d) =>
      readdirSync(d)
        .filter((f) => f.endsWith('.ts'))
        .filter((f) => LOOSE.test(readFileSync(join(d, f), 'utf8')))
    )
    expect(bad).toEqual([])
  })
})
