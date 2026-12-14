/**
 * 梦游界面重新设计（task-k0v8u）用的样本库：照设计页 demo（/private/tmp/canvas-notes-visual/205-梦游界面重新设计/proto.html）的样本造，
 * 热岛小论文、酸面包、西班牙语、巴塞罗那，都是编的。每篇按 demo 里的时间一次次提交（git 历史就是「每句话是哪天写的」的来源），
 * 行号和 demo 对得上：日记 2026-11-24 第 2、3、4 行，小论文计划 第 3、4 行，组会 11.24 第 5、9 行，城市热岛综述 笔记 第 5、9 行。
 * demo 那一晚梦游出 11 条：冲突 2（基线用哪套数据、酸面包水量）、词条 1（地表温度）、双链 3、归类 2、重复 1、周记 1、待定 1。
 * 用法：launch(DREAM205_LAST, env, prepareDream205)：prepare 按时间提交全部历史，最后一篇留给 launch 那次提交。
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export const DAY23 = '日记/2026-11-23.md'
export const DAY24 = '日记/2026-11-24.md'
export const DAY25 = '日记/2026-11-25.md'
export const PLAN = '项目/热岛论文/小论文计划.md'
export const MEET20 = '项目/热岛论文/组会 11.20.md'
export const MEET24 = '项目/热岛论文/组会 11.24.md'
export const REVIEW = '阅读/城市热岛综述 笔记.md'
export const RECIPE = '生活/烘焙/酸面包配方.md'
export const BAGUETTE = '生活/烘焙/法棍失败记录.md'
export const STARTER = '收件箱/天然酵种喂养.md'
export const SER = '收件箱/ser 和 estar.md'
export const BCN = '收件箱/巴塞罗那三日.md'
export const BCN_CLIP = '剪藏/旅行/巴塞罗那三日攻略.md'
export const VERBS = '学习/西班牙语/动词变位.md'

/** 一次提交：[时间, 说明, { 路径: 内容 }]；时间是本地时间 2026-11-DD HH:MM */
type Step = [string, string, Record<string, string>]

const PLAN_V1 = '# 小论文计划\n\n- [ ] 先找数据\n- 先读完城市热岛综述再定用卫星还是站点。\n- 等周老师看完数据清单再定先跑哪一套。\n'
const PLAN_V2 = '# 小论文计划\n\n- [ ] 用站点数据跑基线：按留一站点验证划分，结果写进笔记。\n- 先读完城市热岛综述再定用卫星还是站点。\n- 等周老师看完数据清单再定先跑哪一套。\n'
const MEET24_V1 = '# 组会 11.24\n\n## 12:06\n\n想先用卫星地表温度做全市的图，站点数据只拿来校验。\n'
const MEET24_V2 = MEET24_V1 + '\n## 13:05\n\n周老师说卫星地表温度不等于气温，先用地面气象站的数据跑基线。\n'

const day = (d: string, body: string) => `# ${d}\n\n${body}\n`

export const HISTORY: Step[] = [
  ['2026-11-02 18:00', '酸面包配方', { [RECIPE]: '# 酸面包配方\n\n高筋粉 500 克，水 375 克，盐 10 克，酵种 100 克。\n\n烤箱 230 度，前 20 分钟盖盖子。\n' }],
  ['2026-11-05 20:00', '烤箱温度', { '生活/烘焙/烤箱温度.md': '# 烤箱温度\n\n家里烤箱比标的低 10 度，见 [[酸面包配方]]。\n' }],
  ['2026-11-08 10:00', '西语', {
    [VERBS]: '# 动词变位\n\nhablar：hablo、hablas、habla。\n\n见 [[第 3 课生词]]。\n',
    '学习/西班牙语/第 3 课生词.md': '# 第 3 课生词\n\ncansado 累的，contento 高兴的。\n',
    '学习/西班牙语/西语听力.md': '# 西语听力\n\n每天听十分钟，生词记进 [[第 3 课生词]]。\n',
  }],
  ['2026-11-12 21:00', '遥感入门', { '阅读/遥感入门 笔记.md': '# 遥感入门 笔记\n\n卫星的热红外波段能反演地表温度。\n', '日记/2026-11-12.md': day('2026-11-12', '开始读 [[遥感入门 笔记]]。') }],
  ['2026-11-14 19:00', '日记', { '日记/2026-11-14.md': day('2026-11-14', '照 [[酸面包配方]] 烤了第一炉，底有点糊。') }],
  ['2026-11-15 20:30', '法棍', {
    [BAGUETTE]: '# 法棍失败记录\n\n第一次做法棍。\n\n水太多，面团摊开了，下次少放一点。\n\n烤箱见 [[烤箱温度]]。\n',
    '日记/2026-11-15.md': day('2026-11-15', '记了 [[法棍失败记录]]，又对着 [[酸面包配方]] 想水量。'),
  }],
  ['2026-11-17 22:00', '随机森林', {
    '阅读/随机森林 笔记.md': '# 随机森林 笔记\n\n多棵树投票，特征随机抽。\n',
    '阅读/空间交叉验证 笔记.md': '# 空间交叉验证 笔记\n\n按空间分块划分，避免相邻样本泄漏，见 [[随机森林 笔记]]。\n',
    '日记/2026-11-17.md': day('2026-11-17', '读 [[随机森林 笔记]] 和 [[空间交叉验证 笔记]]。'),
  }],
  ['2026-11-19 21:00', '城市热岛综述', {
    [REVIEW]:
      '# 城市热岛综述 笔记\n\n## §3.2 留一站点验证\n\n每次留出一个气象站做测试，其余站点训练，看模型能不能推广到没见过的街区。\n\n## §4 地表温度和气温\n\n卫星看到的是地表温度，不等于两米高的气温。\n夜里两者差得最多。\n\n参考 [[遥感入门 笔记]]、[[气候学讲义 笔记]]。\n',
    '阅读/气候学讲义 笔记.md': '# 气候学讲义 笔记\n\n气温指离地两米高的空气温度。\n',
    '日记/2026-11-19.md': day('2026-11-19', '读完 [[城市热岛综述 笔记]] 前三章，翻了 [[气候学讲义 笔记]]。'),
  }],
  ['2026-11-20 15:10', '组会 11.20', {
    [MEET20]: '# 组会 11.20\n\n## 15:10\n\n周老师：\n\n数据先看看能拿到什么，卫星和站点都可以。\n\n下次带 [[数据清单]]。\n',
    '项目/热岛论文/数据清单.md': '# 数据清单\n\n- 卫星地表温度\n- 气象站逐时气温，见 [[站点列表]]\n',
    '项目/热岛论文/站点列表.md': '# 站点列表\n\n全市 40 个站。\n',
    '日记/2026-11-20.md': day('2026-11-20', '开了 [[组会 11.20]]。'),
  }],
  ['2026-11-21 20:00', '日记', { '日记/2026-11-21.md': day('2026-11-21', '复习 [[动词变位]] 和 [[第 3 课生词]]。'), '剪藏/旅行/马德里美术馆.md': '---\nsource: https://example.com/madrid\n---\n# 马德里美术馆\n\n普拉多周一闭馆。\n' }],
  ['2026-11-22 11:00', '巴塞罗那攻略', {
    [BCN_CLIP]: '---\nsource: https://example.com/bcn\n---\n# 巴塞罗那三日攻略\n\n第一天去圣家堂，要提前在官网订票。\n第二天走哥特区和兰布拉大道。\n第三天去奎尔公园。\n\n另见 [[圣家堂订票]]、[[马德里美术馆]]。\n',
    '剪藏/旅行/圣家堂订票.md': '---\nsource: https://example.com/sf\n---\n# 圣家堂订票\n\n官网提前两周放票。\n',
    '日记/2026-11-22.md': day('2026-11-22', '看了 [[马德里美术馆]]，订巴塞罗那的车票。'),
  }],
  ['2026-11-23 22:40', '日记', { [DAY23]: day('2026-11-23', '读城市热岛综述读到地表温度那一章，才知道卫星看到的不是气温。') }],
  ['2026-11-24 12:06', '组会 11.24 上午', { [MEET24]: MEET24_V1 }],
  ['2026-11-24 12:30', '小论文计划', { [PLAN]: PLAN_V1 }],
  ['2026-11-24 13:05', '组会 11.24 下午', { [MEET24]: MEET24_V2 }],
  ['2026-11-24 16:20', '日记', {
    // 四行连着写（demo 里第 2、3、4 行就是这三句）
    [DAY24]: '# 2026-11-24\n上午改了小论文计划，下午烤了一炉。\n下午烤了一炉，照着酸面包配方把水量降到 72%。\n晚上复习了动词变位。\n',
    [STARTER]: '# 天然酵种喂养\n\n冬天室温低，酵种一天喂一次，面粉和水一比一，放在烤箱里开着灯保温。\n',
    [SER]: '# ser 和 estar\n\nser 说本来是什么，estar 说现在怎么样：estoy cansado。\n',
  }],
  ['2026-11-25 09:40', '日记', {
    [DAY25]: day('2026-11-25', '站点数据下好了，37 个站，缺 3 个站的夏天。'),
    '项目/热岛论文/基线结果.md': '# 基线结果\n\n还没跑，方法见 [[随机森林 笔记]]、[[空间交叉验证 笔记]]。\n',
    [BCN]: '# 巴塞罗那三日\n\n第一天去圣家堂，要提前在官网订票。\n第二天走哥特区和兰布拉大道。\n',
  }],
  ['2026-11-25 22:10', '小论文计划', { [PLAN]: PLAN_V2 }],
]

/** 留给 launch 那次提交的一篇（launch 一定要有东西可提交） */
export const DREAM205_LAST: Record<string, string> = {
  '收件箱/一句没头没尾的话.md': '---\ncreated: 2026-11-25 23:00\n---\n那个东西明天再说。\n',
}

/**
 * 按 HISTORY 一次次提交（作者时间、提交时间都是那一刻）；周记文件夹先建好（周记角色）。
 * extra：按时间插进 HISTORY 的几次提交（生长、时间线的测试加的前几晚梦游，fixtures/growth205.ts）；内容可以是「在原来的后面加什么」的函数
 */
export function prepareDream205(vault: string, extra: [string, string, Record<string, string | ((old: string) => string)>][] = []) {
  const git = (args: string[], when?: string) =>
    execFileSync('git', ['-C', vault, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], {
      env: { ...process.env, ...(when ? { GIT_AUTHOR_DATE: `${when}:00 +0100`, GIT_COMMITTER_DATE: `${when}:00 +0100` } : {}) },
    })
  mkdirSync(join(vault, '周记'), { recursive: true })
  writeFileSync(join(vault, '周记/2026-W47.md'), '# 2026-W47 小结\n\n这周开始读城市热岛综述，烤了第一炉酸面包。\n')
  // launch 先写好的那一篇（DREAM205_LAST）留给 launch 自己那次提交
  const add = () => git(['add', '-A', '--', '.', ...Object.keys(DREAM205_LAST).map((p) => `:(exclude)${p}`)])
  add()
  git(['commit', '-q', '-m', '周记'], '2026-11-01 09:00')
  const steps = [...HISTORY, ...extra].sort((a, b) => a[0].localeCompare(b[0]))
  for (const [when, msg, files] of steps) {
    for (const [p, text] of Object.entries(files)) {
      mkdirSync(dirname(join(vault, p)), { recursive: true })
      writeFileSync(join(vault, p), typeof text === 'function' ? text(readFileSync(join(vault, p), 'utf8')) : text)
    }
    add()
    git(['commit', '-q', '-m', msg], when)
  }
}

/** 梦游能动的文件夹（设置 › 梦游）：demo 里双链落在日记、项目，归类进生活、学习；周记写小结 */
export function dream205Settings(vault: string, extra: Record<string, unknown> = {}) {
  const ud = join(dirname(vault), 'user-data')
  mkdirSync(ud, { recursive: true })
  writeFileSync(join(ud, 'settings.json'), JSON.stringify({ dream: { folders: ['收件箱', '阅读', '剪藏', '周记', '项目', '生活', '写作'] }, ...extra }))
}
