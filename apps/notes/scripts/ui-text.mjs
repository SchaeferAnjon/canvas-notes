// 界面文字的两条排版规矩和守门（2026-11-27 用户定，DESIGN.md「界面文字」「字体」）：
// - 中文和数字之间手打一个空格（「第 4 行」「{n} 篇」）；日期（「11月6日」「2024年11月6日」）、数字和单位符号照旧。
// - 做完一件事的提示用「已 + 动词」（「已关闭「…」」），不写「关掉了 / 收起了」。
// - 中文和西文之间也手打一个空格（「询问 AI」，2026-12-09 用户定）。
// - 家族词表里不用的说法不再出现（FAMILY，2026-12-09）。
// - 对照表里换掉的旧叫法（scripts/ui-text-retired.json）不再出现。
// test/ui-text.test.ts 拿它扫 zh.ts；design/ui-text/merge.mjs 施工时拿 spaceDigits 改句子。
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** 是数的占位：挨着中文时也要空格 */
export const NUM_HOLES = ['n', 'm', 'i', 'k', 'w', 'count', 'kept', 'images', 'mb', 's', 'pct', 'total', 'done', 'page', 'line', 'lines', 'size', 'num', 'days', 'code', 'v', 'left', 'sec', 'min', 'hours', 'max', 'pages', 'cards', 'secs', 'ms', 'kb', 'sent', 'skip', 'more', 'shown', 'count2', 'failed', 'rounds', 'l', 'rows', 'cols', 'cap', 'per', 'got', 'notes', 'links', 'asks', 'h', 'over']
const HAN = '\\p{Script=Han}'
const NUM = `(?:\\d+(?:\\.\\d+)?|\\{(?:${NUM_HOLES.join('|')})\\})`
/** 日期挨着的字不算（「11月6日」「2024年」「{m}月」） */
const DATE_AFTER = '年月日号'
const AFTER = new RegExp(`(${NUM})(?=${HAN})(?![${DATE_AFTER}])`, 'gu')
const BEFORE = new RegExp(`(${HAN})(?<![${DATE_AFTER}])(?=${NUM})`, 'gu')

/**
 * 模板字符串里像数的变量名：只认几乎总是数的名字（NUM_HOLES 里的 w、days、s、v 在代码里常是字符串「明天」「3 天后」，不算），
 * 和以 Count、Total、Size 这类结尾的
 */
const NUM_NAME = /^(?:n|m|i|k|count|total|num|size|page|line|lines|pages|cards|rows|cols|left|done|failed|kept|sent|skip|more|shown|secs?|ms|mins?|hours|pct|max|rounds|asks|links|images|notes|got|over|per|cap|mb|kb)$|(?:Count|Num|Total|Len|Size|Pct|Secs?|Ms|Mins?|Pages|Lines|Rows|Cols)$/
const NUM_PROP = /^(?:length|size|count|total|n|all|pages|lines|rows|cols|done|failed|kept|added|removed|moved|unsure|notes|files|folders|attachments|words|asks|images|cards|links)$/
/** `${…}` 里是不是一个数：数字、.length / .size、算式、Math.*、toFixed */
export function isNumExpr(e) {
  if (!e) return false
  switch (e.type) {
    case 'NumericLiteral':
    case 'UpdateExpression':
      return true
    case 'Identifier':
      return NUM_NAME.test(e.name)
    case 'MemberExpression':
    case 'OptionalMemberExpression':
      return !e.computed && e.property.type === 'Identifier' && (NUM_PROP.test(e.property.name) || NUM_NAME.test(e.property.name))
    case 'BinaryExpression':
      return ['-', '*', '/', '%'].includes(e.operator) || (e.operator === '+' && isNumExpr(e.left) && isNumExpr(e.right))
    case 'UnaryExpression':
      return e.operator === '-' || e.operator === '+'
    case 'CallExpression':
    case 'OptionalCallExpression': {
      const c = e.callee
      if (c.type === 'Identifier') return c.name === 'Number'
      if (c.type !== 'MemberExpression' && c.type !== 'OptionalMemberExpression') return false
      if (c.object.type === 'Identifier' && c.object.name === 'Math') return true
      return c.property.type === 'Identifier' && /^(toFixed|toLocaleString)$/.test(c.property.name) && c.object.type !== 'StringLiteral'
    }
    case 'ConditionalExpression':
      return isNumExpr(e.consequent) && isNumExpr(e.alternate)
    case 'LogicalExpression':
      return isNumExpr(e.left) || isNumExpr(e.right)
    case 'TSNonNullExpression':
    case 'TSAsExpression':
    case 'ParenthesizedExpression':
      return isNumExpr(e.expression)
    default:
      return false
  }
}

/**
 * 一个文件里要留原字的行：那一行或上一行写着记号（ui-text-keep 和原因），
 * 或在 ui-text-keep-start / ui-text-keep-end 之间（写进文件的格式、给 AI 的提示词那种一整段）。画布笔记和家族两道守门同用
 */
export function keptLines(lines, mark = /ui-text-keep/) {
  const region = new Set()
  for (let i = 0, on = false; i < lines.length; i++) {
    if (/ui-text-keep-start/.test(lines[i])) on = true
    if (on) region.add(i + 1)
    if (/ui-text-keep-end/.test(lines[i])) on = false
  }
  // 段落记号那一行本身不算单行记号（不然 ui-text-keep-end 下面紧跟的一行也被放过）
  const one = (l) => mark.test((l ?? '').replace(/ui-text-keep-(start|end)/g, ''))
  return (line) => region.has(line) || one(lines[line - 1]) || one(lines[line - 2])
}

/** 模板字符串的字：算出来的数当数字占位 {n}，别的 `${…}` 当 {x}（里面可能是中文，挨着不要求空格） */
export const templateText = (n) => n.quasis.map((q, i) => (q.value.cooked ?? q.value.raw) + (i < n.expressions.length ? (isNumExpr(n.expressions[i]) ? '{n}' : '{x}') : '')).join('')

/** 中文和数字之间补一个空格（只补没有空格的地方） */
export function spaceDigits(s) {
  return s.replace(AFTER, '$1 ').replace(BEFORE, '$1 ')
}

/**
 * 中文和西文之间补一个空格（2026-12-09 用户定「全照推荐」：「询问 AI」「发送到 Anki」「无法读取 AI 的回答」，改前就有的一起统一）。
 * 西文是拉丁字母开头或结尾的一截，快捷键（⌘K、⌥↵）算西文；占位 {name} 不算（填进去的可能是中文）
 */
const LATIN_AFTER = new RegExp(`(${HAN})(?=[A-Za-z⌘⌥⇧⌃])`, 'gu')
const LATIN_BEFORE = new RegExp(`([A-Za-z])(?=${HAN})`, 'gu')
/** 产品自己就这么写、中间不空格的名字 */
export const BRANDS = ['B站', 'Get笔记', '智谱GLM']
const BRAND_RE = new RegExp(BRANDS.join('|'), 'g')
export function spaceLatin(s) {
  const kept = []
  const out = s.replace(BRAND_RE, (m) => (kept.push(m), `\u0000${kept.length - 1}\u0000`)).replace(LATIN_AFTER, '$1 ').replace(LATIN_BEFORE, '$1 ')
  return out.replace(/\u0000(\d+)\u0000/g, (_m, i) => kept[Number(i)])
}

/**
 * 「X了」：做完一件事的提示写成了口语（「关掉了「…」」「收起了」「挪到了」「好了」）。
 * 只认这几种动词后面紧跟着句末、标点、引号或个数的「了」（一件事做完的那一下：「收下了「冰洞」」），
 * 和句首报个数的「X了」（「收下了 4 处」「加了 3 个双链」，要写「已收下 4 处」）；句中报次数的「同时打开了 3 次」不算；句中的「修改了同一处」「做了什么」不算
 */
const DONE_VERB = '掉|起|好|完|下|回|到|进|上|开|过|走|成|删|关|挪|改|换|加|建|存|清|撤|放|搬|拉|推|拷|装|停|记|收|丢|跳|切|移|拿|合|拼|填|选|挂|贴|剪|拍|翻|写|读|问|答'
export const DONE_LE = new RegExp(`(${DONE_VERB})了(?=$|[，。；：、·」）)「…!！?？])|(?:^|[，。；：、·（(])\\S{0,3}(${DONE_VERB})了\\s?(?=${NUM})`, 'u')
/** 引号里照原样写进笔记、日志的字（自动化在笔记里记的「错过了」、同步来源标的「{name}里删了」），不是界面上的提示 */
const LE_WRITTEN = /「(错过了|\{name\}里删了)」/gu

/**
 * 处理改动建议（AI 动手、梦游、归类、日历、历史对照）的按钮用「收下 / 丢掉 / 全部收下」，不用「接受 / 拒绝」
 * （用户早先定的偏好「梦游用收下丢掉」，11-27 又定全软件都不换）。「不接受这个 Key」「该列无法接受」这类不是按钮，不算
 */
export const NO_ACCEPT = /(^|[「，：、])(仍然|全部|直接)?接受($|[」，。后时方])|(^|[「，：])(已|未)接受|已放弃|尚未接受/u

/**
 * 家族词表（2026-12-09 用户定「13 个词全照推荐」，偏好「做软件用行业通用术语」「家族软件都用行业通用术语」）：
 * 同一个意思全家族只用一个词，左边是不用的说法，右边是该写的词。只认确定是这个意思的写法，拿不准的（「标签」也指 tag、「复制」也指做副本）只认上下文。
 * 两处例外照用户已有偏好：梦游的「收下 / 丢掉 / 全部收下」（偏好「梦游用收下丢掉」，见 NO_ACCEPT），设置页名「软件家族」（偏好「软件家族联动页」）。
 */
export const FAMILY = [
  [/撤回/u, '撤销'],
  [/复制(?=代码|命令|编号|全文|链接|路径|地址|到剪贴板)/u, '拷贝（放进剪贴板）'],
  [/(?:新|网页|关闭|打开的|当前|后台|上一个|个|搜索)标签(?![页])|标签(?=条|栏)/u, '标签页'],
  [/账号/u, '账户'],
  [/软件(?!家族)/u, '应用'],
  [/工具条|小条/u, '工具栏'],
  [/^知道了$/u, '好'],
  [/说穿[吧了]/u, '说穿'],
  [/讲清了/u, '讲清'],
  [/最近删掉的|删掉|(?<![里删增])删了|(?<![删增])删(?![除])/u, '删除'],
  [/放回(?!原处)|找回|捡回/u, '恢复'],
  [/复制一份/u, '复制'],
  [/(?<![粘张剪])贴(?![纸图士])/u, '粘贴'],
  [/改名/u, '重命名'],
  [/挪/u, '移到 / 移动'],
  [/拿掉|拿下/u, '移除'],
  [/新加(?!载|坡)|(?<![添增])加一条|(?<![添增])加一个|建一个|(?<!打)开一个/u, '新建 / 添加'],
  [/(?<![添增])加到|(?<![添增])加进|放进|(?<!缩)放到/u, '添加到'],
  [/存进|(?<![保储另])存到|(?<![保储另])存入|存上|存下|(?<![保储生缓依共另内备])存(?![储在档疑放为])/u, '保存'],
  [/(?<![查搜寻])找(?![到不回齐])/u, '查找 / 搜索'],
  [/关掉|关上|(?<![相有无])关了/u, '关闭'],
  [/(?:收起|展开)\s?(?:\/\s?(?:收起|展开)\s?)?(?:左栏|右栏|侧栏|边栏)/u, '显示 / 隐藏'],
  [/收起来|合上/u, '收起'],
  [/收藏(?!家)/u, '书签'],
  [/加星/u, '星标'],
  [/钉/u, '置顶 / 固定'],
  [/速记箱|收集箱/u, '收件箱'],
  [/剪了|剪成|剪进|剪到|剪存|剪下/u, '剪藏'],
  [/推上去|拉下(?!来的)/u, '推送 / 拉取'],
  [/偏好设置/u, '设置'],
  [/导进|读进来/u, '导入'],
  [/登出|注销/u, '退出登录'],
  [/分享/u, '共享'],
  [/跑|上网(?!课)|(?<![安包假伪服改组西盒])装(?!饰)/u, '运行 / 安装 / 联网'],
  [/这台 ?(?:Mac|电脑|iPhone|iPad)/u, '本机'],
  [/(?:^|「)现在(?=同步|更新|检查|重启|发送|抓|提交|拉一次|备一份|就试)/u, '立即'],
  [/没看过|没读(?!懂)/u, '未读'],
  [/日子|钟点/u, '日期 / 时间'],
  // 重新载入页面、窗口、插件：照 macOS（Safari「重新载入页面」、访达），全家族同一个词（2026-12-13 调度定，task-h0ybb）
  [/重新加载/u, '重新载入'],
]
/**
 * 软件拿来认东西的名字，界面上照原样显示：斜杠命令「/现在梦游」「/找重复」（命令表、首页建议、自动化都按名字认）
 */
const FAMILY_KEEP = new Set(['现在梦游', '找重复'])

const RETIRED_FILE = join(dirname(fileURLToPath(import.meta.url)), 'ui-text-retired.json')
/** 换掉的旧叫法（键） */
export const RETIRED = new Set(JSON.parse(readFileSync(RETIRED_FILE, 'utf8')))

/** 键去掉「语境::」（语境名不显示；「MeetCaption模式::会议」这种长一点的语境也认） */
export const bareKey = (k) => { const i = k.indexOf('::'); return i > 0 && i < 16 && !k.slice(0, i).includes('{') ? k.slice(i + 2) : k }

/**
 * 分隔号「·」前后各一个空格（2026-12-10 调度：「记下这一刻」那句「00:10· 含此帧」少了空格，task-ga8e5）：
 * 「已记录到《ROC 笔记》· 00:10」→「已记录到《ROC 笔记》 · 00:10」。串开头、末尾的「·」（拼在别的字后面用，前面另有空格）不算
 */
export function spaceDot(s) {
  return s.replace(/(\S)·/gu, '$1 ·').replace(/·(\S)/gu, '· $1')
}

/** 一句不合这几条规矩的地方；合规返回空数组 */
export function textProblems(key) {
  const body = bareKey(key)
  const out = []
  if (spaceDigits(body) !== body) out.push('中文和数字之间少空格')
  if (spaceLatin(body) !== body) out.push('中文和西文之间少空格')
  if (spaceDot(body) !== body) out.push('分隔号「·」前后要各一个空格')
  const said = body.replace(LE_WRITTEN, '')
  if (DONE_LE.test(said)) out.push('「X了」要写成「已 + 动词」')
  if (!FAMILY_KEEP.has(body)) for (const [re, word] of FAMILY) if (re.test(said)) out.push(`家族词表：写「${word}」`)
  if (NO_ACCEPT.test(body)) out.push('改动建议的按钮用「收下 / 丢掉」，不用「接受 / 拒绝 / 放弃」')
  if (RETIRED.has(key)) out.push('对照表里换掉的旧叫法')
  return out
}
