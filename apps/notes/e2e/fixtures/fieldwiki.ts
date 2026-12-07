/**
 * 剪藏去处重新设计的动图素材（设计页 206）：一个虚构的百科网站 fieldwiki.org 和一个虚构的样本库，不露任何人的真实数据。
 * 网站在本机起，软件用 --proxy-server 指过来，地址栏照样写 fieldwiki.org。正文是自己写的英文。
 */
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

export const SITE = 'http://fieldwiki.org'
export const PAGE = `${SITE}/wiki/Spacing_effect`
export const PAGE_TITLE = 'Spacing effect - Fieldwiki'

export const PARAS: Record<string, string> = {
  p1: 'The spacing effect is the finding that people remember material better when study sessions are spread out over time rather than packed into a single long session.',
  p2: 'In a typical experiment, two groups read the same list of words for the same total time. One group studies in one sitting; the other studies in three short sittings a day apart. A week later the spaced group recalls almost twice as many words.',
  p3: 'One explanation is that each new session forces the learner to retrieve what was partly forgotten, and the effort of retrieval strengthens the memory more than easy rereading does.',
  p4: 'Flashcard programs use the effect directly: a card answered correctly comes back after a longer gap, and a card answered wrongly comes back soon.',
  p5: 'The effect has been found for vocabulary, motor skills, mathematics and even for advertising slogans, which suggests it reflects a general property of memory.',
}

const article = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${PAGE_TITLE}</title>
<style>
body{margin:0;font:16px/1.65 -apple-system,"Helvetica Neue",sans-serif;color:#202122;background:#fff}
header{display:flex;align-items:center;gap:10px;padding:12px 28px;border-bottom:1px solid #e4e6ea}
header b{font:600 17px Georgia,serif;letter-spacing:.02em}header span{color:#72777d;font-size:13px}
main{max-width:720px;padding:18px 28px 80px}
h1{font:400 30px/1.3 Georgia,"Times New Roman",serif;margin:8px 0 4px;border-bottom:1px solid #c8ccd1;padding-bottom:6px}
.from{color:#54595d;font-size:13px;margin-bottom:14px}
h2{font:400 22px Georgia,serif;margin:26px 0 6px;border-bottom:1px solid #e4e6ea;padding-bottom:4px}
p{margin:0 0 14px}a{color:#3366cc;text-decoration:none}
.box{width:260px;margin:0 0 16px;border:1px solid #c8ccd1;background:#f8f9fa;font-size:13px;padding:10px}
.box .ill{height:110px;border-radius:4px;background:linear-gradient(135deg,#dbe7f7,#f3e6d8);margin-bottom:8px;display:flex;align-items:flex-end;justify-content:space-around;padding:8px}
.box .ill i{display:block;width:16px;background:#5b7fb8;border-radius:2px 2px 0 0}
</style></head><body>
<header><b>Fieldwiki</b><span>the field notes encyclopedia</span></header>
<main>
<h1>Spacing effect</h1>
<div class="from">From Fieldwiki, the field notes encyclopedia</div>
<div class="box"><div class="ill"><i style="height:30%"></i><i style="height:52%"></i><i style="height:70%"></i><i style="height:86%"></i></div>Recall after one week rises as the same study time is spread over more sessions.</div>
<p id="p1">${PARAS.p1}</p>
<h2>Experiments</h2>
<p id="p2">${PARAS.p2}</p>
<p id="p3">${PARAS.p3}</p>
<h2>Applications</h2>
<p id="p4">${PARAS.p4}</p>
<p id="p5">${PARAS.p5}</p>
</main></body></html>`

/** 起一个本机的代理兼网站：软件开 --proxy-server=http://127.0.0.1:<port>，请求 fieldwiki.org 的都由它答 */
export async function startFieldwiki(): Promise<{ server: Server; proxy: string; close(): Promise<void> }> {
  const server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://fieldwiki.org')
    if (u.hostname === 'fieldwiki.org' && u.pathname.startsWith('/wiki/')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      return res.end(article)
    }
    if (u.hostname === 'fieldwiki.org' && u.pathname === '/favicon.ico') {
      res.writeHead(204)
      return res.end()
    }
    res.writeHead(404, { 'content-type': 'text/plain' })
    res.end('not here')
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as AddressInfo).port
  return { server, proxy: `http://127.0.0.1:${port}`, close: () => new Promise<void>((r) => server.close(() => r())) }
}

/** 虚构的样本库：一个学认知心理学的学生，读学习方法、记课堂笔记 */
export const VAULT: Record<string, string> = {
  '收件箱/周末要买的东西.md': '# 周末要买的东西\n\n- [ ] 绿茶\n- [ ] 索引卡片两包\n',
  '收件箱/单词卡做进白板的想法.md': '# 单词卡做进白板的想法\n\n每张卡片正面一个词，背面一句例句。\n',
  '课程/认知心理学/第 3 讲 记忆的三个阶段.md':
    '# 第 3 讲 记忆的三个阶段\n\n编码、储存、提取。老师说考试最爱考「提取」。\n\n## 课上记的\n\n- 工作记忆一次大约能装四样东西\n- 复述能让东西留得更久\n\n',
  '课程/认知心理学/第 4 讲 遗忘曲线.md': '# 第 4 讲 遗忘曲线\n\n学完一天后忘得最快，之后越来越慢。\n',
  '阅读/学习方法/提取练习.md': '# 提取练习\n\n合上书自己回想，比再读一遍记得牢。\n',
  '阅读/学习方法/读《认知天性》.md': '# 读《认知天性》\n\n第二章讲间隔和穿插。\n',
  '项目/单词卡小程序/需求.md': '# 需求\n\n按间隔安排复习。\n',
  '写作/周记/第 47 周.md': '# 第 47 周\n\n这周把复习表排好了。\n',
}

/** 已经和这个网站配好对的那篇（场景「已配对直接进」；2026-11-27 用户定配对管整个网站） */
export const PAIRED = '阅读/学习方法/间隔效应.md'
export const pairedText = `---\nread-along: ${SITE}/\n---\n# 间隔效应\n\n分几次学比一次学完记得牢。\n\n`
