/**
 * 插件自己的密钥（task-ubzwo B 线）：照 VS Code 的 context.secrets，插件存自己要的 API Key（翻译的 DeepSeek、智谱）。
 * 加密存在插件自己的文件夹（keys.json），加密钥匙在这台 Mac 的钥匙串里；测试模式只放内存，不碰真的钥匙串。
 * 只在主进程里：界面只拿得到「有没有、最后 4 位」，真要用时才解密。
 */
// 下面补充的模块要在类型检查里（别的软件只引了这个包的一部分时也认得出补充的那几样）
import type {} from './main'
export interface SecretsApi {
  has(id: string): boolean
  get(id: string): string | undefined
  /** 最后 4 位（界面上「sk-••••a3f9」） */
  tail(id: string): string | undefined
  /** 存一把 Key：粘贴进来的去掉空白和引号，太短、带空格的不收（抛一句人话） */
  set(id: string, raw: unknown): void
  delete(id: string): void
}

declare module './main' {
  interface MainContext<S> {
    secrets: SecretsApi
  }
}
