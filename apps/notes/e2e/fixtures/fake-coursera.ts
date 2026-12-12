/**
 * 本机的假 Coursera（课程笔记 e2e 和交付截图用，task-29yit）：一门编的课「Advanced Learning Algorithms」（周名、每一项的名字和时长照
 * 设计页演示那一份，网站是虚构的 learn.example），路径和接口照 Coursera 网页自己用的那几个（coursera.ts 读的）：
 * - /learn/<slug>/home/week/N：课程目录页（左边按周、右边这一周的每一项）
 * - /api/onDemandCourseMaterials.v2/、/api/onDemandCourses.v1：目录、课名
 * - /learn/<slug>/lecture/<id>/<slug>：一集，<video> 放本机 60 秒的仿课件视频（course-slides.webm，四页「演示画面」）
 * - /api/onDemandLectureVideos.v1/<课>~<项>：给这一集的 VTT 字幕；/vtt/<项>.vtt
 * - /api/onDemandSupplements.v1/<课>~<项>：阅读的正文；/learn/<slug>/ungradedLab/<id>/…：Notebook 页（里面一个 .ipynb 下载链接）
 * 软件里把 https://learn.example 转到这里（routeCoursera：网页栏那个登录分区的 https 交给本机），CN_COURSERA_TEST_ORIGIN=https://learn.example。
 * requests 记下每一次请求（数字幕取了几次）。不联网、不登录。
 */
import type { ElectronApplication } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { join } from 'node:path'

export const ORIGIN = 'https://learn.example'
export const SLUG = 'advanced-learning-algorithms'
export const COURSE_NAME = 'Advanced Learning Algorithms'
const COURSE_ID = 'Z5rfkzWeEeusTAqaKUMfXQ'

type K = 'lecture' | 'supplement' | 'ungradedLab' | 'gradedLab' | 'exam'
const V = (t: string, m: number): [K, string, number] => ['lecture', t, m]
const R = (t: string, m: number): [K, string, number] => ['supplement', t, m]
const L = (t: string, m: number): [K, string, number] => ['ungradedLab', t, m]
const G = (t: string, m: number): [K, string, number] => ['gradedLab', t, m]
const Q = (t: string): [K, string, number] => ['exam', t, 10]

export const WEEKS: { title: string; items: [K, string, number][] }[] = [
  {
    title: 'Neural Networks',
    items: [
      R('Join the DeepLearning.AI Forum', 2), V('Welcome!', 3), V('Neurons and the brain', 11), V('Demand Prediction', 16), V('Example: Recognizing Images', 7),
      Q('Neural networks intuition'), V('Neural network layer', 10), V('More complex neural networks', 8), V('Inference: making predictions (forward propagation)', 5),
      L('Neurons and Layers', 10), Q('Neural network model'), V('Inference in Code', 7), V('Data in TensorFlow', 11), V('Building a neural network', 8),
      L('Coffee Roasting in Tensorflow', 10), Q('TensorFlow implementation'), V('Forward prop in a single layer', 5), V('General implementation of forward propagation', 8),
      L('CoffeeRoastingNumPy', 60), V('Is there a path to AGI?', 11), V('How neural networks are implemented efficiently', 4), V('Matrix multiplication', 9),
      V('Matrix multiplication rules', 10), V('Matrix multiplication code', 6), Q('Practice quiz: Neural network implementation'), G('Practice Lab: Neural Networks for Binary Classification', 180),
    ],
  },
  {
    title: 'Neural network training',
    items: [
      V('TensorFlow implementation', 4), V('Training Details', 13), V('Alternatives to the sigmoid activation', 5), V('Choosing activation functions', 8),
      V('Why do we need activation functions?', 6), L('ReLU activation', 60), Q('Activation functions'), V('Multiclass', 3), V('Softmax', 12),
      V('Neural Network with Softmax output', 7), V('Improved implementation of softmax', 9), V('Classification with multiple outputs (Optional)', 4),
      L('Softmax', 60), L('Multiclass', 15), Q('Multiclass classification'), V('Advanced Optimization', 6), V('Additional Layer Types', 9),
      Q('Additional neural network concepts'), V('What is a derivative? (Optional)', 23), V('Computation graph (Optional)', 19), V('Larger neural network example (Optional)', 10),
      L('Optional Lab: Derivatives', 30), L('Optional Lab: Back propagation', 30), Q('Back propagation'), G('Practice Lab: Neural Networks for Multiclass classification', 180),
    ],
  },
  {
    title: 'Advice for applying machine learning',
    items: [
      V('Deciding what to try next', 4), V('Evaluating a model', 10), V('Model selection and training/cross validation/test sets', 14), L('Optional Lab: Model Evaluation and Selection', 30),
      Q('Advice for applying machine learning'), V('Diagnosing bias and variance', 11), V('Regularization and bias/variance', 10), V('Establishing a baseline level of performance', 9),
      V('Learning curves', 12), V('Deciding what to try next revisited', 9), V('Bias/variance and neural networks', 11), L('Optional Lab: Diagnosing Bias and Variance', 30),
      Q('Bias and variance'), V('Iterative loop of ML development', 8), V('Error analysis', 8), V('Adding data', 14), V('Transfer learning: using data from a different task', 12),
      V('Full cycle of a machine learning project', 9), V('Fairness, bias, and ethics', 10), V('Error metrics for skewed datasets', 12), V('Trading off precision and recall', 12),
      G('Practice Lab: Advice for Applying Machine Learning', 180),
    ],
  },
  {
    title: 'Decision trees',
    items: [
      V('Decision tree model', 7), V('Learning Process', 11), Q('Decision trees'), V('Measuring purity', 8), V('Choosing a split: Information Gain', 12), V('Putting it together', 9),
      V('Using one-hot encoding of categorical features', 5), V('Continuous valued features', 7), V('Regression Trees (optional)', 10), L('Optional Lab: Decision Trees', 30),
      Q('Decision tree learning'), V('Using multiple decision trees', 4), V('Sampling with replacement', 4), V('Random forest algorithm', 6), V('XGBoost', 7), V('When to use decision trees', 6),
      L('Optional Lab: Tree Ensembles', 30), G('Practice Lab: Decision Trees', 180), V('Andrew Ng and Chris Manning on Natural Language Processing', 47), R('Reminder about end of access to Lab Notebooks', 2), R('Acknowledgements', 2),
    ],
  },
]

const slugOf = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
/** 每一项的编号：周 + 序号（w2i05） */
export const itemId = (week: number, i: number) => `w${week}i${String(i + 1).padStart(2, '0')}`
export function findItem(title: string, week?: number): { id: string; type: K; url: string; week: number } {
  for (const [wi, w] of WEEKS.entries()) {
    if (week && week !== wi + 1) continue
    const i = w.items.findIndex(([, t]) => t === title)
    if (i >= 0) {
      const [type] = w.items[i]!
      const id = itemId(wi + 1, i)
      return { id, type, week: wi + 1, url: `${ORIGIN}/learn/${SLUG}/${type}/${id}/${slugOf(title)}` }
    }
  }
  throw new Error(`没有这一项：${title}`)
}

function materials() {
  const mods = WEEKS.map((w, wi) => ({ id: `m${wi + 1}`, name: w.title, slug: slugOf(w.title), lessonIds: [`l${wi + 1}`] }))
  const lessons = WEEKS.map((w, wi) => ({ id: `l${wi + 1}`, name: w.title, itemIds: w.items.map((_, i) => itemId(wi + 1, i)) }))
  const items = WEEKS.flatMap((w, wi) =>
    w.items.map(([type, name, min], i) => ({ id: itemId(wi + 1, i), slug: slugOf(name), name, timeCommitment: min * 60_000, contentSummary: { typeName: type, ...(type === 'lecture' ? { definition: { duration: min * 60_000 } } : {}) } })),
  )
  return { elements: [{ id: COURSE_ID, moduleIds: mods.map((m) => m.id) }], linked: { 'onDemandCourseMaterialModules.v1': mods, 'onDemandCourseMaterialLessons.v1': lessons, 'onDemandCourseMaterialItems.v2': items } }
}

const titleOf = (id: string) => {
  const m = /^w(\d)i(\d\d)$/.exec(id)
  return m ? WEEKS[Number(m[1]) - 1]?.items[Number(m[2]) - 1]?.[1] : undefined
}

/** 一集的字幕：60 秒里每 7 秒一句。「Why do we need activation functions?」照这一集讲的写（编的，不是课程原话），别的按名字编几句 */
export function cuesFor(title: string): string[] {
  if (title === 'Why do we need activation functions?')
    return [
      "Let's look at why neural networks need an activation function at all.",
      'If every neuron used a linear activation function, the big network is no different from linear regression.',
      'Take one hidden unit: a1 equals w1 times x plus b1, because g of z equals z.',
      'Then a2 equals w2 times a1 plus b2, which simplifies to w times x plus b.',
      'A linear function of a linear function is itself a linear function.',
      'With a logistic output layer, the whole model is just logistic regression.',
      'So a common rule of thumb: do not use the linear activation function in the hidden layer.',
      'Using ReLU in the hidden layer should do just fine.',
    ]
  return [
    `In this video we look at ${title}.`,
    `We start from the neural network we built for demand prediction.`,
    `Each hidden layer applies an activation function to its inputs.`,
    `The matrix of weights maps one vector to the next.`,
    `For classification the output layer often uses sigmoid or softmax.`,
    `The loss tells us how far the prediction is from the label.`,
    `Training adjusts the weights to make the loss smaller.`,
    `In the next video we will build on ${title}.`,
  ]
}

const vtt = (lines: string[]) => {
  const ts = (s: number) => `00:00:${String(Math.floor(s)).padStart(2, '0')}.${String(Math.round((s % 1) * 1000)).padStart(3, '0')}`
  return `WEBVTT\n\n${lines.map((l, i) => `${ts(i * 7 + 1)} --> ${ts(i * 7 + 7.5)}\n${l}`).join('\n\n')}\n`
}

const PAGE_CSS = `body{margin:0;font:14px/1.55 -apple-system,"PingFang SC",sans-serif;color:#1c1f23;background:#fff}
.top{height:56px;display:flex;align-items:center;gap:12px;padding:0 24px;border-bottom:1px solid #e6e8eb}.top b{font-size:16px}.top .lg{width:22px;height:22px;border-radius:5px;background:#2f6fde}.top .sp{flex:1}.top a{color:#2f6fde;text-decoration:none;font-size:13px}
.lc{display:grid;grid-template-columns:260px minmax(0,1fr);min-height:calc(100vh - 57px)}
.side{border-right:1px solid #e6e8eb;padding:16px 0;background:#fafbfc}.side a{display:block;padding:7px 20px;color:#1c1f23;text-decoration:none;font-size:13px}.side a.on{background:#e3ecf9;font-weight:600}
.main{padding:22px 32px 80px;min-width:0}.crumb{font-size:13px;color:#5b626b}h1{font-size:24px;margin:4px 0 6px}.meta{font-size:13px;color:#8a9099;margin-bottom:16px}
h2{font-size:17px;margin:20px 0 2px}.wk p{margin:0 0 8px;font-size:13px;color:#5b626b}
.row{display:flex;gap:10px;padding:9px 12px;border:1px solid #e6e8eb;border-radius:8px;margin:0 0 6px;color:#1c1f23;text-decoration:none}.row span{flex:1}.row i{font-style:normal;font-size:12px;color:#8a9099}
video{width:100%;border-radius:10px;background:#101418;display:block}.tr p{margin:0 0 6px}.tr b{font-weight:400;color:#8a9099;margin-right:8px}
@media (max-width:760px){.lc{grid-template-columns:1fr}.side{display:none}.main{padding:18px 16px}}`

const shell = (title: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>${PAGE_CSS}</style></head><body><div class="top"><i class="lg"></i><b>Open Course</b><span class="sp"></span><a href="#">My Courses</a><a href="#">Catalog</a></div>${body}</body></html>`

function weekPage(n: number) {
  const w = WEEKS[n - 1]!
  const cnt = (k: K) => w.items.filter(([t]) => t === k).length
  return shell(
    `${COURSE_NAME} · Week ${n}`,
    `<div class="lc"><nav class="side">${WEEKS.map((x, i) => `<a class="${i + 1 === n ? 'on' : ''}" href="/learn/${SLUG}/home/week/${i + 1}">Week ${i + 1} · ${x.title}</a>`).join('')}</nav>
    <div class="main"><div class="crumb">Machine Learning Specialization · Course 2</div><h1>${COURSE_NAME}</h1><div class="meta">4 weeks · 63 videos · 3 readings · 16 labs</div>
    <div class="wk"><h2>Week ${n} · ${w.title}</h2><p>${cnt('lecture')} videos · ${cnt('ungradedLab') + cnt('gradedLab')} labs · ${cnt('exam')} quizzes</p>
    ${w.items.map(([type, name, min], i) => `<a class="row" href="/learn/${SLUG}/${type}/${itemId(n, i)}/${slugOf(name)}"><span>${name}</span><i>${type === 'lecture' ? `${min} min` : type === 'supplement' ? 'Reading' : type === 'exam' ? 'Quiz' : 'Lab'}</i></a>`).join('')}</div></div></div>`,
  )
}

function itemPage(type: string, id: string) {
  const title = titleOf(id) ?? id
  const week = Number(id[1])
  const side = WEEKS[week - 1]!.items.map(([t, name], i) => `<a class="${itemId(week, i) === id ? 'on' : ''}" href="/learn/${SLUG}/${t}/${itemId(week, i)}/${slugOf(name)}">${name}</a>`).join('')
  let main = `<div class="crumb">${COURSE_NAME} · Week ${week}</div><h1>${title}</h1>`
  if (type === 'lecture') main += `<video src="/media/slides.webm" muted playsinline preload="auto"><track kind="subtitles" srclang="en" label="English" src="/track/${id}.vtt" default></video><div class="tr"><h2>Transcript</h2>${cuesFor(title).map((l, i) => `<p><b>0:${String(i * 7 + 1).padStart(2, '0')}</b>${l}</p>`).join('')}</div>`
  else if (type === 'supplement') main += `<div data-e2e="reading">${READING}</div>`
  else main += `<p class="meta">Jupyter Notebook · ${type === 'gradedLab' ? 'Graded' : 'Ungraded'} lab</p><p><a href="/nb/${id}.ipynb">Download ${slugOf(title)}.ipynb</a></p>`
  return shell(title, `<div class="lc"><nav class="side">${side}</nav><div class="main">${main}</div></div>`)
}

const READING = `<h2>Welcome to the forum</h2><p>The forum is where you ask questions about the labs, the videos and the quizzes.</p><h2>How to ask</h2><p>Search first, then post in the week's category with the lab name and the error message.</p>`

/** 1×1 的红点 PNG（Notebook 里运行出来的图） */
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg=='

export function notebook(title: string) {
  return {
    nbformat: 4,
    nbformat_minor: 5,
    metadata: { kernelspec: { name: 'python3' } },
    cells: [
      { cell_type: 'markdown', source: [`# ${title}\n`, 'In this lab you will explore the ReLU activation function.'] },
      { cell_type: 'markdown', source: ['## 1 - Packages\n', 'Import numpy and tensorflow.'] },
      { cell_type: 'code', source: ['import numpy as np\n', 'import tensorflow as tf\n', 'from tensorflow.keras.layers import Dense'], outputs: [] },
      { cell_type: 'markdown', source: ['## 2 - ReLU vs linear\n', 'Compare a linear activation with ReLU on the same input.'] },
      { cell_type: 'code', source: ['model = tf.keras.Sequential([\n', "    Dense(3, activation='relu'),\n", "    Dense(1, activation='linear')\n", '])\n', "model.compile(loss='mse')"], outputs: [{ output_type: 'display_data', data: { 'image/png': PNG, 'text/plain': '<Figure>' } }] },
      { cell_type: 'markdown', source: ['## 3 - Try it\n', 'Change the number of units and run again.'] },
      { cell_type: 'code', source: ['units = 5\n', "layer = Dense(units, activation='relu')"], outputs: [] },
    ],
  }
}

export async function startFakeCoursera(): Promise<{ server: Server; base: string; requests: string[] }> {
  const video = readFileSync(join(__dirname, 'course-slides.webm'))
  const requests: string[] = []
  const server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x')
    requests.push(u.pathname + u.search)
    const json = (o: unknown) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(o))
    const html = (s: string) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(s)
    if (u.pathname.startsWith('/api/onDemandCourseMaterials.v2')) return u.searchParams.get('slug') === SLUG ? json(materials()) : json({ elements: [] })
    if (u.pathname.startsWith('/api/onDemandCourses.v1')) return json({ elements: [{ id: COURSE_ID, name: COURSE_NAME }] })
    let m = /^\/api\/onDemandLectureVideos\.v1\/[^~]+~(\w+)/.exec(u.pathname)
    if (m) return json({ linked: { 'onDemandVideos.v1': [{ subtitlesVtt: { en: `/vtt/${m[1]}.vtt` } }] } })
    // /track/：网页里 <video> 挂的字幕（视频插件读这一份）；/vtt/：接口给的（课程笔记先问接口）
    m = /^\/(?:vtt|track)\/(\w+)\.vtt$/.exec(u.pathname)
    if (m) return res.writeHead(200, { 'content-type': 'text/vtt' }).end(vtt(cuesFor(titleOf(m[1]!) ?? '')))
    m = /^\/api\/onDemandSupplements\.v1\/[^~]+~(\w+)/.exec(u.pathname)
    if (m) return json({ linked: { 'openCourseAssets.v1': [{ definition: { renderableHtmlWithMetadata: { renderableHtml: READING } } }] } })
    m = /^\/nb\/(\w+)\.ipynb$/.exec(u.pathname)
    if (m) return json(notebook(titleOf(m[1]!) ?? 'Lab'))
    if (u.pathname === '/media/slides.webm') {
      const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '')
      if (range) {
        const start = Number(range[1])
        const end = range[2] ? Number(range[2]) : video.length - 1
        res.writeHead(206, { 'content-type': 'video/webm', 'content-range': `bytes ${start}-${end}/${video.length}`, 'accept-ranges': 'bytes', 'content-length': end - start + 1 })
        return res.end(video.subarray(start, end + 1))
      }
      return res.writeHead(200, { 'content-type': 'video/webm', 'accept-ranges': 'bytes', 'content-length': video.length }).end(video)
    }
    m = /^\/learn\/[\w-]+\/home\/week\/(\d)/.exec(u.pathname)
    if (m) return html(weekPage(Number(m[1])))
    m = /^\/learn\/[\w-]+\/(lecture|supplement|ungradedLab|gradedLab|exam)\/(\w+)/.exec(u.pathname)
    if (m) return html(itemPage(m[1]!, m[2]!))
    if (u.pathname === '/blog/not-a-course') return html(shell('Study tips', '<div class="main"><h1>Study tips</h1><p>Not a course page.</p></div>'))
    res.writeHead(404).end()
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  return { server, base: `http://127.0.0.1:${(server.address() as { port: number }).port}`, requests }
}

/** 软件里网页栏那个登录分区的 https://learn.example 交给本机假网站（后台生成的窗口也在这个分区） */
export async function routeCoursera(app: ElectronApplication, base: string) {
  await app.evaluate(({ net, session }, b) => {
    session.fromPartition('persist:web').protocol.handle('https', (req) => {
      const u = new URL(req.url)
      if (u.hostname !== 'learn.example') return new Response('', { status: 404 })
      return net.fetch(b + u.pathname + u.search, { method: req.method, headers: req.headers, bypassCustomProtocolHandlers: true })
    })
  }, base)
}
