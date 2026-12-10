/**
 * Chrome 插件后台和系统那组接口里不靠 Electron 的部分（main/web/ext-api/），以及插件面板那一行的判定（shared/extension-apis.ts）。
 * 真装插件、真走一遍的在 e2e/ext-system-apis.spec.ts。
 */
import { describe, expect, it } from 'vitest'
import { makeAlarm } from '../src/main/web/ext-api/alarms'
import { normalizeRules, urlMatches } from '../src/main/web/ext-api/declarative-content'
import { clampInterval, idleState } from '../src/main/web/ext-api/idle'
import { settingFor } from '../src/main/web/ext-api/privacy'
import { verdictOfRow } from '../src/shared/extension-apis'
import type { ExtensionInfo } from '../src/shared/web-api'

describe('chrome.alarms', () => {
  const now = 1_000_000
  it('两种写法、最短 30 秒、只给间隔时第一次也隔一个间隔', () => {
    expect(makeAlarm('a', { delayInMinutes: 1 }, now)).toEqual({ name: 'a', scheduledTime: now + 60_000 })
    expect(makeAlarm({ delayInMinutes: 0.1 }, undefined, now)).toEqual({ name: '', scheduledTime: now + 30_000 })
    expect(makeAlarm('p', { periodInMinutes: 2 }, now)).toEqual({ name: 'p', scheduledTime: now + 120_000, periodInMinutes: 2 })
    expect(makeAlarm('p', { periodInMinutes: 0.1 }, now)).toEqual({ name: 'p', scheduledTime: now + 30_000, periodInMinutes: 0.5 })
    expect(makeAlarm('w', { when: now + 5 }, now)).toEqual({ name: 'w', scheduledTime: now + 5 })
  })
  it('参数不对照 Chrome 报错', () => {
    expect(() => makeAlarm('x', { when: 1, delayInMinutes: 1 }, now)).toThrow('Cannot set both when and delayInMinutes.')
    expect(() => makeAlarm('x', { delayInMinutes: -1 }, now)).toThrow('Invalid value for delayInMinutes')
  })
})

describe('chrome.idle', () => {
  it('系统说不清当 active；间隔最少 15 秒，默认 60', () => {
    expect(idleState('locked')).toBe('locked')
    expect(idleState('unknown')).toBe('active')
    expect(clampInterval(5)).toBe(15)
    expect(clampInterval(90.7)).toBe(90)
    expect(clampInterval(undefined)).toBe(60)
  })
})

describe('chrome.privacy', () => {
  it('没人设过回 Chrome 的默认值；自己设的、别的插件设的 levelOfControl 不一样', () => {
    expect(settingFor({}, 'websites.referrersEnabled', 'a')).toEqual({ value: true, levelOfControl: 'controllable_by_this_extension' })
    const store = { 'websites.referrersEnabled': { by: 'a', value: false } }
    expect(settingFor(store, 'websites.referrersEnabled', 'a')).toEqual({ value: false, levelOfControl: 'controlled_by_this_extension' })
    expect(settingFor(store, 'websites.referrersEnabled', 'b')).toEqual({ value: false, levelOfControl: 'controlled_by_other_extensions' })
  })
})

describe('chrome.declarativeContent', () => {
  it('UrlFilter：主机名不分大小写、比网址不带 #、端口有默认值', () => {
    const u = 'https://Docs.Example.com/a/b.html?x=1#frag'
    expect(urlMatches(u, { hostSuffix: 'example.com', pathPrefix: '/a/' })).toBe(true)
    expect(urlMatches(u, { hostEquals: 'docs.example.com', schemes: ['https'], ports: [443] })).toBe(true)
    expect(urlMatches(u, { urlEquals: 'https://docs.example.com/a/b.html?x=1' })).toBe(true)
    expect(urlMatches(u, { queryEquals: 'x=1', urlMatches: '\\.html' })).toBe(true)
    expect(urlMatches(u, { ports: [[8000, 9000]] })).toBe(false)
    expect(urlMatches(u, { hostContains: 'other' })).toBe(false)
    expect(urlMatches('not a url', {})).toBe(false)
  })
  it('规则补 id 和 priority；重复 id、缺条件报错', () => {
    const r = normalizeRules([{ conditions: [], actions: [] }, { id: 'mine', priority: 5, conditions: [], actions: [] }], [])
    expect(r.map((x) => [x.id, x.priority])).toEqual([
      ['_1_', 100],
      ['mine', 5],
    ])
    expect(() => normalizeRules([{ id: 'mine', conditions: [], actions: [] }], r)).toThrow('Duplicate rule id: mine')
    expect(() => normalizeRules([{ actions: [] }], [])).toThrow('A rule needs conditions and actions')
  })
})

describe('插件面板那一行：能用 / 部分能用 / 不能用', () => {
  const row = (o: Partial<ExtensionInfo>): ExtensionInfo => ({ id: 'x', name: 'X', version: '1', enabled: true, missing: [], verdict: 'ok', hasAction: false, ...o })
  it('三档和写法', () => {
    expect(verdictOfRow(row({}))).toEqual({ text: '能用', tone: 'ok' })
    expect(verdictOfRow(row({ limited: ['identity'] }))).toEqual({ text: '部分能用：用 Chrome 登录的 Google 账户授权用不了', tone: 'partial' })
    expect(verdictOfRow(row({ missing: ['proxy'], verdict: 'partial' }))).toEqual({ text: '部分能用：缺代理', tone: 'partial' })
    // 只按 manifest 猜不准主要功能靠不靠它：不说「不能用」
    expect(verdictOfRow(row({ missing: ['tts', 'gcm'], verdict: 'unlikely' }))).toEqual({ text: '部分能用：缺朗读、推送', tone: 'partial' })
  })
})
