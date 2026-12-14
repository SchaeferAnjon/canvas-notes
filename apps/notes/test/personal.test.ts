import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appendMemory, CUSTOM_PATH, editMemory, folderChain, importMemories, lineDiff, MEMORY_PATH, memoryLine, memoryRefusal, memoryRule, normalizePersonal, parseMemories, SETTINGS_PATH } from '../src/shared/personal'
import { PROMPTS, promptDef, promptPath, textHash } from '../src/shared/prompts'
import { bindPersonal, customFor, folderRules, memoryAdd, memoryEdit, memoryForget, personalHead, promptNow, snapshot, withCustom } from '../src/main/personal'
import { AGENT_SYSTEM, agentSystem, agentSystemWith } from '../src/main/agent/index'
import { CARD_SYSTEM, cardSystem } from '../src/main/reading/card-prompt'
import { EXPLAIN_RULE, FIG_RULE } from '../src/shared/prompts'
import { buildPrompt, CHAT_SYSTEM as MOBILE_CHAT, noteLine, TUTOR_SYSTEM as MOBILE_TUTOR } from '../src/main/mobile-ai/prompt'
import { TUTOR_SYSTEM, tutorSystem, tutorSystemWith } from '../src/main/reading/prompts'

// 设置 › 个性化（task-9pkxa）：存在库里的四种文件、提示词登记表、拼进给 AI 的话

let root = ''
let user = ''
const put = (rel: string, text: string) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true })
  writeFileSync(join(root, rel), text)
}
const get = (rel: string) => readFileSync(join(root, rel), 'utf8')

beforeEach(() => {
  const base = mkdtempSync(join(tmpdir(), 'cn-personal-'))
  root = join(base, 'vault')
  user = join(base, 'user')
  mkdirSync(root)
  mkdirSync(user)
  bindPersonal({ root: () => root, win: () => null, oldCustom: () => '', userData: user })
})
afterEach(() => rmSync(dirname(root), { recursive: true, force: true }))

describe('提示词登记表', () => {
  it('能改的六段、只能查看的六段、只给软件读的 15 段；名字不重，课程笔记写作规范来自插件清单', () => {
    expect(PROMPTS.filter((p) => p.kind === 'edit').map((p) => p.name)).toEqual(['讲解的写法', '出图', '出卡', '翻译', '梦游', '课程笔记写作规范'])
    expect(PROMPTS.filter((p) => p.kind === 'format')).toHaveLength(7)
    expect(PROMPTS.filter((p) => p.kind === 'internal')).toHaveLength(15)
    expect(new Set(PROMPTS.map((p) => p.name)).size).toBe(PROMPTS.length)
    expect(promptDef('course-notes:spec')?.plugin).toBe('课程笔记')
    for (const p of PROMPTS.filter((x) => x.kind === 'edit' || x.kind === 'format')) expect(p.text.trim()).not.toBe('')
  })

  it('全照默认时系统提示和以前一字不差（AI 对话、出卡）', () => {
    expect(AGENT_SYSTEM).toBe(agentSystemWith(EXPLAIN_RULE, FIG_RULE))
    expect(AGENT_SYSTEM).toContain(`\n\n${EXPLAIN_RULE}\n\n${FIG_RULE}`)
    expect(CARD_SYSTEM).toContain('卡片的写法：\n- 一张卡只问一个点')
  })

  it('改一段：AI 收到改过的；关掉：收不到；删掉文件就是恢复默认', () => {
    const def = promptDef('explain')!
    expect(promptNow('explain')).toBe(def.text)
    put(promptPath(def), '【讲解的写法】\n- 比方用打篮球。')
    expect(promptNow('explain')).toBe('【讲解的写法】\n- 比方用打篮球。')
    expect(agentSystem()).toContain('比方用打篮球')
    put(SETTINGS_PATH, JSON.stringify({ prompts: { explain: { on: false } } }))
    expect(promptNow('explain')).toBe('')
    expect(agentSystem()).not.toContain('【讲解的写法】')
    expect(agentSystem()).toContain('【出图】')
    // 出卡关了：没有「卡片的写法」那一节，JSON 格式还在
    put(SETTINGS_PATH, JSON.stringify({ prompts: { cards: { on: false } } }))
    expect(cardSystem(promptNow('cards'))).not.toContain('卡片的写法')
    expect(cardSystem(promptNow('cards'))).toContain('只输出 JSON')
  })

  it('读 PDF 也带讲解的写法、出图（2026-12-12 用户定）：「用于」写上读 PDF，空一行接在骨架和记忆后面；关掉一段两边都不带；回答头只数改过的（task-5qtcl）', () => {
    // 视频框一块问两段都带；iPhone 和 iPad 也两段都带（2026-12-14 iPad 补齐第二批 7 条起手机的回答也就地画图，task-ngyfm）
    expect(promptDef('explain')!.uses).toEqual(['AI 对话', '读 PDF', '视频提问', 'iPhone 和 iPad'])
    expect(promptDef('fig')!.uses).toEqual(['AI 对话', '读 PDF', '视频提问', 'iPhone 和 iPad'])
    const mem = memoryRule(normalizePersonal({}).memory)
    expect(tutorSystem()).toBe(`${TUTOR_SYSTEM}\n${mem}\n\n${EXPLAIN_RULE}\n\n${FIG_RULE}`)
    expect(tutorSystemWith(EXPLAIN_RULE, FIG_RULE)).toBe(`${TUTOR_SYSTEM}\n\n${EXPLAIN_RULE}\n\n${FIG_RULE}`)
    // 没改过的内置提示词每次都带，回答头不数
    expect(personalHead('pdf', null).used).toEqual({ rules: 0, memories: 0, rows: [] })
    // 改过的那份两边都用上，回答头列它、带「已修改」
    put(promptPath(promptDef('explain')!), '【讲解的写法】\n- 比方用打篮球。')
    expect(tutorSystem()).toContain('比方用打篮球')
    expect(tutorSystem()).not.toContain('先用一个日常的比方')
    expect(personalHead('pdf', null).used.rows).toEqual([{ kind: 'prompt', key: 'prompt:explain', name: '讲解的写法', mod: true, lines: ['比方用打篮球。'] }])
    // 关掉出图：读 PDF、AI 对话都收不到
    put(SETTINGS_PATH, JSON.stringify({ prompts: { fig: { on: false } } }))
    expect(tutorSystem()).not.toContain('【出图】')
    expect(agentSystem()).not.toContain('【出图】')
    expect(tutorSystem()).toContain('比方用打篮球')
    // 改过的关掉了：没带，回答头也不列
    put(SETTINGS_PATH, JSON.stringify({ prompts: { explain: { on: false } } }))
    expect(personalHead('pdf', null).used.rules).toBe(0)
  })

  it('iPhone 和 iPad 讲解一下那一路带讲解的写法（Mac 那一路用这台 Mac 库里现在生效的），不带出图；AI 对话那一路不接；关了不带', () => {
    const pdf = { kind: 'pdf' as const, title: 't', path: 't.pdf', page: 1, pages: 2, pageText: 'x' }
    const ask = { kind: 'explain' as const, text: '', quote: 'x', source: pdf }
    expect(buildPrompt({ ...ask, explain: promptNow('explain') }).system).toBe(`${MOBILE_TUTOR}\n\n${EXPLAIN_RULE}`)
    expect(buildPrompt({ ...ask, explain: promptNow('explain') }).system).not.toContain('【出图】')
    expect(buildPrompt({ kind: 'chat', text: '你好', explain: promptNow('explain') }).system).toBe(MOBILE_CHAT)
    put(promptPath(promptDef('explain')!), '【讲解的写法】\n- 比方用打篮球。')
    expect(buildPrompt({ ...ask, explain: promptNow('explain') }).system).toBe(`${MOBILE_TUTOR}\n\n【讲解的写法】\n- 比方用打篮球。`)
    put(SETTINGS_PATH, JSON.stringify({ prompts: { explain: { on: false } } }))
    expect(buildPrompt({ ...ask, explain: promptNow('explain') }).system).toBe(MOBILE_TUTOR)
  })

  it('只能查看的那几段：库里放了文件也不认', () => {
    const def = promptDef('cite')!
    put(promptPath(def), '乱写')
    expect(promptNow('cite')).toBe(def.text)
  })

  it('改过以后软件更新了默认：标「默认有更新」', () => {
    const def = promptDef('fig')!
    put(promptPath(def), '我的出图')
    put(SETTINGS_PATH, JSON.stringify({ prompts: { fig: { base: textHash('旧的默认'), at: 1 } } }))
    const p = snapshot().prompts.find((x) => x.id === 'fig')!
    expect(p.modified).toBe(true)
    expect(p.stale).toBe(true)
    put(SETTINGS_PATH, JSON.stringify({ prompts: { fig: { base: textHash(def.text) } } }))
    expect(snapshot().prompts.find((x) => x.id === 'fig')!.stale).toBe(false)
  })

  it('讲解的写法默认原文的示例改成冒号在 ** 外面（task-87ztb）：改过这段的标「默认有更新」，自己的那份照用、不动', () => {
    const def = promptDef('explain')!
    expect(def.text).toContain('（「**第一步**：……」）')
    const old = def.text.replace('（「**第一步**：……」）', '（「第一步：……」）')
    put(promptPath(def), '我的讲解写法')
    put(SETTINGS_PATH, JSON.stringify({ prompts: { explain: { base: textHash(old), at: 1 } } }))
    const p = snapshot().prompts.find((x) => x.id === 'explain')!
    expect(p.stale).toBe(true)
    expect(promptNow('explain')).toBe('我的讲解写法')
  })
})

describe('自定义指令', () => {
  it('默认带进写给用户看的八项，翻译不带；整个关掉都不带', () => {
    put(CUSTOM_PATH, '用中文回答，先说结论。\n')
    expect(customFor('chat')).toBe('用中文回答，先说结论。')
    expect(customFor('dream')).toBe('用中文回答，先说结论。')
    expect(customFor('translate')).toBe('')
    expect(withCustom('系统', 'cards')).toBe('系统\n\n【自定义指令】每一问都照这个来：\n用中文回答，先说结论。\n')
    put(SETTINGS_PATH, JSON.stringify({ custom: { on: false } }))
    expect(customFor('chat')).toBe('')
    put(SETTINGS_PATH, JSON.stringify({ custom: { on: true, uses: ['translate'] } }))
    expect(customFor('chat')).toBe('')
    expect(customFor('translate')).toBe('用中文回答，先说结论。')
  })

  it('AI 对话、读 PDF、iPhone / iPad 拼的是同一句（userNoteLine 和 noteLine 合成了一份）', () => {
    put(CUSTOM_PATH, '先说结论')
    expect(personalHead('chat', null).text).toContain(noteLine('先说结论'))
  })

  it('第一次打开新版：这台 Mac 上存着的自定义指令和课程笔记写作规范搬进库里，原处的不删', () => {
    mkdirSync(join(user, 'plugins', 'course-notes'), { recursive: true })
    writeFileSync(join(user, 'plugins', 'course-notes', 'spec.txt'), '我自己的规范')
    bindPersonal({ root: () => root, win: () => null, oldCustom: () => '以前写的说明', userData: user })
    customFor('chat')
    return new Promise<void>((done) =>
      setTimeout(() => {
        expect(get(CUSTOM_PATH)).toBe('以前写的说明')
        expect(get(promptPath(promptDef('course-notes:spec')!))).toBe('我自己的规范')
        expect(readFileSync(join(user, 'plugins', 'course-notes', 'spec.txt'), 'utf8')).toBe('我自己的规范')
        done()
      }, 200),
    )
  })
})

describe('文件夹指令', () => {
  it('从当前文档往上找每一层，越近越靠后；关了的那一层不带', () => {
    expect(folderChain('课程/机器学习/第 3 周.md')).toEqual(['课程', '课程/机器学习'])
    put('课程/.AI 指令.md', '课程总的')
    put('课程/机器学习/.AI 指令.md', '用吴恩达的记号')
    expect(folderRules('课程/机器学习/第 3 周.md').map((f) => f.folder)).toEqual(['课程', '课程/机器学习'])
    const head = personalHead('chat', '课程/机器学习/第 3 周.md')
    expect(head.text.indexOf('课程总的')).toBeLessThan(head.text.indexOf('用吴恩达的记号'))
    expect(head.used.rows.filter((r) => r.kind === 'folder').map((r) => r.name)).toEqual(['课程', '课程 / 机器学习'])
    put(SETTINGS_PATH, JSON.stringify({ folders: { 课程: false } }))
    expect(folderRules('课程/机器学习/第 3 周.md').map((f) => f.folder)).toEqual(['课程/机器学习'])
    expect(snapshot().folders).toEqual([
      { folder: '课程', text: '课程总的', on: false },
      { folder: '课程/机器学习', text: '用吴恩达的记号', on: true },
    ])
  })
})

describe('记忆', () => {
  it('一条一行，后面的注释是哪天从哪记的；改、删只动那一行', () => {
    const md = '# 记忆\n\n- 周五要交作业 <!-- 2026-12-12 · 对话《随手记》 -->\n- 喜欢先听比方\n'
    const list = parseMemories(md)
    expect(list.map((m) => [m.text, m.date, m.from])).toEqual([
      ['周五要交作业', '2026-12-12', '对话《随手记》'],
      ['喜欢先听比方', undefined, undefined],
    ])
    const edited = editMemory(md, list[0]!.id, '周四要交作业')
    expect(edited).toBe('# 记忆\n\n- 周四要交作业 <!-- 2026-12-12 · 对话《随手记》 -->\n- 喜欢先听比方\n')
    expect(editMemory(md, list[1]!.id, null)).toBe('# 记忆\n\n- 周五要交作业 <!-- 2026-12-12 · 对话《随手记》 -->\n')
    expect(appendMemory('- a', '- b')).toBe('- a\n- b\n')
    expect(memoryLine('多\n行', '2026-12-12', '手动添加')).toBe('- 多 行 <!-- 2026-12-12 · 手动添加 -->')
  })

  it('记一条、回答头算上、忘一条；「从对话中生成记忆」关着不记，敏感话题默认不记', async () => {
    const m = await memoryAdd('周五要交机器学习的编程作业', '对话《随手记》')
    expect(get(MEMORY_PATH)).toMatch(/^- 周五要交机器学习的编程作业 <!-- \d{4}-\d\d-\d\d · 对话《随手记》 -->\n$/)
    const head = personalHead('chat', null)
    expect(head.used.memories).toBe(1)
    expect(head.text).toContain('【记忆】')
    await expect(memoryAdd('我有高血压，在吃药', '对话')).rejects.toThrow('敏感话题')
    await expect(memoryAdd('银行卡 6222020200112233445', '对话')).rejects.toThrow('不记')
    put(SETTINGS_PATH, JSON.stringify({ memory: { sens: true } }))
    await memoryAdd('我有高血压，在吃药', '对话')
    expect(await memoryForget('高血压')).not.toBeNull()
    await memoryEdit(m.id, '周四要交')
    expect(parseMemories(get(MEMORY_PATH)).map((x) => x.text)).toEqual(['周四要交'])
    put(SETTINGS_PATH, JSON.stringify({ memory: { gen: false } }))
    await expect(memoryAdd('别的', '对话')).rejects.toThrow('已关闭')
    expect(personalHead('chat', null).used.memories).toBe(0)
    expect(memoryRefusal('健康状况不错', false)).toBe(null)
  })

  it('导入：Claude、ChatGPT 导出的列表、编号、一行一条都认，标题空行不算', () => {
    expect(importMemories('# Memories\n\n1. Likes analogies\n- 在学机器学习 <!-- x -->\n* 用 Anki\n\n普通一行\n')).toEqual(['Likes analogies', '在学机器学习', '用 Anki', '普通一行'])
  })
})

describe('打开再保存，文件一个字节不变', () => {
  const files: Record<string, string> = {
    [CUSTOM_PATH]: '用中文回答。\r\n\r\n先说结论  \n末尾没换行',
    [MEMORY_PATH]: '# 记忆\n\n- 一条 <!--2026-12-01·对话《a》-->\r\n  * 缩进的一条\n\n别的字\n- 最后一条',
    [promptPath(promptDef('explain')!)]: '【讲解的写法】\n\t- 带制表符\n\n\n',
    '课程/.AI 指令.md': '课程指令\n',
  }
  it('读一遍、拼一次、设置页拿一份、改一条记忆再改回去：四种文件原样', async () => {
    for (const [k, v] of Object.entries(files)) put(k, v)
    snapshot()
    personalHead('chat', '课程/x.md')
    promptNow('explain')
    const mem = parseMemories(files[MEMORY_PATH]!)
    expect(mem.map((m) => m.text)).toEqual(['一条', '缩进的一条', '最后一条'])
    await memoryEdit(mem[1]!.id, '改了')
    const now = parseMemories(get(MEMORY_PATH))
    await memoryEdit(now[1]!.id, '缩进的一条')
    for (const [k, v] of Object.entries(files)) expect(Buffer.from(get(k))).toEqual(Buffer.from(v))
    expect(normalizePersonal(JSON.parse(JSON.stringify(normalizePersonal({}))))).toEqual(normalizePersonal({}))
  })
})

it('和默认比较：一行一行，− 默认、+ 改的', () => {
  expect(lineDiff('a\nb\nc', 'a\nB\nc\nd')).toEqual({ rows: [{ kind: 'del', text: 'b' }, { kind: 'add', text: 'B' }, { kind: 'add', text: 'd' }], same: 2 })
})
