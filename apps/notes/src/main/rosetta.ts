/**
 * Intel 包在 Apple 芯片的 Mac 上靠 Rosetta 转译跑时，只让 V8 编真正一直在跑的代码（task-2nyzx）。
 * V8 现编的 x64 机器码，Rosetta 要当场再译一遍，V8 一改又得重译：开软件时界面进程满占一个核五十秒，
 * 取样里主线程 96% 的时间在 Rosetta 自己身上。关掉前两级快编、把高级编译的门槛从 3000 次调用提到 10 万次以后，
 * 到能打字从六十多秒降到 10 秒以内。三级全关也一样快，但长文里每个键要 135 毫秒（留着高级编译是 40 毫秒），所以留着。
 * 真 Intel Mac 和 Apple 芯片包不是转译跑的，一个都不加。下次更新时 electron-updater 会换成 Apple 芯片包。
 */
import { app } from 'electron'
import { setFlagsFromString } from 'node:v8'

export const ROSETTA_V8_FLAGS = ['--no-sparkplug', '--no-maglev', '--invocation-count-for-turbofan=100000']

if (app.runningUnderARM64Translation) {
  // 主进程自己的 V8 已经起来了，当场改；界面和网页的进程从 js-flags 拿（要在 app ready 之前）
  for (const f of ROSETTA_V8_FLAGS) setFlagsFromString(f)
  app.commandLine.appendSwitch('js-flags', [app.commandLine.getSwitchValue('js-flags'), ...ROSETTA_V8_FLAGS].filter(Boolean).join(' '))
}
