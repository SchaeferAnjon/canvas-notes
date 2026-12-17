// Intel 包靠 Rosetta 转译跑时才让 V8 少编机器码（task-2nyzx）；真 Intel Mac、Apple 芯片包一个开关都不加
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, expect, test, vi } from 'vitest'

const app = vi.hoisted(() => ({ runningUnderARM64Translation: false, commandLine: { getSwitchValue: vi.fn(() => ''), appendSwitch: vi.fn() } }))
const setFlagsFromString = vi.hoisted(() => vi.fn())
vi.mock('electron', () => ({ app }))
vi.mock('node:v8', () => ({ setFlagsFromString }))

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
})

test('转译跑：主进程当场改，界面进程从 js-flags 拿，命令行上原有的照留', async () => {
  app.runningUnderARM64Translation = true
  app.commandLine.getSwitchValue.mockReturnValue('--expose-gc')
  const { ROSETTA_V8_FLAGS } = await import('../src/main/rosetta')
  expect(setFlagsFromString.mock.calls.map((c) => c[0])).toEqual(ROSETTA_V8_FLAGS)
  expect(app.commandLine.appendSwitch).toHaveBeenCalledExactlyOnceWith('js-flags', ['--expose-gc', ...ROSETTA_V8_FLAGS].join(' '))
})

test('不是转译跑：什么都不加', async () => {
  app.runningUnderARM64Translation = false
  await import('../src/main/rosetta')
  expect(setFlagsFromString).not.toHaveBeenCalled()
  expect(app.commandLine.appendSwitch).not.toHaveBeenCalled()
})

test('主进程紧跟着测试模式就载入它（要在 app ready 之前、别的模块编起来之前）', () => {
  const imports = [...readFileSync(join(__dirname, '../src/main/index.ts'), 'utf8').matchAll(/^import .*?'([^']+)'$/gm)].map((m) => m[1])
  expect(imports.slice(0, 2)).toEqual(['./test-mode', './rosetta'])
})
