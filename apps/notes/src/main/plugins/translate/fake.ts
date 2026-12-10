/**
 * 测试用的假回答（CN_AI_FAKE=1 的假命令行、单元测试和端到端测试里的假 OpenAI 兼容服务都用它）：提示第一行是「命令：xxx」。
 * 翻译段落：每段回一行 JSON，「译文：」加原文前 40 个字。
 */
import { readFileSync } from 'node:fs'

export function fakeAnswer(prompt: string): string {
  const cmd = /^命令：(\S+)/.exec(prompt)?.[1]
  if (cmd === '翻译段落') {
    const items = JSON.parse(/^段落：\n([\s\S]*)$/m.exec(prompt)?.[1] ?? '[]') as { id: number; text: string }[]
    // 截交付图（CN_TR_FAKE_MAP=<JSON 文件>）：原文以某句开头的回写好的译文，图上像真翻出来的（task-7g4l8）
    const map = process.env.CN_TR_FAKE_MAP ? (JSON.parse(readFileSync(process.env.CN_TR_FAKE_MAP, 'utf8')) as Record<string, string>) : {}
    return (
      items
        .map((it) => {
          const hit = Object.keys(map).find((k) => it.text.replace(/\s+/g, ' ').trim().startsWith(k))
          if (hit) return JSON.stringify({ id: it.id, text: map[hit] })
          if (it.text === 'eigenvalue') return JSON.stringify({ id: it.id, text: '特征值' })
          return JSON.stringify({ id: it.id, text: `译文：${it.text.slice(0, 40)}` })
        })
        .join('\n') + '\n'
    )
  }
  return '这是测试回答。'
}
