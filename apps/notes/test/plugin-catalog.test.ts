// 插件目录（插件页「发现」的货架，task-s90cv）：自带的七个都在、清单读得过，分类、截图文件、出现在哪的图标、推荐的 Chrome 扩展程序都对得上
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CATALOG, CATEGORIES, CHROME_PICKS, catalogItem, chromeStoreUrl } from '../src/shared/plugin-catalog'

const SHOTS = join(__dirname, '../src/renderer/plugins/store/shots')
const ICONS = readFileSync(join(__dirname, '../../../packages/design/src/codicons.gen.ts'), 'utf8')

describe('插件目录', () => {
  it('自带的七个都在、照插件表的先后；回想是即将推出', () => {
    expect(CATALOG.filter((x) => x.kind === 'builtin').map((x) => x.id)).toEqual(['clip', 'video', 'translate', 'adblock', 'weread', 'bookmarks', 'course-notes'])
    expect(catalogItem('recall')).toMatchObject({ kind: 'soon', updated: null })
    expect(catalogItem('recall')!.icon).toMatch(/^data:image\/svg\+xml,/)
  })

  it('自带的名字、版本读它自己的清单', () => {
    expect(catalogItem('weread')!.spec).toMatchObject({ name: '微信读书', version: '1.0.0' })
    expect(catalogItem('adblock')!.spec.version).toBe('1.2.0')
  })

  it('分类、日期、截图、图标都对得上', () => {
    for (const x of CATALOG) {
      expect(CATEGORIES, x.id).toContain(x.category)
      if (x.updated) expect(x.updated, x.id).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      for (const l of x.changelog) expect(l.date, x.id).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      for (const s of x.shots) expect(existsSync(join(SHOTS, s.file)), `${x.id} 的截图 ${s.file}`).toBe(true)
      for (const w of x.where) expect(ICONS.includes(`'${w.icon}'`), `${x.id} 出现在哪的图标 ${w.icon}`).toBe(true)
      expect(x.summary.length, x.id).toBeGreaterThan(5)
    }
  })

  it('推荐的 Chrome 扩展程序：商店编号是 32 个 a-p，网址是商店的详情页', () => {
    expect(CHROME_PICKS.map((p) => p.name)).toEqual(['沉浸式翻译', 'Global Speed'])
    for (const p of CHROME_PICKS) expect(p.id).toMatch(/^[a-p]{32}$/)
    expect(chromeStoreUrl('bpoadfkcbjbfhfodiogcnhhhpibjhbnh')).toBe('https://chromewebstore.google.com/detail/bpoadfkcbjbfhfodiogcnhhhpibjhbnh')
  })
})
