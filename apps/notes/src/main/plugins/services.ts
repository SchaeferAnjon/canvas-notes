/**
 * 主进程里插件登记的服务（@cn/plugin-api 的 services.ts，task-ubzwo B 线「提供一项服务」）：插件在 activate 时 ctx.services.provide，
 * 软件里要用的地方（视频字幕、chrome.canvasNotes.translate）从这里拿，不引插件的代码。
 */
import { type MainServices, ServiceRegistry } from '@cn/plugin-api'

export const mainServices = new ServiceRegistry<MainServices>()

/** 翻译服务（翻译插件登记）；还没登记是 null */
export const translateService = () => mainServices.get('translate')
