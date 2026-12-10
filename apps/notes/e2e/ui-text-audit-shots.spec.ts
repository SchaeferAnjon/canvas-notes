// 界面文字对照表（设计页 211）的截图：测试模式无头起软件、样本库，按界面一张一张截「修前」，
// 每张同时记下画面上露着的中文和位置（<名字>.json），给对照表找框用；CN_UTA_MAP 给了映射表时再截「修后」（把字换掉再截）。
//   CN_SHOTS=<文件夹> [CN_UTA_MAP=<map.json>] npx playwright test e2e/ui-text-audit-shots.spec.ts
// AI 回答、AI 动手的画面：施工后的「修后」用真 AI（CN_UTA_REAL=1：本机登录的 Claude Code，只问两句）；施工前那次用的是假 AI。
// CN_UTA_SKIN=<主题>：换主题截（默认 sky 浅色，pine 深色）。
// CN_UTA_ONLY=<正则>：只截名字对得上的几张（比如只截「对外接口」那页没装命令行的样子）。
// 施工后按钮、栏的名字换了，CN_UTA_AFTER=1 时按新名字点。
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { acts, launch, leftView, openAi, tabOn, type Running } from './app'

const DIR = process.env.CN_SHOTS ?? ''
test.skip(!DIR, '只在 CN_SHOTS 给了时截图')

const MEET = '# 组会准备\n\n## 上周做了什么\n\n读完了残差网络那篇。\n\n## 要问导师的\n\n数据集要不要换。\n'
const LIB: Record<string, string> = {
  '收件箱/给房东打电话.md': '# 给房东打电话\n\n周五前问暖气的事。\n',
  '收件箱/播客点子.md': '# 播客点子\n\n每集十分钟，讲别人怎么记笔记。\n',
  '收件箱/待办.md': '# 待办\n\n- [ ] 订冰洞团 📅 2026-11-30\n- [ ] 给房东打电话\n- [x] 交房租\n',
  '课程/机器学习/第5讲 注意力.md': '# 第5讲 注意力\n\n一个词怎么「看」句子里的其他词。\n',
  '课程/机器学习/第4讲 反向传播.md': '# 第4讲 反向传播\n\n链式法则，一层一层往回算。\n',
  '课程/线性代数/第3周 线性映射.md': '# 第3周 线性映射\n\n核与像。\n',
  '阅读/思考，快与慢.md': '# 思考，快与慢\n\n系统 1 快而自动，系统 2 慢而费力。\n',
  '剪藏/Transformer 是怎么工作的.md': '# Transformer 是怎么工作的\n\n> 注意力让每个词都能看到其他所有词。\n',
  '周记/2026-W48.md': '# 2026-W48\n\n周一：开始写第 5 讲的作业。\n',
  '写作/慢读.md': '# 慢读\n\n一个月只读一本书。\n',
  '写作/组会准备.md': MEET,
  '项目/冰岛旅行/行程.md': '# 行程\n\n第一天雷克雅未克，第二天南岸。\n',
  '生活/跑步记录.md': '# 跑步记录\n\n5 公里，31 分钟。\n',
}

/** 换字的表：键是原句（带 {x} 占位），值是新句；占位按正则对上，值里同名占位照填 */
type Swap = { id: string; old: string; new: string; screen?: string | null; no?: number | null }
const MAP: Swap[] = process.env.CN_UTA_MAP ? JSON.parse(readFileSync(process.env.CN_UTA_MAP, 'utf8')) : []
/** 候选叫法：每个候选位置一份换字表，只截有候选的那几条 */
const VARIANTS: { suffix: string; ids: string[]; map: Swap[] }[] = process.env.CN_UTA_VARIANTS ? JSON.parse(readFileSync(process.env.CN_UTA_VARIANTS, 'utf8')) : []

async function shot(run: Running, name: string) {
  const { page } = run
  await page.waitForTimeout(500)
  await page.screenshot({ path: join(DIR, `${name}.png`) })
  const m = await page.evaluate(measure)
  writeFileSync(join(DIR, `${name}.json`), JSON.stringify(m, null, 1))
  if (!MAP.length) return
  const mine = MAP.filter((x) => x.screen === name || name === `${x.screen}-下`)
  const ids = new Set(mine.map((x) => x.id))
  const W = await page.evaluate(() => [innerWidth, innerHeight])
  const clip = (b: number[]) => {
    const x = Math.max(0, b[0]! - 70), y = Math.max(0, b[1]! - 18)
    return { x, y, width: Math.min(W[0]! - x, b[2]! + 140), height: Math.min(W[1]! - y, b[3]! + 36) }
  }
  // 修前：画面上找到这一屏要改的几条，各截一小块，再框上编号截整张
  const before = (await page.evaluate(swapText, { map: mine, dry: true })).hits.filter((h, i, a) => a.findIndex((x) => x.id === h.id) === i)
  for (const h of before) await page.screenshot({ path: join(DIR, `${name}--${h.id}--before.png`), clip: clip(h.box) })
  await page.evaluate(overlay, { hits: before, tag: '修前', map: mine })
  await page.screenshot({ path: join(DIR, `${name}--before.jpg`), type: 'jpeg', quality: 78 })
  await page.evaluate(() => document.getElementById('uta-ov')?.remove())
  // 修后：整屏按推荐叫法换字（别的界面挑出来的、中文表里的也一起换），这一屏的几条再截小块、框上编号
  // 同一句在几个界面都挑了：这一屏的排在前面，框才算这一屏的号
  const first = (m: Swap[]) => [...m.filter((x) => ids.has(x.id)), ...m.filter((x) => !ids.has(x.id))]
  const after = (await page.evaluate(swapText, { map: first(MAP), dry: false })).hits.filter((h) => ids.has(h.id))
  await page.waitForTimeout(120)
  // 同一句在画面上出现几次时，挑离修前那一处最近的一处（截小图、框号都用它）
  const near = (hits: { id: string; box: number[] }[]) => {
    const out: { id: string; box: number[] }[] = []
    for (const id of new Set(hits.map((x) => x.id))) {
      const ref = before.find((b) => b.id === id)?.box
      const all = hits.filter((x) => x.id === id)
      const d = (b: number[]) => (ref ? Math.abs(b[0]! - ref[0]!) + Math.abs(b[1]! - ref[1]!) : 0)
      out.push(all.sort((a, b) => d(a.box) - d(b.box))[0]!)
    }
    return out
  }
  for (const h of near(after)) {
    await page.screenshot({ path: join(DIR, `${name}--${h.id}--after.png`), clip: clip(h.box[2] ? h.box : before.find((b) => b.id === h.id)?.box ?? h.box) })
  }
  await page.evaluate(overlay, { hits: near(after), tag: '修后', map: mine })
  await page.screenshot({ path: join(DIR, `${name}--after.jpg`), type: 'jpeg', quality: 78 })
  await page.evaluate(() => document.getElementById('uta-ov')?.remove())
  await page.evaluate(() => (window as unknown as { __utaUndo: () => void }).__utaUndo())
  // 候选叫法：有候选的那几条，每个候选换上去各截一小块（同一屏、同一位置）
  const vhits: Record<string, string[]> = {}
  for (const v of VARIANTS) {
    const want = v.ids.filter((id) => ids.has(id))
    if (!want.length) continue
    const hits = (await page.evaluate(swapText, { map: first(v.map), dry: false })).hits.filter((h) => want.includes(h.id))
    await page.waitForTimeout(100)
    for (const h of near(hits)) {
      if ((vhits[h.id] ??= []).includes(v.suffix)) continue
      vhits[h.id]!.push(v.suffix)
      await page.screenshot({ path: join(DIR, `${name}--${h.id}--${v.suffix}.png`), clip: clip(h.box) })
    }
    await page.evaluate(() => (window as unknown as { __utaUndo: () => void }).__utaUndo())
  }
  writeFileSync(join(DIR, `${name}--boxes.json`), JSON.stringify({ before, after, variants: vhits }, null, 1))
}

/** 框和编号：每条一个红框，左上角圆形编号；整张图左上角大字「修前」/「修后」 */
function overlay({ hits, tag, map }: { hits: { id: string; box: number[] }[]; tag: string; map: Swap[] }) {
  const ov = document.createElement('div')
  ov.id = 'uta-ov'
  ov.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;font-family:-apple-system,"PingFang SC",sans-serif'
  const t = document.createElement('div')
  t.textContent = tag
  t.style.cssText = `position:absolute;left:12px;bottom:40px;padding:6px 16px;border-radius:999px;font-size:22px;font-weight:700;color:#fff;background:${tag === '修前' ? '#d1453b' : '#1f8a4c'};box-shadow:0 2px 8px rgba(0,0,0,.25)`
  ov.appendChild(t)
  const done = new Set<string>()
  for (const h of hits) {
    if (done.has(h.id)) continue
    done.add(h.id)
    const [x, y, w, hh] = h.box as [number, number, number, number]
    if (!w) continue
    const c = tag === '修前' ? '#d1453b' : '#1f8a4c'
    const b = document.createElement('div')
    b.style.cssText = `position:absolute;left:${x - 4}px;top:${y - 3}px;width:${w + 8}px;height:${hh + 6}px;border:2px solid ${c};border-radius:5px`
    const n = document.createElement('div')
    n.textContent = String(map.find((m) => m.id === h.id)?.no ?? '')
    n.style.cssText = `position:absolute;left:${x - 14}px;top:${y - 13}px;min-width:18px;height:18px;padding:0 3px;border-radius:9px;background:${c};color:#fff;font-size:12px;font-weight:700;line-height:18px;text-align:center`
    ov.append(b, n)
  }
  document.body.appendChild(ov)
}

function swapText({ map, dry }: { map: Swap[]; dry: boolean }) {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const rules = map.map((s) => {
    const names: string[] = []
    const src = esc(s.old).replace(/\\\{(\w+)(?::\w+)?\\\}/g, (_m, n) => (names.push(n), '(.+?)'))
    return { ...s, re: new RegExp('^' + src + '$'), names }
  })
  const fill = (r: (typeof rules)[number], m: RegExpMatchArray) => {
    let out = r.new
    r.names.forEach((n, i) => (out = out.split(`{${n}}`).join(m[i + 1]!)))
    return out
  }
  // 只算真露在最上面的（设置盖住的后面那层不算）
  // elementFromPoint 不认 pointer-events:none 的（AI 动手顶上那条就是）：量的时候先让所有元素都认
  const pe = document.createElement('style')
  pe.textContent = '*{pointer-events:auto!important}'
  document.head.appendChild(pe)
  const faded = (el: Element | null): boolean => {
    for (let e = el; e; e = e.parentElement) if (Number(getComputedStyle(e).opacity) < 0.15 || getComputedStyle(e).visibility === 'hidden') return true
    return false
  }
  const onTop = (el: Element, b: DOMRect) => {
    if (b.width <= 0 || b.height <= 0 || b.bottom <= 0 || b.top >= innerHeight || b.right <= 0 || b.left >= innerWidth) return false
    if (faded(el)) return false
    // 字的开头和中间都要露在最上面（被裁掉一半的标签、藏在别的栏后面的不算）
    const y = Math.min(innerHeight - 1, Math.max(0, b.y + b.height / 2))
    return [b.x + Math.min(b.width / 2, 8), b.x + b.width / 2].every((x) => {
      const top = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, x)), y)
      return !!top && (top === el || el.contains(top) || top.contains(el))
    })
  }
  const undo: (() => void)[] = []
  const hits: { id: string; box: number[] }[] = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text)
  for (const n of nodes) {
    const raw = n.textContent ?? ''
    const t = raw.trim()
    if (!t) continue
    for (const r of rules) {
      const m = t.match(r.re)
      if (!m) continue
      const rg = document.createRange()
      rg.selectNodeContents(n)
      const b0 = rg.getBoundingClientRect()
      const vis = onTop(n.parentElement!, b0)
      if (!dry) {
        n.textContent = raw.replace(t, fill(r, m))
        undo.push(() => (n.textContent = raw))
      }
      // 换过字以后重新量（原来那个范围跟着改字缩了）
      const rg2 = document.createRange()
      rg2.selectNodeContents(n)
      const b = dry ? b0 : rg2.getBoundingClientRect()
      if (vis) hits.push({ id: r.id, box: [b.x, b.y, b.width, b.height].map(Math.round) })
      break
    }
  }
  for (const el of document.querySelectorAll<HTMLInputElement>('[placeholder]')) {
    for (const r of rules) {
      const m = el.placeholder.match(r.re)
      if (!m) continue
      const b = el.getBoundingClientRect()
      const vis = onTop(el, b)
      if (!dry) {
        const was = el.placeholder
        el.placeholder = fill(r, m)
        undo.push(() => (el.placeholder = was))
      }
      if (vis) hits.push({ id: r.id, box: [b.x, b.y, Math.min(b.width, 420), b.height].map(Math.round) })
      break
    }
  }
  pe.remove()
  ;(window as unknown as { __utaUndo: () => void }).__utaUndo = () => undo.reverse().forEach((f) => f())
  return { hits }
}

function measure() {
  const HAN = /\p{Script=Han}/u
  const items: { text: string; box: number[]; kind: string }[] = []
  const vis = (r: DOMRect) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth
  const box = (r: DOMRect) => [r.x, r.y, r.width, r.height].map((v) => Math.round(v))
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = (n.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (!t || !HAN.test(t)) continue
    const el = n.parentElement!
    if (el.closest('.cm-content, .ProseMirror, [contenteditable="true"]')) continue
    const cs = getComputedStyle(el)
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue
    const rg = document.createRange()
    rg.selectNodeContents(n)
    const r = rg.getBoundingClientRect()
    if (!vis(r)) continue
    items.push({ text: t, box: box(r), kind: 'text' })
  }
  for (const el of document.querySelectorAll<HTMLInputElement>('[placeholder]')) {
    const r = el.getBoundingClientRect()
    if (vis(r) && HAN.test(el.placeholder)) items.push({ text: el.placeholder, box: box(r), kind: 'placeholder' })
  }
  const tips = new Set<string>()
  for (const el of document.querySelectorAll<HTMLElement>('[title], [aria-label]')) {
    const r = el.getBoundingClientRect()
    if (!vis(r)) continue
    for (const v of [el.getAttribute('title'), el.getAttribute('aria-label')]) if (v && HAN.test(v)) tips.add(v)
  }
  return { w: innerWidth, h: innerHeight, items, tips: [...tips] }
}

/** 系统菜单（测试模式下记在 cnHeldMenu）：菜单项、分隔线、子菜单写进 <名字>.menu.json */
async function menuDump(run: Running, name: string) {
  await run.page.waitForTimeout(400)
  const items = await run.app.evaluate(() => {
    const g = globalThis as unknown as { cnHeldMenu?: { menu: Electron.Menu } }
    const walk = (m: Electron.Menu): unknown[] =>
      m.items.map((i) => (i.type === 'separator' ? { sep: true } : { label: i.label, enabled: i.enabled, checked: i.checked, accel: i.accelerator ?? '', sub: i.submenu ? walk(i.submenu) : undefined }))
    return g.cnHeldMenu ? walk(g.cnHeldMenu.menu) : []
  })
  writeFileSync(join(DIR, `${name}.menu.json`), JSON.stringify(items, null, 1))
}

const REAL = process.env.CN_UTA_REAL === '1'
const ONLY = process.env.CN_UTA_ONLY ? new RegExp(process.env.CN_UTA_ONLY) : null
const AFTER = process.env.CN_UTA_AFTER === '1'
/** 主题：默认浅色「sky」；CN_UTA_SKIN=pine 截深色（交付页浅色、深色两套并排） */
const SKIN = process.env.CN_UTA_SKIN ?? 'sky'
/** 施工前后名字不一样的几处 */
const N = (before: string, after: string) => (AFTER ? after : before)
const ai = (page: Page) => page.getByRole('complementary', { name: 'AI 对话' })

async function open(page: Page, name: string) {
  await page.keyboard.press('Meta+o')
  await page.keyboard.type(name)
  await page.waitForTimeout(200)
  await page.keyboard.press('Enter')
  await expect(tabOn(page)).toHaveText(name)
}

test('界面文字对照：每个界面截一张', async () => {
  test.setTimeout(600_000)
  mkdirSync(DIR, { recursive: true })
  const gate = join(mkdtempSync(join(tmpdir(), 'cn-hold-')), '放行')
  writeFileSync(gate, '')
  // 家目录换成临时的、只在家目录里找命令行：设置里「没找到 claude 命令 · 再看一下」那几行露出来
  const home = mkdtempSync(join(tmpdir(), 'cn-home-'))
  // 真 AI：用本机登录的 Claude Code，起之前去掉这个会话自己的 Claude Code 变量和测试用的 Key（不打印）
  if (REAL) for (const k of Object.keys(process.env)) if (/^(CLAUDECODE|CLAUDE_CODE_.*|CLAUDE_API_KEY_\d+|CN_TEST_ANTHROPIC_API_KEY)$/.test(k)) delete process.env[k]
  const env: Record<string, string> = REAL ? {} : { CN_AI_FAKE: '1', CN_FAKE_HOLD: gate, CN_CLI_HOME_ONLY: '1', HOME: home }
  const run = await launch(LIB, env, (vault) => {
    const ud = join(vault, '..', 'user-data')
    mkdirSync(ud, { recursive: true })
    writeFileSync(join(ud, 'settings.json'), JSON.stringify({ appearance: { followSystem: false, skin: SKIN, frame: 'b', winBg: 'aurora' } }))
  })
  const { page, app } = run
  const step = async (name: string, f: () => Promise<void>) => {
    if (ONLY && !ONLY.test(name)) return
    try {
      await f()
      await shot(run, name)
    } catch (e) {
      console.log('没截成', name, String(e).slice(0, 300))
      await page.keyboard.press('Escape').catch(() => {})
    }
  }
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1440, 900))
    await expect.poll(() => page.evaluate(() => innerHeight)).toBe(900)
    await page.waitForTimeout(800)

    /** 设置：每一页（长页往下翻一屏再截一张） */
    const settingsShots = async () => {
      // 设置：每一页
      await page.keyboard.press('Meta+,')
      const dlg = page.getByRole('dialog', { name: '设置' })
      await expect(dlg).toBeVisible()
      const pages = dlg.getByRole('navigation').locator('button.si')
      const n = await pages.count()
      for (let i = 0; i < n; i++) {
        const label = ((await pages.nth(i).textContent()) ?? '').trim().replace(/\s+/g, '')
        await step(`20-设置-${String(i + 1).padStart(2, '0')}-${label}`, async () => {
          await pages.nth(i).click()
          // 命令行的版本读出来再截（施工前后都等，修前修后停在同一个样子）
          await page.waitForFunction(() => !/正在读取版本|正在读版本|在读版本/.test(document.body.innerText), null, { timeout: 15_000 }).catch(() => {})
        })
        // 长页往下翻一屏再截一张
        const scroller = dlg.locator('.set-main, .set-body, main').first()
        const more = await scroller.evaluate((el) => el.scrollHeight > el.clientHeight + 40).catch(() => false)
        if (more) {
          await step(`20-设置-${String(i + 1).padStart(2, '0')}-${label}-下`, async () => {
            await scroller.evaluate((el) => (el.scrollTop = el.clientHeight - 80))
          })
        }
      }
    }
    // 只截设置里某几页（CN_UTA_ONLY 对得上设置页）：直接去设置，别的步骤不走
    if (ONLY && /设置|对外接口|梦游|插件|快捷键|外观|首页|文档|文件|网页|AI|自动化|工具|库|Git|隐私|家族|高级|一般|读PDF/.test(ONLY.source)) {
      await settingsShots()
      return
    }
    await step('01-首页', async () => leftView(page, '最近'))
    await step('02-文件树', async () => leftView(page, '文件'))
    await step('03-文件夹首页', async () => {
      const row = page.locator('.nav .si').filter({ hasText: '播客点子' }).first()
      if (!(await row.isVisible())) await page.locator('.nav .si').filter({ hasText: '收件箱' }).first().click()
      await page.waitForTimeout(300)
    })
    // 右键菜单是系统菜单（测试模式下不弹，记在 cnHeldMenu）：把菜单项记下来，设计页里照 macOS 菜单画
    await page.locator('.nav .si').filter({ hasText: '播客点子' }).first().click({ button: 'right' })
    await menuDump(run, '03-文件右键菜单')
    await page.locator('.nav .si').filter({ hasText: '收件箱' }).first().click({ button: 'right' })
    await menuDump(run, '03-文件夹右键菜单')
    await step('04-待办', async () => page.getByTestId('ab-todo').click())
    await leftView(page, '最近')
    await step('05-命令面板', async () => {
      await page.keyboard.press('Meta+k')
      await page.waitForTimeout(300)
    })
    await page.keyboard.press('Escape')

    // 打开一篇笔记、改一个字（底栏有「没提交」），看标签右键、底栏弹层
    await open(page, '组会准备')
    await page.locator('.cm-content').first().click()
    await page.keyboard.press('Meta+End')
    await page.keyboard.type('\n补一句。')
    await page.waitForTimeout(1200)
    await step('06-笔记', async () => {})
    await tabOn(page).click({ button: 'right' })
    await menuDump(run, '07-标签右键菜单')
    await step('08-底栏改动弹层', async () => {
      await page.getByTestId('git-changed').click()
      await page.waitForTimeout(300)
    })
    await page.keyboard.press('Escape')
    await acts(page).getByRole('button', { name: /更多/ }).first().click()
    await menuDump(run, '09-更多菜单')
    await page.keyboard.press('Escape')

    // AI：空的、选引擎、答完一问、AI 动手改这篇、停下
    await step('10-AI空', async () => openAi(page))
    await step('11-AI选引擎', async () => {
      await ai(page).getByRole('button', { name: /AI 引擎/ }).first().click()
      await page.waitForTimeout(300)
    })
    await page.keyboard.press('Escape')
    await step('11b-AI选推理强度', async () => {
      await ai(page).getByRole('button', { name: /推理强度/ }).first().click()
      await page.waitForTimeout(300)
    })
    await page.keyboard.press('Escape')
    await step('12-AI回答', async () => {
      const box = ai(page).getByRole('textbox', { name: '问 AI' })
      await box.fill(REAL ? '用一句话说说注意力机制是什么，不要动任何文件。' : '注意力和反向传播有什么联系？')
      await box.press('Enter')
      await expect(ai(page).getByTestId('ai-msg').last()).toBeVisible({ timeout: 60000 })
      // 真 AI：等它答完（输入框下面的发送键回来、不再在答）
      if (REAL) await expect(ai(page).getByRole('button', { name: /^停止|^停下/ })).toHaveCount(0, { timeout: 120000 })
      await page.waitForTimeout(2500)
    })
    await step('13-AI动手中', async () => {
      rmSync(gate, { force: true })
      const box = ai(page).getByRole('textbox', { name: '问 AI' })
      await box.fill(REAL ? '在这篇《组会准备》末尾加一个二级标题「这周要讲的」，下面逐条写 8 条要讲的要点，每条一行。' : `跑命令写文件「写作/组会准备.md」「${MEET.trimEnd()}\n\n## 这周要讲的\n\n残差连接为什么能训得深。\n」`)
      await box.press('Enter')
      await expect(page.getByTestId('ai-actbar').first()).toBeVisible({ timeout: REAL ? 120000 : 15000 })
      await page.waitForTimeout(1500)
    })
    await step('14-AI停下了', async () => {
      await page.locator('.cm-content').first().click()
      await page.keyboard.press('Escape')
      await expect(page.getByTestId('ai-actbar').first()).toContainText(/留着|已停止/, { timeout: 30000 })
      // 停下的那条过一两秒就淡掉：拷一份定住的放在原处，截完再拿掉
      await page.evaluate(() => {
        const act = document.querySelector('[data-testid="ai-actbar"]')!.closest('.ai-act')!
        const c = act.cloneNode(true) as HTMLElement
        c.id = 'uta-freeze'
        c.querySelectorAll<HTMLElement>('*').forEach((el) => ((el.style.animation = 'none'), (el.style.transition = 'none'), (el.style.opacity = '1')))
        act.parentElement!.appendChild(c)
      })
      await page.waitForTimeout(300)
    })
    await page.evaluate(() => document.getElementById('uta-freeze')?.remove())
    writeFileSync(gate, '')
    await page.waitForTimeout(2000)

    // 最近删掉的：删一篇再看
    await leftView(page, '文件')
    await step('15-最近删掉的', async () => {
      await page.locator('.nav .si').filter({ hasText: '给房东打电话' }).first().click({ button: 'right' })
      await page.waitForTimeout(300)
      await app.evaluate(() => {
        const g = globalThis as unknown as { cnHeldMenu?: { menu: Electron.Menu } }
        const it = g.cnHeldMenu!.menu.items.find((i) => /删除|废纸篓|删掉/.test(i.label))
        it!.click()
      })
      await page.waitForTimeout(1200)
      await shot(run, '15-删除提示条')
      await leftView(page, N('最近删掉的', '最近删除'))
    })
    await step('16-文件夹首页', async () => leftView(page, '课程'))

    await settingsShots()
  } finally {
    await run.close()
  }
})
