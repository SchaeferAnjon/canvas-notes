/**
 * 界面文字守门（2026-11-27 用户定，DESIGN.md「界面文字」「字体」）：扫中文表 zh.ts 的每一句，
 * - 中文和数字之间要有空格（「第 4 行」「{n} 篇」；日期「11月6日」不算）；
 * - 做完一件事写「已 + 动词」，不写「关掉了 / 收起了」这类「X了」；
 * - 中文和西文之间要有空格（「询问 AI」，2026-12-09 用户定）；
 * - 家族词表里不用的说法不再出现（撤回 → 撤销、复制 → 拷贝、标签 → 标签页、账号 → 账户、软件 → 应用、工具条 → 工具栏……，2026-12-09）；
 * - 界面文字对照表里换掉的旧叫法不再出现（scripts/ui-text-retired.json）。
 * 别的线新加的字也在这里被拦下，报出是哪一句、哪条规矩。
 */
import { describe, expect, it } from 'vitest'
// @ts-expect-error 脚本是 .mjs，没有类型
import { RETIRED, spaceDigits, spaceDot, spaceLatin, textProblems } from '../scripts/ui-text.mjs'
import { ZH } from '../src/shared/i18n/zh'
// @ts-expect-error 脚本是 .mjs，没有类型
import { oldIn, scanFile, scanSource, styleIn } from '../scripts/ui-text-src.mjs'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

describe('界面文字守门', () => {
  it('中文表每一句都合规', () => {
    const bad = ZH.map((k) => [k, textProblems(k)] as const).filter(([, p]) => p.length)
    expect(bad.map(([k, p]) => `${p.join('、')}：${k}`), `这几句不合「界面文字」的规矩（改法见 DESIGN.md「界面文字」「字体」）`).toEqual([])
  })

  it('中文和数字之间补空格，日期、单位、已有空格的不动', () => {
    expect(spaceDigits('第4行')).toBe('第 4 行')
    expect(spaceDigits('{n}篇 · 共{total}条')).toBe('{n} 篇 · 共 {total} 条')
    expect(spaceDigits('11月6日')).toBe('11月6日')
    expect(spaceDigits('2024年11月6日')).toBe('2024年11月6日')
    expect(spaceDigits('353 KB · 98%')).toBe('353 KB · 98%')
    expect(spaceDigits('第 4 行')).toBe('第 4 行')
    expect(spaceDigits('{name}的{n}个附件')).toBe('{name}的 {n} 个附件')
  })

  it('拦得住旧写法', () => {
    expect(textProblems('关掉了「{name}」')).toContain('「X了」要写成「已 + 动词」')
    expect(textProblems('收起了「历史」')).toContain('「X了」要写成「已 + 动词」')
    expect(textProblems('已关闭「{name}」')).toEqual([])
    expect(textProblems('为了不改坏它')).toEqual([])
    expect(textProblems('1处没提交')).toContain('中文和数字之间少空格')
    expect(textProblems('已接受，已写入「{path}」')).toContain('改动建议的按钮用「收下 / 丢掉」，不用「接受 / 拒绝 / 放弃」')
    expect(textProblems('仍然接受')).not.toEqual([])
    expect(textProblems('已收下，已写入「{path}」')).toEqual([])
    expect(textProblems('{name} 不接受这个 Key（{status}）')).toEqual([])
    expect(textProblems('收下')).toEqual([])
    expect(RETIRED.size).toBeGreaterThan(0)
  })

  it('代码里写死的字（字符串、JSX、aria-label、title、通知、菜单）没有对照表里换掉的旧叫法', () => {
    const hits = scanSource() as { file: string; line: number; old: string; text: string }[]
    expect(hits.map((x) => `${x.file}:${x.line} 「${x.old}」 ${x.text}`), '这几处还露着旧叫法（换成对照表里的新字；确实要留的在那一行写 ui-text-keep 和原因）').toEqual([])
  }, 60_000)

  it('中文和西文之间补空格，快捷键算西文，占位和产品名不动', () => {
    expect(spaceLatin('询问AI')).toBe('询问 AI')
    expect(spaceLatin('发送到Anki')).toBe('发送到 Anki')
    expect(spaceLatin('无法读取AI的回答')).toBe('无法读取 AI 的回答')
    expect(spaceLatin('按⌘K搜索')).toBe('按 ⌘K 搜索')
    expect(spaceLatin('{name}的模型')).toBe('{name}的模型')
    expect(spaceLatin('「AI」')).toBe('「AI」')
    expect(spaceLatin('YouTube、B站视频')).toBe('YouTube、B站视频')
    expect(spaceLatin('在 Get笔记 里打开')).toBe('在 Get笔记 里打开')
  })
  it('分隔号「·」前后各一个空格（task-ga8e5）：拼出来的「》· 00:10」「00:10· 含」都认得出', () => {
    expect(spaceDot('已记录到《ROC 笔记》 · 00:10· 含此帧和前后 4 行')).toBe('已记录到《ROC 笔记》 · 00:10 · 含此帧和前后 4 行')
    expect(spaceDot('已添加到《{x}》· {n} 段')).toBe('已添加到《{x}》 · {n} 段')
    expect(spaceDot('· 本机小模型在载入')).toBe('· 本机小模型在载入')
    expect(textProblems('新建「{x}」· {x}')).toContain('分隔号「·」前后要各一个空格')
    expect(textProblems('新建「{x}」 · {x}')).toEqual([])
    expect(textProblems('询问AI')).toContain('中文和西文之间少空格')
    expect(textProblems('MeetCaption模式::会议')).toEqual([])
  })

  it('家族词表：用户 12-09 定的词拦得住，两处例外照旧', () => {
    expect(textProblems('已关闭 3 个标签 · 撤回').join()).toMatch(/撤销/)
    expect(textProblems('已关闭 3 个标签页 · 撤销')).toEqual([])
    expect(textProblems('知道了').join()).toMatch(/好/)
    expect(textProblems('说穿吧').join()).toMatch(/说穿/)
    expect(textProblems('✓ 当场补讲清了').join()).toMatch(/讲清/)
    expect(textProblems('选中工具条').join()).toMatch(/工具栏/)
    expect(textProblems('Anthropic 账号').join()).toMatch(/账户/)
    expect(textProblems('可连接的软件').join()).toMatch(/应用/)
    expect(textProblems('复制链接').join()).toMatch(/拷贝/)
    // 「复制」指做一份副本、「标签」指 tag 时照旧
    expect(textProblems('复制')).toEqual([])
    expect(textProblems('标签')).toEqual([])
    // 设置页名「软件家族」（偏好「软件家族联动页」）、梦游的「收下 / 丢掉 / 全部收下」（偏好「梦游用收下丢掉」）照旧
    expect(textProblems('软件家族')).toEqual([])
    expect(textProblems('全部收下')).toEqual([])
    expect(textProblems('丢掉')).toEqual([])
    // 斜杠命令名，软件按名字认
    expect(textProblems('找重复')).toEqual([])
    // 写进文件的标记「{name}里删了」不算
    expect(textProblems('保留库中笔记，标注「{name}里删了」和日期，可搜索')).toEqual([])
  })

  it('写死在代码里的字也查中西文空格和家族词表', () => {
    expect(styleIn('导入Chrome登录…')).toMatch(/西文/)
    expect(styleIn('这一栏往左挪')).toMatch(/移/)
    expect(styleIn('导入 Chrome 登录…')).toBeNull()
  })

  it('写死的字也查中文和数字之间的空格、「X了」（12-10 起；以前只管中文表，梦游、导入窗口的这类漏到了发版前）', () => {
    expect(styleIn('收下这{n}处')).toMatch(/数字/)
    expect(styleIn('收下了{n}处；{n}处没收下')).toMatch(/X了/)
    expect(styleIn('剩下的都收下了')).toMatch(/X了/)
    expect(styleIn('已收下 {n} 处；{n} 处未收下')).toBeNull()
    // 句中报次数的「X了」不算
    expect(styleIn('这周同时打开了 {n} 次')).toBeNull()
    // 用户 12-10 定：「已存」「关上」照家族词表写「已保存」「关闭」
    expect(styleIn('已存 · {hint}')).toMatch(/保存/)
    expect(styleIn('关上设置')).toMatch(/关闭/)
    expect(styleIn('已存在同名文件')).toBeNull()
  })

  it('模板字符串里算出来的数当数字（`${ids.length}`、`${n}`），名字类的 `${name}` 不要求空格；JSX 里字和数分在几块也拼起来看', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ui-text-'))
    try {
      const scan = (code: string) => {
        const f = join(dir, 'x.tsx')
        writeFileSync(f, code)
        return (scanFile(f) as { old: string; text: string }[]).map((h) => h.text)
      }
      expect(scan('const a = `收下这${ids.length}处`')).toEqual(['收下这{n}处'])
      expect(scan('const a = `导入了${n}篇`')).toHaveLength(1)
      expect(scan('const a = `和${name}有关的`')).toEqual([])
      expect(scan('const a = `推迟到${when}提醒`')).toEqual([])
      expect(scan('const a = `收下这 ${ids.length} 处`')).toEqual([])
      expect(scan('const a = <b>已比较 <span className="num">{done}/{total}</span>篇</b>')).toHaveLength(1)
      expect(scan('const a = <b>已比较 <span className="num">{done}/{total}</span> 篇</b>')).toEqual([])
      expect(scan('const a = <b>，找到<span className="num">{n}</span>对</b>')).toHaveLength(1)
      // 里面自己带字的（`${n} 张`）照里面的字算；换了行的两块多半是 flex 分开排的，不算挨着
      expect(scan('const a = <span><b className="num">{`${n} 张`}</b>移走</span>')).toEqual([])
      expect(scan('const a = <div>\n  归类和重命名\n  <span className="num">{n}</span>\n</div>')).toEqual([])
      // 写给 AI 的一整段用 ui-text-keep-start / ui-text-keep-end 包起来
      expect(scan('// ui-text-keep-start：提示词\nconst a = `图${i}：第${n}行`\n// ui-text-keep-end\nconst b = `第${n}行`')).toEqual(['第{n}行'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('认得出夹在长句里的旧名字，不把新字里的一段当旧字', () => {
    expect(oldIn('设置 › 选中小条')).not.toBeNull()
    expect(oldIn('打开选中小条看看')).toBe('选中小条')
    expect(oldIn('回答下面那排就写这几个字')).toBe('回答下面那排')
    expect(oldIn('都提交了')).toBe('都提交了')
    expect(oldIn('查看报告')).toBeNull()
    expect(oldIn('设置 › 选中工具栏')).toBeNull()
    expect(oldIn('设置 › 选中工具条')).not.toBeNull()
    expect(oldIn('撤回')).not.toBeNull()
    expect(oldIn('停下了')).toBeNull()
  })
})
