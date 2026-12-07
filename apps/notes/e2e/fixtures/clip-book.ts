/**
 * 剪藏的几种剪法共用的本机假网页（clip-rule、clip-redesign-ways）：一本「小书」的一页，两节四段、一张图（/flow.png）。
 */
import { createServer, type Server } from 'node:http'
import { solidPng } from './png'

export const BOOK_P = [
  '数据预处理的第一步是把原始数据读进来，常见的格式是逗号分隔的表格文件，每一行是一条记录。',
  '读进来以后先看有没有缺失值，缺失值可以用均值填补，也可以直接删掉那一行，看数据多少再定。',
  '接着把类别变量换成独热编码，这样每一类都成了一列零或一，模型才认得出来。',
  '最后把整张表换成张量，交给后面的模型去训练，这一步要注意数据类型是不是浮点数。',
]
export const BOOK_PNG = solidPng(120, 80, [40, 160, 120])

/** 起网页：{base}/book 是那一页 */
export async function startBook(): Promise<{ server: Server; base: string }> {
  const server = createServer((req, res) => {
    if (req.url === '/flow.png') {
      res.setHeader('content-type', 'image/png')
      return res.end(BOOK_PNG)
    }
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end(`<!doctype html><html><head><meta charset="utf-8"><title>1.1 数据预处理 · 小书</title></head>
      <body style="font:15px sans-serif;padding:12px;max-width:640px"><article>
      <h1>1.1 数据预处理</h1>
      <h2>1.1.1 读数据</h2>
      <p id="p1">${BOOK_P[0]}</p>
      <p id="p2">${BOOK_P[1]}</p>
      <figure><img id="img" src="/flow.png" alt="flow" width="120" height="80" style="display:block"><figcaption>图1.1 数据预处理的流程</figcaption></figure>
      <h2>1.1.2 换成张量</h2>
      <p id="p3">${BOOK_P[2]}</p>
      <p id="p4">${BOOK_P[3]}</p>
      <p>${'这一节讲的都是动手之前的准备工作。'.repeat(12)}</p>
      </article></body></html>`)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  return { server, base: `http://127.0.0.1:${(server.address() as { port: number }).port}` }
}
