/**
 * canvas-today 的入口：画布笔记、画布今日打包时各带一份（out/main/canvas-today.js，Resources/bin/canvas-today 用包里的 Electron 当 Node 跑它）。
 * 版本读同一个包里的 package.json。打完字按退出码退出（排着的提交重试、计时器不拖住进程）。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runCli } from './cli'
import { defaultClientEnv } from './today-client'

// 开发时是 apps/<软件>/package.json，装好的软件里是 app.asar/package.json
const version = (JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8')) as { version: string }).version
const bundle = /^(.*?\.app)\/Contents\/Resources\//.exec(__dirname)?.[1] ?? null

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const c of process.stdin) chunks.push(c as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

void runCli(process.argv.slice(2), defaultClientEnv(version, bundle), readStdin).then(
  ({ text, code }) => {
    process.stdout.write(text + '\n', () => process.exit(code))
  },
  (e: unknown) => {
    process.stderr.write(String((e as Error)?.stack ?? e) + '\n', () => process.exit(1))
  },
)
