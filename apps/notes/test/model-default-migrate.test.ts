// 没选模型用 Claude Code 自己的默认（task-yt3kj，用户定 A）：升级时把存着的「Opus 5.5 · High」改成「默认」，只做一次，能撤销
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { AgentStore } from '../src/main/agent/store'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})
/** 一个设置目录，settings.json 里存着 prefs（不给就是新装） */
function storeWith(prefs?: unknown) {
  const d = mkdtempSync(join(tmpdir(), 'cn-migrate-'))
  dirs.push(d)
  if (prefs !== undefined) {
    mkdirSync(d, { recursive: true })
    writeFileSync(join(d, 'settings.json'), JSON.stringify({ engine: 'claude', prefs }))
  }
  return { s: new AgentStore(d), file: () => JSON.parse(readFileSync(join(d, 'settings.json'), 'utf8')) as { prefs: { default: unknown; features: unknown }; modelDefault?: { notice?: boolean } } }
}
const OPUS = { engine: 'claude', model: 'claude-opus-5-5' }

describe('升级时 Opus 5.5 · High 改成「默认」', () => {
  it('存着 Opus 5.5（档没写，就是 High）：改成默认，出提示；各功能跟着默认的一起跟过去，自己选过的不动', () => {
    const { s, file } = storeWith({ default: OPUS, features: { quick: { engine: 'claude', model: 'haiku' } } })
    s.migrateModelDefault()
    expect(s.prefs().default).toEqual({ engine: 'claude' })
    expect(s.prefs().features.quick).toEqual({ engine: 'claude', model: 'haiku' })
    expect(s.modelNotice()).toBe(true)
    expect(file().modelDefault?.notice).toBe(true)
  })
  it('Opus 5.5 · High 明写着档的也算；撤销换回迁移前那一份，提示不再出；再迁移一次不动', () => {
    const before = { ...OPUS, effort: 'high' }
    const { s } = storeWith({ default: before, features: {} })
    s.migrateModelDefault()
    expect(s.prefs().default).toEqual({ engine: 'claude' })
    s.modelNoticeDone(true)
    expect(s.prefs().default).toEqual(before)
    // 档没写的那种撤销也写明 High（这一版起没写档是 Claude Code 自己的默认）
    const old = storeWith({ default: OPUS, features: {} }).s
    old.migrateModelDefault()
    old.modelNoticeDone(true)
    expect(old.prefs().default).toEqual({ ...OPUS, effort: 'high' })
    expect(s.modelNotice()).toBe(false)
    s.migrateModelDefault()
    expect(s.prefs().default).toEqual(before)
    expect(s.modelNotice()).toBe(false)
  })
  it('关了提示（或发出了第一问）：默认留着，提示不再出；以后用户自己再选什么都不动', () => {
    const { s } = storeWith({ default: OPUS, features: {} })
    s.migrateModelDefault()
    s.modelNoticeDone(false)
    expect(s.prefs().default).toEqual({ engine: 'claude' })
    expect(s.modelNotice()).toBe(false)
    s.setPrefs({ default: OPUS, features: {} })
    s.migrateModelDefault()
    expect(s.prefs().default).toEqual(OPUS)
  })
  it('存着别的不动、不提示：Sonnet、Opus 加别的档、别家', () => {
    for (const def of [{ engine: 'claude', model: 'sonnet' }, { ...OPUS, effort: 'max' }, { engine: 'claude', model: 'opus' }, { engine: 'codex' }]) {
      const { s } = storeWith({ default: def, features: {} })
      s.migrateModelDefault()
      expect(s.prefs().default).toEqual(def)
      expect(s.modelNotice()).toBe(false)
    }
  })
  it('新装（还没存过设置）：不迁移、不提示，记下做过了', () => {
    const { s, file } = storeWith()
    s.migrateModelDefault()
    expect(s.modelNotice()).toBe(false)
    expect(s.prefs().default).toEqual({ engine: 'claude' })
    expect(file().modelDefault).toBeTruthy()
  })
})
