/**
 * 笔记里记下的 AI 回答和右栏那段对话的旁支（task-63npl）：编的一篇和一段对话。
 * 笔记里记着主对话的一问（「回到 AI 对话」链到 msg=MAIN_A）；对话里在这条回答的「scikit-learn」上开过一条旁支，旁支不记（笔记里没有）。
 */
import type { Page } from '@playwright/test'

export const NOTE = '项目/机器学习/12 数据泄露.md'
export const KEY = `file:${NOTE}`
/** 主对话那一问、那条回答；旁支里那一问、那条回答（编号全软件不重，挑得远一点） */
export const MAIN_Q = 1_000_000_001
export const MAIN_A = 1_000_000_002
export const SIDE_Q = 1_000_000_003
export const SIDE_A = 1_000_000_004

export const ANSWER = [
  'fit 在 scikit-learn 里的意思是「从数据里学东西」。训练模型是 fit，但预处理里也有 fit：',
  '',
  '- 标准化时算平均值和标准差，这是 fit；',
  '- 补缺失值时算填进去的那个平均值，这是 fit；',
  '- 特征选择时判断哪 20 个特征有用，也是 fit。',
  '',
  '所以「只在训练集上 fit」，说的是这三步都只看训练集，测试集只做 transform。',
].join('\n')

export const SIDE_Q_TEXT = '这个库是干嘛的'
export const SIDE_ANSWER = [
  'scikit-learn 是 Python 里最常用的机器学习工具包，平时简写成 sklearn。课上学的那些算法它都写好了，直接拿来用就行。',
  '',
  '- 现成的模型：线性回归、逻辑回归、决策树、随机森林、SVM。',
  '- 数据切分和交叉验证：K 折、GroupKFold、LeaveOneGroupOut。',
  '- 预处理：标准化、补缺失值、特征选择。',
].join('\n')

const link = `canvas-notes://chat?key=${encodeURIComponent(KEY)}&msg=${MAIN_A}`

export const NOTE_MD = [
  '# 12 数据泄露',
  '',
  '数据泄露：测试集的信息在训练时漏了进去，分数好看、上线就掉。',
  '',
  '### fit 是什么',
  '',
  `> [!ai] AI 回答 · Claude Code · Opus 5.5 · [回到 AI 对话](${link})`,
  ...ANSWER.split('\n').map((l) => (l ? `> ${l}` : '>')),
  '',
  '我的理解：先切开，再 fit。',
  '',
].join('\n')

/** 这条旁支记进笔记的样子（旁支开着时）：挂在 AI 回答块下面，最后一行链回对话里旁支那条回答 */
export const SIDE_MD = [
  `> [!side] ${SIDE_Q_TEXT}`,
  '> > scikit-learn',
  '>',
  ...SIDE_ANSWER.split('\n').map((l) => (l ? `> ${l}` : '>')),
  '>',
  `> —— [回到 AI 对话](canvas-notes://chat?key=${encodeURIComponent(KEY)}&msg=${SIDE_A})`,
].join('\n')

/** 写进这台 Mac 上的对话记录（软件设置目录里那份，和右栏读的同一份）：主对话一问一答，旁支一问一答 */
export async function seedChat(page: Page, opts: { sides?: boolean; more?: boolean } = {}) {
  const now = Date.now() - 60_000
  await page.evaluate(
    ([key, label, msgs, sides]) => window.cn.aiChatSave(key as string, label as string, msgs as never, sides as never),
    [
      KEY,
      '12 数据泄露',
      [
        { id: MAIN_Q, role: 'user', text: 'fit 是什么', time: now },
        { id: MAIN_A, role: 'ai', text: ANSWER, time: now + 1000, engine: 'claude', by: 'Claude Code · Opus 5.5' },
      ],
      opts.sides === false
        ? []
        : [
            {
              id: 'cs-seed-1',
              msg: MAIN_A,
              quote: 'scikit-learn',
              createdAt: now + 2000,
              msgs: [
                { id: SIDE_Q, role: 'user', text: SIDE_Q_TEXT, time: now + 2000 },
                { id: SIDE_A, role: 'ai', text: SIDE_ANSWER, time: now + 3000, engine: 'claude', by: 'Claude Code · Opus 5.5' },
                ...(opts.more
                  ? [
                      { id: SIDE_A + 1, role: 'user', text: MORE_Q, time: now + 4000 },
                      { id: SIDE_A + 2, role: 'ai', text: MORE_A, time: now + 5000, engine: 'claude', by: 'Claude Code · Opus 5.5' },
                    ]
                  : []),
              ],
            },
            ...(opts.more
              ? [
                  {
                    id: 'cs-seed-2',
                    msg: MAIN_A,
                    quote: 'scikit-learn',
                    createdAt: now + 6000,
                    msgs: [
                      { id: SIDE_A + 3, role: 'user', text: 'sklearn 和 pandas 是什么关系', time: now + 6000 },
                      { id: SIDE_A + 4, role: 'ai', text: PANDAS_A, time: now + 7000, engine: 'claude', by: 'Claude Code · Opus 5.5' },
                    ],
                  },
                  {
                    id: 'cs-seed-3',
                    msg: MAIN_A,
                    quote: '标准化',
                    createdAt: now + 8000,
                    msgs: [
                      { id: SIDE_A + 5, role: 'user', text: '标准化和归一化有什么区别', time: now + 8000 },
                      { id: SIDE_A + 6, role: 'ai', text: NORM_A, time: now + 9000, engine: 'claude', by: 'Claude Code · Opus 5.5' },
                    ],
                  },
                ]
              : []),
          ],
    ] as const,
  )
}

/** 设计页那几张图多用的：同一句接着问的一轮、同一句再开的一条、另一句「标准化」上的一条（都记进笔记的样子） */
export const MORE_Q = '它能跑深度学习吗'
export const PANDAS_A = 'pandas 管读表、清洗数据；scikit-learn 管建模。一般先用 pandas 把表整理好，再交给 scikit-learn。'
export const NORM_A = '标准化是减平均值、除标准差；归一化是缩到 0 到 1 之间。'
export const MORE_A = '不太行。scikit-learn 只有很简单的神经网络（MLPClassifier），不用 GPU。深度学习用 PyTorch。'
const sideBlock = (q: string, a: string, msg: number, quote?: string) =>
  [`> [!side] ${q}`, ...(quote ? [`> > ${quote}`] : []), '>', ...a.split('\n').map((l) => (l ? `> ${l}` : '>')), '>', `> —— [回到 AI 对话](canvas-notes://chat?key=${encodeURIComponent(KEY)}&msg=${msg})`].join('\n')
export const DESIGN_MD = [
  SIDE_MD,
  sideBlock(MORE_Q, MORE_A, SIDE_A + 2),
  sideBlock('sklearn 和 pandas 是什么关系', PANDAS_A, SIDE_A + 4, 'scikit-learn'),
  sideBlock('标准化和归一化有什么区别', NORM_A, SIDE_A + 6, '标准化'),
].join('\n\n')
