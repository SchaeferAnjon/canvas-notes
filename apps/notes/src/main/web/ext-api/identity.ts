/**
 * chrome.identity（developer.chrome.com/docs/extensions/reference/api/identity）：
 * - launchWebAuthFlow：开一个登录小窗（内置浏览器同一个分区，网页里登录过的这里也认），网页跳到 https://<插件 id>.chromiumapp.org/… 时
 *   把那个网址交给插件、关小窗。interactive 为 false 时小窗不露面，载完 timeoutMsForNonInteractive（默认 1 秒）还没跳就报「要用户操作」。
 *   测试模式小窗永远不上屏。去 Google 登录页时整页换成如实的 UA（web/identity.ts 的 followIdentity，和右栏网页同一套）。
 * - getAuthToken：Chrome 用登录在 Chrome 里的 Google 账号拿令牌；内置浏览器没有「登录到浏览器的账号」，这里照 manifest 的 oauth2（client_id、scopes）
 *   走 Google 网页授权（response_type=token，跳回 chromiumapp.org），拿到的令牌按插件和权限范围记在内存里。Google 认不认这个 client_id
 *   用在这个跳回地址上，看 Google（Chrome 插件那种 client_id 多半只认 Chrome 自己的流程）；不认时照 Google 回的原话报错。
 * - getProfileUserInfo：没有登录到浏览器的账号，回空（Chrome 没登录时也是）；getAccounts 回空；onSignInChanged 不会发。
 */
import { BrowserWindow, type Session } from 'electron'
import { E2E } from '../../test-mode'
import { followIdentity } from '../identity'
import type { Register } from './index'

export const ERR = {
  interaction: 'User interaction required.',
  cancelled: 'The user did not approve access.',
  loadFailed: 'Authorization page could not be loaded.',
  notSignedIn: 'The user is not signed in.',
  noOAuth: 'Invalid OAuth2 Client ID.',
} as const

export const redirectBase = (extId: string) => `https://${extId}.chromiumapp.org/`

/** Google 网页授权地址（getAuthToken 用）。纯函数 */
export function googleAuthUrl(extId: string, clientId: string, scopes: string[]): string {
  const q = new URLSearchParams({ client_id: clientId, response_type: 'token', redirect_uri: redirectBase(extId), scope: scopes.join(' '), include_granted_scopes: 'true' })
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`
}

/** 跳回地址里的令牌（#access_token=…&scope=…）；Google 拒了是 error=… */
export function tokenFrom(url: string): { token: string; scopes: string[] } | { error: string } {
  const h = new URLSearchParams(new URL(url).hash.replace(/^#/, '') || new URL(url).search.replace(/^\?/, ''))
  const token = h.get('access_token')
  if (token) return { token, scopes: (h.get('scope') ?? '').split(/\s+/).filter(Boolean) }
  return { error: h.get('error') ?? 'no access_token' }
}

export class IdentityApi {
  /** 插件 id → 权限范围（排好序连起来）→ 令牌 */
  private tokens = new Map<string, Map<string, string>>()

  constructor(
    private ses: Session,
    private manifestOf: (extId: string) => { oauth2?: { client_id?: unknown; scopes?: unknown } } | undefined,
  ) {}

  register(handle: Register) {
    handle('identity.launchWebAuthFlow', ({ extId }, details) => {
      const d = (details ?? {}) as { url?: unknown; interactive?: unknown; timeoutMsForNonInteractive?: unknown }
      if (typeof d.url !== 'string' || !/^https?:\/\//.test(d.url)) throw new Error('Invalid URL')
      return this.flow(extId, d.url, d.interactive === true, typeof d.timeoutMsForNonInteractive === 'number' ? d.timeoutMsForNonInteractive : 1000)
    })
    handle('identity.getAuthToken', async ({ extId }, details) => {
      const d = (details ?? {}) as { interactive?: unknown; scopes?: unknown }
      const o = this.manifestOf(extId)?.oauth2
      const scopes = (Array.isArray(d.scopes) ? d.scopes : Array.isArray(o?.scopes) ? o.scopes : []).filter((s): s is string => typeof s === 'string')
      const key = [...scopes].sort().join(' ')
      const cached = this.tokens.get(extId)?.get(key)
      if (cached) return { token: cached, grantedScopes: scopes }
      if (typeof o?.client_id !== 'string') throw new Error(ERR.noOAuth)
      if (d.interactive !== true) throw new Error(ERR.notSignedIn)
      const back = tokenFrom(await this.flow(extId, googleAuthUrl(extId, o.client_id, scopes), true, 0))
      if ('error' in back) throw new Error(`OAuth2 request failed: ${back.error}`)
      const mine = this.tokens.get(extId) ?? new Map<string, string>()
      mine.set(key, back.token)
      this.tokens.set(extId, mine)
      return { token: back.token, grantedScopes: back.scopes.length ? back.scopes : scopes }
    })
    handle('identity.removeCachedAuthToken', ({ extId }, details) => {
      const token = (details as { token?: unknown } | undefined)?.token
      const mine = this.tokens.get(extId)
      for (const [k, v] of mine ?? []) if (v === token) mine!.delete(k)
    })
    handle('identity.clearAllCachedAuthTokens', ({ extId }) => void this.tokens.delete(extId))
    handle('identity.getProfileUserInfo', () => ({ email: '', id: '' }))
    handle('identity.getAccounts', () => [])
  }

  /** 开登录小窗，等网页跳到 chromiumapp.org */
  private flow(extId: string, url: string, interactive: boolean, timeout: number): Promise<string> {
    const back = redirectBase(extId)
    return new Promise((resolve, reject) => {
      const win = new BrowserWindow({ show: false, width: 520, height: 680, title: '登录', webPreferences: { session: this.ses } })
      const wc = win.webContents
      let settled = false
      let timer: NodeJS.Timeout | undefined
      const finish = (f: () => void) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        f()
        if (!win.isDestroyed()) win.destroy()
      }
      followIdentity(wc)
      const catchBack = (e: { preventDefault(): void }, to: string) => {
        if (!to.startsWith(back)) return
        e.preventDefault()
        finish(() => resolve(to))
      }
      wc.on('will-redirect', (e, to) => catchBack(e, to))
      wc.on('will-navigate', (e, to) => catchBack(e, to))
      wc.setWindowOpenHandler(() => ({ action: 'deny' }))
      wc.on('did-fail-load', (_e, code, _desc, failedUrl, isMain) => {
        if (isMain && code !== -3 && !failedUrl.startsWith(back)) finish(() => reject(new Error(ERR.loadFailed)))
      })
      wc.on('did-finish-load', () => {
        if (interactive) {
          // 要用户操作：小窗露面（测试模式不上屏）
          if (!E2E && !win.isVisible()) win.show()
          return
        }
        clearTimeout(timer)
        timer = setTimeout(() => finish(() => reject(new Error(ERR.interaction))), Math.max(0, timeout))
      })
      win.on('closed', () => finish(() => reject(new Error(ERR.cancelled))))
      void win.loadURL(url).catch(() => undefined)
    })
  }

  forget(extId: string) {
    this.tokens.delete(extId)
  }
}
