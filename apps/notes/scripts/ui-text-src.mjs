// 界面文字守门的第二半（2026-12-07）：不只看中文表 zh.ts，把画布笔记和它用的共用包里写死在代码里的中文也扫一遍：
// 字符串、模板字符串、JSX 里的字和属性（aria-label、title、data-tip…）、系统通知、菜单、底栏提示都在内。
// 对照表里换掉的旧叫法（scripts/ui-text-retired.json）出现在这些地方就报出来；注释、console 的日志、测试不算。
// 确实要留旧字的地方（认旧文件里的标记、认旧版本 AI 报的错、写给 AI 的话）在那一行或上一行写注释 ui-text-keep 并写明原因，
// 一整段（写进文件的格式、提示词）用 ui-text-keep-start / ui-text-keep-end 包起来。
//   node apps/notes/scripts/ui-text-src.mjs            列出命中的每一处
//   node apps/notes/scripts/ui-text-src.mjs --swift    另扫 apps/apple 的 Swift（只报数）
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isNumExpr, keptLines, RETIRED, templateText, textProblems } from './ui-text.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const APP = join(HERE, '..')
const ROOT = join(APP, '../..')
const require = createRequire(join(APP, 'package.json'))
const { parse } = require('@babel/parser')

/** 画布笔记的代码，和它用到、字会露在界面上的共用包 */
export const SOURCE_DIRS = [join(APP, 'src'), join(APP, 'plugins'), ...['ai-chat', 'ai-engines', 'calendar', 'design', 'family', 'format', 'git', 'pdf-view', 'plugin-api', 'tasks', 'web-session'].map((p) => join(ROOT, 'packages', p, 'src'))]
/** 英文表的键是中文原句，和 zh.ts 重复，不另算 */
const SKIP_DIR = /[\\/]i18n[\\/]en$|[\\/]node_modules$|[\\/]test$|[\\/]__tests__$/
/**
 * 不在界面上的：写给 AI 的工具说明和提示词（「命令里写给 AI 的话保留原样」，11-27 用户定）、测试用的假 AI。
 * 文件里个别写给 AI 的句子用 ui-text-keep 标
 */
const SKIP_FILE = /[\\/]main[\\/]agent[\\/](tools|fake-engine)\.ts$|[\\/]main[\\/]wiki-fake\.ts$|[\\/]main[\\/]mobile-ai[\\/](fake-mac|prompt)\.ts$|[\\/]reading[\\/]prompts\.ts$|[\\/]shared[\\/]filing\.ts$|[\\/]feynman[\\/]prompts\.ts$/
/**
 * 软件拿来认东西的几句，界面上显示的是别的字：「停下了」是 AI 停下时各处约好的那句（界面上照 shared/ai-errors.ts 显示「已停止」）、
 * 「/现在梦游」是斜杠命令的名字、「讲讲这句」是旁支的键、「我框的」是写进笔记文件的标记（界面上显示「框选截图」）；
 * 「拒绝」只在改动建议上换成「丢掉」，权限请求（等你点头、手机要全能模式）照 macOS 写「允许 / 拒绝」
 */
const KEEP_TEXT = new Set(['停下了', '现在梦游', '讲讲这句', '我框的', '拒绝'])

const norm = (s) => s.replace(/\{[^}]*\}/g, '{}').replace(/\s+/g, ' ').trim()
const han = (s) => (s.match(/\p{Script=Han}/gu) ?? []).length
const bare = (k) => (k.includes('::') && k.indexOf('::') < 12 ? k.slice(k.indexOf('::') + 2) : k)

// 施工总表（11-28）和第二轮（12-09 家族词表、中西文空格）的新字
const MAP = { ...JSON.parse(readFileSync(join(ROOT, 'design/ui-text/施工总表.json'), 'utf8')).map, ...JSON.parse(readFileSync(join(ROOT, 'design/ui-text/map9.json'), 'utf8')).map }
/** 现在认可的新字：旧叫法是它们的一段时（「看报告」在「查看报告」里）不算露了旧字 */
const NEW_TEXT = [...new Set(Object.values(MAP).map((v) => norm(bare(v))))]
const OLD = [...RETIRED].map((k) => norm(bare(k)))
/** 一个字的旧字（改动卡的「新 / 改 / 删」）在代码里多半是种类的键，不是界面字，不按整句认 */
const OLD_EXACT = new Set(OLD.filter((o) => han(o) >= 2))
/**
 * 拿来在长句里找的旧叫法（整句没换、旧字夹在长句里也算露了）：
 * - 5 个汉字以上的旧句：夹在长句里多半就是那句旧话没改；
 * - 对照表里的「自创词」（功能、按钮的旧名字，「选中小条」「回答下面那排」「对照看」）：出现在哪句里都是旧名字。
 *   「算出来」「看得到」「它自己的」这类旧名字同时是日常说法，夹在别的句子里不算。
 * 两种都要不是哪句新字的一段（「看报告」在「查看报告」里）。
 */
const GENERIC = new Set(['看得到', '算出来', '它自己的', '自己写的', '读进来的', '勾了几个', '有值的', '空着的', '不同的值', '最大减最小', '勾了几条', '没勾几条', '跨了几天', '连起来', '到了某一列的日子', '勾了的占几成', '有值的占几成', '空着的占几成', '全部条数', '接下来七天'])
const TABLE = JSON.parse(readFileSync(join(ROOT, 'design/ui-text/对照表.json'), 'utf8')).rows
const NAMES = TABLE.filter((r) => r.category === '自创词').map((r) => norm(r.old).replace(/…$/, '')).concat(['想多久', '谁来答', '最外层', '意思索引'])
/** 两三个字、但只当旧名字用的：「小条」（选中工具条的旧叫法）、「都提交了」（已全部提交） */
const SHORT_NAMES = ['小条', '都提交了']
const OLD_PART = [...new Set([...OLD.filter((o) => han(o) >= 5), ...NAMES.filter((o) => han(o) >= 3 && !GENERIC.has(o)), ...SHORT_NAMES].filter((o) => !NEW_TEXT.some((n) => n.includes(o))))].sort((a, b) => b.length - a.length)

/**
 * 用户 12-09 定的几个词（撤销、工具栏、账户、应用、好、说穿、讲清）：写死在代码里的字也不许再用旧的。
 * 「软件家族」是设置页名（偏好「软件家族联动页」），照旧
 */
const DECIDED = /撤回|工具条|账号|软件(?!家族)|^知道了$|说穿[吧了]|讲清了/u

/** 取字的函数和原句是第几个参数（同 scripts/i18n.mjs） */
const T_CALLS = { t: 0, tNow: 0, tv: 0, tIn: 1 }
/**
 * 写死在代码里的界面字（还没进中文表的）和中文表同样的排版规矩：中文和数字、中文和西文之间空格，做完一件事写「已 + 动词」，家族词表。
 * 模板字符串里算出来的数（`${n}`、`${list.length}`）当数字占位 {n}，别的 `${…}` 当 {x}（里面可能是中文，挨着不要求空格），
 * 所以「收下这${ids.length}处」「收下了${n}处」也拦得住（2026-12-10 起；以前只管中文表，写死的这类漏到了发版前）
 */
export function styleIn(text) {
  const t = text.replace(/\s+/g, ' ').trim()
  if (!t || !/\p{Script=Han}/u.test(t) || KEEP_TEXT.has(t)) return null
  const p = textProblems(t).filter((x) => !/对照表/.test(x))
  return p.length ? p.join('、') : null
}

/** 这一句里露出来的旧叫法（整句就是旧句，或里面含着一句旧叫法，或用户 12-09 换掉的词）；没有返回 null */
export function oldIn(text) {
  const t = norm(text)
  if (!t || !/\p{Script=Han}/u.test(t) || KEEP_TEXT.has(t)) return null
  if (OLD_EXACT.has(t)) return t
  return OLD_PART.find((o) => t.includes(o)) ?? t.match(DECIDED)?.[0] ?? null
}

function* files(dir, ext) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) {
      if (!SKIP_DIR.test(p)) yield* files(p, ext)
    } else if (ext.test(name) && !/\.(test|spec)\./.test(name)) yield p
  }
}

const walk = (node, visit, parent = null) => {
  if (!node || typeof node.type !== 'string') return
  if (visit(node, parent) === false) return
  for (const k of Object.keys(node)) {
    if (k === 'loc' || k === 'start' || k === 'end' || k === 'range' || k.endsWith('Comments') || k === 'extra') continue
    const v = node[k]
    if (Array.isArray(v)) for (const c of v) walk(c, visit, node)
    else if (v && typeof v.type === 'string') walk(v, visit, node)
  }
}
/** console.log / warn / error 和视频那套 dbg() 的参数是日志，不在界面上 */
const isConsole = (n) =>
  n.type === 'CallExpression' && ((n.callee.type === 'MemberExpression' && n.callee.object.type === 'Identifier' && n.callee.object.name === 'console') || (n.callee.type === 'Identifier' && n.callee.name === 'dbg'))

/** JSX 里字旁边的一块当什么：算出来的数（{n}、<span className="num">…</span>）当 {n}，别的当 {x} */
function jsxPiece(c) {
  // 换了行的字和旁边那块多半是分开排的（flex 的间距），当中间有空格；同一行紧挨着的才算挨着
  if (c.type === 'JSXText') return c.value.replace(/\s*\n\s*/g, ' ')
  if (c.type === 'JSXExpressionContainer') return c.expression.type === 'StringLiteral' ? c.expression.value : c.expression.type === 'TemplateLiteral' ? templateText(c.expression) : isNumExpr(c.expression) ? '{n}' : '{x}'
  if (c.type === 'JSXElement') {
    // 里面自己带着字（<b className="num">{`${n} 张`}</b>）就照里面的字算
    const inner = c.children.filter((k) => k.type !== 'JSXText' || k.value.trim()).map(jsxPiece).join('')
    if (/\p{Script=Han}/u.test(inner)) return inner
    const cls = c.openingElement.attributes.find((a) => a.type === 'JSXAttribute' && a.name.name === 'className')
    const v = cls?.value?.type === 'StringLiteral' ? cls.value.value : ''
    if (/(^|\s)num(\s|$)/.test(v) || inner === '{n}') return '{n}'
  }
  return '{x}'
}

/** 一个文件里露出来的旧叫法 */
export function scanFile(path) {
  const code = readFileSync(path, 'utf8')
  if (!/\p{Script=Han}/u.test(code)) return []
  const lines = code.split('\n')
  const kept = keptLines(lines)
  let ast
  try {
    ast = parse(code, { sourceType: 'module', plugins: ['typescript', 'jsx'], errorRecovery: true })
  } catch {
    return []
  }
  const out = []
  const zh = /[\\/]i18n[\\/]zh\.ts$/.test(path)
  /** t() 的原句是中文表的键，由中文表那条测试按全部规矩查；这里只查不在中文表里、写死的字 */
  const keyArgs = new Set()
  /** 「不翻」：写进文件的格式、提交说明、给 AI 的话，排版规矩不管 */
  const raw = (line) => /不翻/.test(lines[line - 1] ?? '') || /不翻/.test(lines[line - 2] ?? '')
  const hit = (text, line, node) => {
    const o = oldIn(text) ?? (zh || keyArgs.has(node) || raw(line) ? null : styleIn(text))
    if (o && !kept(line)) out.push({ file: relative(ROOT, path), line, text: text.replace(/\s+/g, ' ').trim().slice(0, 120), old: o })
  }
  walk(ast.program, (n, parent) => {
    if (isConsole(n)) return false
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name in T_CALLS) keyArgs.add(n.arguments[T_CALLS[n.callee.name]])
    if (n.type === 'ImportDeclaration' || n.type === 'ExportAllDeclaration') return false
    // t('…', { ctx: '…' }) 的语境名只用来分开同字的两句，不显示
    if (n.type === 'ObjectProperty' && ((n.key.type === 'Identifier' && n.key.name === 'ctx') || (n.key.type === 'StringLiteral' && n.key.value === 'ctx'))) return false
    // 设置搜索的别名 kw 故意带上旧叫法、口语（搜「小条」也找得到「选中工具栏」），不显示
    if (n.type === 'ObjectProperty' && n.key.type === 'Identifier' && n.key.name === 'kw') return false
    // data-part、data-testid 是给 e2e 和样式认的名字，不显示
    if (n.type === 'JSXAttribute' && n.name.type === 'JSXIdentifier' && /^data-(part|testid)$/.test(n.name.name)) return false
    // 中文表里「语境::原句」只有原句显示
    if (n.type === 'StringLiteral' && zh) hit(bare(n.value), n.loc.start.line, n)
    else if (n.type === 'StringLiteral') hit(n.value, n.loc.start.line, n)
    else if (n.type === 'JSXText') hit(n.value, n.loc.start.line, n)
    else if (n.type === 'TemplateLiteral') hit(templateText(n), n.loc.start.line, n)
    // JSX 里字和数分在几块：「已比较 <span className="num">{done}/{total}</span>篇」「找到<b>{n}</b>对」，拼起来看中文和数字挨没挨着
    if ((n.type === 'JSXElement' || n.type === 'JSXFragment') && !kept(n.loc.start.line) && !raw(n.loc.start.line)) {
      const kids = n.children.filter((c) => c.type !== 'JSXText' || c.value.trim() || !/\n/.test(c.value))
      if (kids.some((c) => c.type === 'JSXText') && kids.some((c) => c.type !== 'JSXText')) {
        const joined = kids.map(jsxPiece).join('')
        const own = kids.some((c) => c.type === 'JSXText' && /数字/.test(styleIn(c.value) ?? ''))
        if (!own && /数字/.test(styleIn(joined) ?? '')) out.push({ file: relative(ROOT, path), line: n.loc.start.line, text: joined.replace(/\s+/g, ' ').trim().slice(0, 120), old: '中文和数字之间少空格' })
      }
    }
  })
  return out
}

/** 画布笔记所有代码里露出来的旧叫法 */
export function scanSource() {
  return SOURCE_DIRS.flatMap((d) => [...files(d, /\.(ts|tsx|mts)$/)].filter((p) => !SKIP_FILE.test(p)).flatMap(scanFile))
}

/** iPhone / iPad（apps/apple）Swift 里写的字：只报数，这次不改 */
export function scanSwift() {
  const out = []
  for (const p of files(join(ROOT, 'apps/apple'), /\.swift$/)) {
    if (/[\\/](Tests|UITests)[\\/]|Tests\.swift$/.test(p)) continue
    const lines = readFileSync(p, 'utf8').split('\n')
    lines.forEach((l, i) => {
      if (/^\s*\/\//.test(l)) return
      for (const m of l.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
        const o = oldIn(m[1].replace(/\\\([^)]*\)/g, '{x}'))
        if (o) out.push({ file: relative(ROOT, p), line: i + 1, text: m[1].slice(0, 120), old: o })
      }
    })
  }
  return out
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const hits = process.argv.includes('--swift') ? scanSwift() : scanSource()
  for (const x of hits) console.log(`${x.file}:${x.line}  「${x.old}」  ${x.text}`)
  console.log(`共 ${hits.length} 处`)
}
