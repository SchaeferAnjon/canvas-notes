// 假的 claude（claude -p --input-format stream-json）：测「让 AI 看照片」的接法，不联网。
// 一行一条用户消息：先来的是软件垫的那一句（@cn/ai-engines 的 claude-prime.ts，task-42rth），照真的答 OK；
// 再来的那条回一行 result：里面写着收到了什么（图的类型、大小、话的开头），还有之前垫过几句
import { answerPrime, fromBase, isPrime } from '../../../../packages/ai-engines/test/fixtures/fake-prime.mjs'

const argv = process.argv.slice(2)
const out = (m) => process.stdout.write(JSON.stringify(m) + '\n')
let buf = ''
let primed = 0
process.stdin.setEncoding('utf8')
out({ type: 'system', subtype: 'init', session_id: 'v' })
process.stdin.on('data', (d) => {
  buf += d
  let nl
  while ((nl = buf.indexOf('\n')) !== -1) {
    const line = buf.slice(0, nl).trim()
    buf = buf.slice(nl + 1)
    if (!line) continue
    const msg = JSON.parse(line)
    if (isPrime(msg.message.content)) {
      primed++
      answerPrime(out, 'v')
      continue
    }
    if (process.env.FAKE_VISION_HANG) return setInterval(() => undefined, 1000)
    // 边出边给字（FAKE_VISION_STREAM 是要吐的几段，用 | 分开）：result 里是命令行拼的原样整段
    if (process.env.FAKE_VISION_STREAM) {
      const parts = process.env.FAKE_VISION_STREAM.split('|')
      out({ type: 'stream_event', session_id: 'v', event: { type: 'message_start' } })
      out({ type: 'stream_event', session_id: 'v', event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } })
      for (const t of parts) out({ type: 'stream_event', session_id: 'v', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: t } } })
      out({ type: 'stream_event', session_id: 'v', event: { type: 'message_stop' } })
      out({ type: 'result', subtype: 'success', is_error: false, session_id: 'v', result: parts.join('') })
      continue
    }
    const i = argv.indexOf('--input-format')
    const [img, text] = msg.message.content
    out({
      type: 'result',
      subtype: 'success',
      is_error: false,
      session_id: 'v',
      result: JSON.stringify({
        inputFormat: argv[i + 1],
        tools: argv[argv.indexOf('--tools') + 1],
        role: msg.message.role,
        image: img.type,
        mime: img.source.media_type,
        bytes: Buffer.from(img.source.data, 'base64').length,
        prompt: text.text.slice(0, 12),
        primed,
        forked: fromBase(argv),
      }),
    })
  }
})
