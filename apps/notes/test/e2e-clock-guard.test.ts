import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * e2e 跟日子走的守门（task-d5lwr）：断言「今天 10:34」「昨天 21:25」「上次同步今天」这类写法、或者拿真钟自己算日子（getDate、setDate、
 * getHours、isoWeek(new Date())、toISOString().slice(0, 10)）的测试文件，要用 e2e/clock.ts 的钟（launch 带 CLOCK，日子用 day()、NOW）。
 * 不用的话半夜跑全套时，测试算的今天和软件认的今天会差一天（ai-convo-groups 在 23:53 写下对话、过了零点显示「昨天 23:53」）。
 * 确实不能换的列在 EXEMPT 里，写明为什么；截图专用的 *-shots（不带 CN_SHOTS 之类的开关不跑、不断言日子）整类不查。
 * 注释里的字不算。
 */
const E2E = join(__dirname, '../e2e')

const EXEMPT: Record<string, string> = {
  'b2-left.spec.ts': '「修改于今天」是文件修改时间（系统记的真钟），写文件和显示隔几秒；换软件的钟反而让真修改时间落到软件的明天',
  'r7-editor2.spec.ts': '「修改于今天」是文件修改时间（系统记的真钟），同上',
  '8dula-atomic-save.spec.ts': '软件拿临时文件的修改时间和自己的现在比（一分钟内不动），换钟会把真修改时间放到软件的将来；回收处的日子在比完之后马上算',
  'step11-web-home.spec.ts': 'AI 整理的书签文件夹名是书签管家页面自己用真钟起的（不在软件的钟里），名字和断言隔几秒',
  'test-clock.spec.ts': '测的就是 CN_E2E_NOW 本身：给了和没给两种都要真钟对照',
  'real-formula.spec.ts': '真 AI 才跑；算的是 ~/待删/<日期> 这个目录名，不断言软件里的日子',
  'jgely-contrast.spec.ts': 'CN_CONTRAST=1 才跑，只量对比度，不断言日子',
  'jgely-pixel.spec.ts': 'CN_PIXEL_DIR 才跑，拿改前的构建逐像素比（改前的构建不认 CN_E2E_NOW）',
  'fixtures/meetcaption.ts': '课表定在明天是星期几；用它的测试只断言「下一节」写着 09:00 和「照课表」，不断言哪一天',
}

/** 断言里写着跟今天比的日子：「今天 \d\d:\d\d」「昨天 21:25」「上次同步今天」「· 今天」 */
const RELATIVE = /(今天|昨天|明天|昨夜) ?(?:\\d|\d{1,2}:\d\d)|(?:上次|同步于|检查：|修改于|· ) ?(今天|昨天|明天)(?![\p{Script=Han}])/u
/** 拿真钟（new Date() 不带参数）自己算日子、钟点、这周 */
const CALENDAR = /\.(?:getDate|getDay|getHours|getMonth|setDate|setHours)\(|isoWeek(?:Of)?\(new Date\(\)\)|toISOString\(\)\.slice\(0, ?(?:7|10)\)/
const USES_CLOCK = /from '\.{1,2}\/clock'/

/** 去掉注释（行注释、块注释），字符串里的「//」（网址）留着 */
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1')

function offenders(): string[] {
  const files = [
    ...readdirSync(E2E).filter((f) => f.endsWith('.ts')),
    ...readdirSync(join(E2E, 'fixtures')).filter((f) => f.endsWith('.ts')).map((f) => `fixtures/${f}`),
  ]
  const out: string[] = []
  for (const f of files) {
    if (f === 'clock.ts' || f.endsWith('-shots.spec.ts') || EXEMPT[f]) continue
    const s = code(readFileSync(join(E2E, f), 'utf8'))
    if (USES_CLOCK.test(s)) continue
    const rel = RELATIVE.exec(s)
    const cal = /new Date\(\)/.test(s) ? CALENDAR.exec(s) : null
    if (rel || cal) out.push(`${f}：${rel ? `断言「${rel[0]}」` : `自己算日子「${cal![0]}」`}`)
  }
  return out
}

describe('e2e 跟日子走的测试用 e2e/clock.ts 的钟', () => {
  it('断言今天 / 昨天、拿真钟算日子的都用了固定的钟（不能换的写进 EXEMPT 并写明为什么）', () => {
    expect(offenders()).toEqual([])
  })

  it('EXEMPT 里的文件都还在、都还需要豁免（换好钟的从表里拿掉）', () => {
    const stale = Object.keys(EXEMPT).filter((f) => {
      let s: string
      try {
        s = code(readFileSync(join(E2E, f), 'utf8'))
      } catch {
        return true
      }
      return USES_CLOCK.test(s) || !(RELATIVE.test(s) || (/new Date\(\)/.test(s) && CALENDAR.test(s)))
    })
    expect(stale).toEqual([])
  })

  it('认得出来：老写法报、用了 clock.ts 的不报、注释里的不算', () => {
    const hit = (s: string) => RELATIVE.test(code(s)) || (/new Date\(\)/.test(code(s)) && CALENDAR.test(code(s)))
    expect(hit("await expect(row).toHaveText(/^今天 \\d\\d:\\d\\d$/)")).toBe(true)
    expect(hit("await expect(acct).toContainText('已同步2本书 · 上次 今天')")).toBe(true)
    expect(hit('const d = new Date()\nd.setDate(d.getDate() + 1)')).toBe(true)
    expect(hit('const w = isoWeekOf(new Date())')).toBe(true)
    expect(hit("// ParaRead 今天 15:26 读到第 3 页\nconst a = 1")).toBe(false)
    expect(hit("await page.keyboard.type('今天下雪了。')")).toBe(false)
    expect(hit("const url = 'https://example.com/a'")).toBe(false)
  })
})
