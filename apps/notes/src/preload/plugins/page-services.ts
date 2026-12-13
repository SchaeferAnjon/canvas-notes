/**
 * 右栏网页里插件登记的服务（@cn/plugin-api 的 PageServices，task-ubzwo）：插件网页那一半经 PageContext.services 登记，
 * 软件自己的网页脚本（剪藏问翻译要不要带译文、译文卡）从这里拿。单放一个文件：webview-page.ts 只引它，
 * 不经 page-host.ts 牵进框选、译文卡那一串（Feeds 的剪藏对照测试也引 webview-page.ts）。
 */
import { type PageServices, ServiceRegistry } from '@cn/plugin-api/services'
// 翻译插件往网页服务表里加的那一项（类型）：只引了服务表时也认得出
import type {} from '@cn/plugin-api/translate'

export const pageServices = new ServiceRegistry<PageServices>()
