/**
 * 测试模式的「现在」（task-d5lwr，见 main/test-mode.ts）：窗口带了 --cn-now-skew=<差值> 才换，
 * 页面自己的环境（界面的代码都在那里跑）和预加载这一边都换成同一个差值的钟。主窗口的预加载最先载入它。
 * 速记小窗不载：沙盒里的预加载只能是一个文件，两个入口共用一个模块打包时会拆出单独的文件，载不进来；小窗的时间都是主进程记的。
 */
import { contextBridge } from 'electron'
import { skewClock } from '../shared/test-clock'

const arg = process.argv.find((a) => a.startsWith('--cn-now-skew='))
if (arg) {
  const skew = Number(arg.slice('--cn-now-skew='.length))
  contextBridge.executeInMainWorld({ func: skewClock, args: [skew] })
  skewClock(skew)
}
