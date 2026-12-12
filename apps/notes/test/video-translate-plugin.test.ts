// 「视频」「翻译」两颗插件（task-m73jf 合成过，task-0cdg7 拆开）存的几样：视频条开没开按网站记（toolSites）、工具收着时按 ⌥S ⌥D 怎么办、时刻怎么画怎么排、
// 字幕原文语言；翻译总是翻译的网站、翻译出现在哪（范围）；⌥V 是视频页上固定的键。
import { describe, expect, it } from 'vitest'
import { pickTrack, ytTracks } from '../src/shared/video'
import { DEFAULT_VIDEO_SETTINGS, FIXED_KEYS, normalizeVideoSettings, toolSite } from '../src/shared/video-api'
import { DEFAULT_SCOPE, normalizeTranslate } from '../src/shared/plugins/translate'
import { keyDef } from '../src/shared/cmd-table'

describe('视频条的设置', () => {
  it('没存过：和上次一样、没有记着的网站、收着时按键记下并显示、刻度和问过的、按时间、原文自动识别', () => {
    expect(normalizeVideoSettings(undefined)).toMatchObject({ tools: 'last', toolSites: [], hiddenKeys: 'show', marks: 'all', order: 'time', srcLang: 'auto' })
    expect(normalizeVideoSettings(undefined)).toEqual(DEFAULT_VIDEO_SETTINGS)
  })
  it('存的值照收；认不得的回默认；网站名单去重、小写、去掉不像网站的', () => {
    const s = normalizeVideoSettings({ tools: 'hide', hiddenKeys: 'only', marks: 'ticks', order: 'latest', srcLang: 'ja', toolSites: ['Tube.Example', 'tube.example', 'bad site', 3, '127.0.0.1'] })
    expect(s).toMatchObject({ tools: 'hide', hiddenKeys: 'only', marks: 'ticks', order: 'latest', srcLang: 'ja', toolSites: ['tube.example', '127.0.0.1'] })
    expect(normalizeVideoSettings({ tools: 'x', hiddenKeys: 1, marks: null, order: 'y', srcLang: 'not a lang' })).toMatchObject({ tools: 'last', hiddenKeys: 'show', marks: 'all', order: 'time', srcLang: 'auto' })
  })
  it('网址的网站：主机名去掉 www.，不带端口；不是网页给 null', () => {
    expect(toolSite('https://www.youtube.com/watch?v=1')).toBe('youtube.com')
    expect(toolSite('http://127.0.0.1:5173/watch?v=1')).toBe('127.0.0.1')
    expect(toolSite('file:///a.mp4')).toBeNull()
    expect(toolSite('not a url')).toBeNull()
    expect(toolSite(null)).toBeNull()
  })
  it('⌥V 显示 / 隐藏视频条：固定的键，记下这一刻、框一块问不能占它', () => {
    expect(FIXED_KEYS.KeyV).toBe('tools')
    expect(keyDef('video-tools')).toMatchObject({ keys: ['⌥V'], fixed: true, area: 'video' })
    expect(normalizeVideoSettings({ keys: { moment: 'Alt+KeyV', ask: 'Alt+KeyD' } }).keys.moment).toBe('Alt+KeyS')
  })
  it('字幕原文语言：上次这个视频选的在先，再是设置里的语言（人工的在前），自动识别时照旧', () => {
    const t = ytTracks([{ languageCode: 'en', kind: 'asr', name: { simpleText: 'English (auto-generated)' } }, { languageCode: 'en', name: { simpleText: 'English' } }, { languageCode: 'ja', kind: 'asr', name: { simpleText: '日本語' } }, { languageCode: 'de', name: { simpleText: 'Deutsch' } }])
    expect(pickTrack(t, null, 'de')?.lang).toBe('de')
    expect(pickTrack(t, null, 'ja')).toMatchObject({ lang: 'ja', auto: true })
    expect(pickTrack(t, 'de', 'ja')?.lang).toBe('de')
    expect(pickTrack(t, null, 'auto')).toEqual(pickTrack(t, null))
    expect(pickTrack(t, null, 'fr')).toEqual(pickTrack(t, null))
  })
})

describe('翻译的设置：总是翻译的网站、范围', () => {
  it('没存过：没有网站，五处都开', () => {
    expect(normalizeTranslate(undefined)).toMatchObject({ sites: [], scope: DEFAULT_SCOPE })
    expect(DEFAULT_SCOPE).toEqual({ web: true, note: true, pdf: true, ai: true, sel: true })
  })
  it('只认 false 是关；网站名单去重小写', () => {
    const s = normalizeTranslate({ sites: ['Docs.Example', 'docs.example', 'x y'], scope: { note: false, pdf: 0, web: undefined } })
    expect(s.sites).toEqual(['docs.example'])
    expect(s.scope).toEqual({ web: true, note: false, pdf: true, ai: true, sel: true })
  })
})
