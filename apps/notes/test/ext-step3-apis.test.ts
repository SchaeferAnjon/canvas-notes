/**
 * 丙线第三步里不靠 Electron 的部分：本机程序的消息格式和清单、登录跳回地址、隐私设置里内置浏览器没有的那几样。
 * 真起程序、真开登录小窗的在 e2e/ext-step3-apis.spec.ts。
 */
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { googleAuthUrl, tokenFrom } from '../src/main/web/ext-api/identity'
import { Decoder, encode, findHost, HOST_NAME, hostDirs, MAX_FROM_HOST } from '../src/main/web/ext-api/native-messaging'
import { settingFor } from '../src/main/web/ext-api/privacy'

describe('和电脑上的程序通话', () => {
  it('一条消息：4 字节小端长度 + UTF-8 JSON（长度按字节算，中文三个字节一个字）', () => {
    const b = encode({ t: '黑沙滩' })
    expect(b.readUInt32LE(0)).toBe(Buffer.byteLength('{"t":"黑沙滩"}', 'utf8'))
    expect(new Decoder().push(b)).toEqual([{ t: '黑沙滩' }])
  })
  it('一段里几条、一条分几段都拆得对；太大的报错', () => {
    const d = new Decoder()
    const two = Buffer.concat([encode({ n: 1 }), encode({ n: 2 })])
    expect(d.push(two.subarray(0, 7))).toEqual([])
    expect(d.push(two.subarray(7))).toEqual([{ n: 1 }, { n: 2 }])
    const head = Buffer.alloc(4)
    head.writeUInt32LE(MAX_FROM_HOST + 1, 0)
    expect(() => new Decoder().push(head)).toThrow('message too large')
  })
  it('程序名照 Chrome 的规矩', () => {
    expect(HOST_NAME.test('com.apple.passwordmanager')).toBe(true)
    expect(HOST_NAME.test('Com.Example')).toBe(false)
    expect(HOST_NAME.test('a..b')).toBe(false)
  })
  it('测试模式：没给假 Chrome 资料夹时一个清单都不读，给了只读它下面的；平时先这个用户的、再整台 Mac 的', () => {
    expect(hostDirs({ CN_E2E: '1' })).toEqual([])
    expect(hostDirs({ CN_E2E: '1', CN_CHROME_ROOT: '/x' })).toEqual(['/x/NativeMessagingHosts'])
    expect(hostDirs({ CN_CHROME_ROOT: '/x' })).toEqual(['/x/NativeMessagingHosts', '/Library/Google/Chrome/NativeMessagingHosts'])
  })
  it('清单：type 要是 stdio、path 要是绝对路径、名字要对上，不对的当没找到；前面的文件夹先找', async () => {
    const a = mkdtempSync(join(tmpdir(), 'cn-nmh-a-'))
    const b = mkdtempSync(join(tmpdir(), 'cn-nmh-b-'))
    writeFileSync(join(a, 'com.x.ok.json'), JSON.stringify({ name: 'com.x.ok', type: 'stdio', path: '/bin/cat', allowed_origins: ['chrome-extension://a/'] }))
    writeFileSync(join(b, 'com.x.ok.json'), JSON.stringify({ name: 'com.x.ok', type: 'stdio', path: '/bin/echo', allowed_origins: [] }))
    writeFileSync(join(a, 'com.x.rel.json'), JSON.stringify({ name: 'com.x.rel', type: 'stdio', path: 'cat', allowed_origins: [] }))
    writeFileSync(join(a, 'com.x.other.json'), JSON.stringify({ name: 'com.x.different', type: 'stdio', path: '/bin/cat', allowed_origins: [] }))
    expect((await findHost('com.x.ok', [a, b]))?.path).toBe('/bin/cat')
    expect(await findHost('com.x.rel', [a, b])).toBeNull()
    expect(await findHost('com.x.other', [a, b])).toBeNull()
    expect(await findHost('com.x.none', [a, b])).toBeNull()
  })
})

describe('Google 登录', () => {
  it('getAuthToken 走的 Google 网页授权地址：跳回 chromiumapp.org', () => {
    const u = new URL(googleAuthUrl('abc', 'cid.apps.googleusercontent.com', ['openid', 'email']))
    expect(u.origin + u.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    expect(u.searchParams.get('redirect_uri')).toBe('https://abc.chromiumapp.org/')
    expect(u.searchParams.get('scope')).toBe('openid email')
    expect(u.searchParams.get('response_type')).toBe('token')
  })
  it('跳回地址里的令牌、Google 拒了的原因', () => {
    expect(tokenFrom('https://abc.chromiumapp.org/#access_token=t1&scope=openid%20email')).toEqual({ token: 't1', scopes: ['openid', 'email'] })
    expect(tokenFrom('https://abc.chromiumapp.org/?error=access_denied')).toEqual({ error: 'access_denied' })
  })
})

describe('隐私设置', () => {
  it('内置浏览器没有的功能：如实回 false、插件改不了；有的照插件设的', () => {
    expect(settingFor({}, 'services.passwordSavingEnabled', 'a')).toEqual({ value: false, levelOfControl: 'not_controllable' })
    expect(settingFor({ 'services.passwordSavingEnabled': { by: 'a', value: true } }, 'services.passwordSavingEnabled', 'a')).toEqual({ value: false, levelOfControl: 'not_controllable' })
    expect(settingFor({}, 'websites.doNotTrackEnabled', 'a')).toEqual({ value: false, levelOfControl: 'controllable_by_this_extension' })
    expect(settingFor({ 'websites.doNotTrackEnabled': { by: 'a', value: true } }, 'websites.doNotTrackEnabled', 'b')).toEqual({ value: true, levelOfControl: 'controlled_by_other_extensions' })
  })
})
