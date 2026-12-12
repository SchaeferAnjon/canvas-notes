/**
 * 设置 › Chrome 扩展程序（task-katl3）：官方「画布笔记」扩展程序装没装、配没配对（扩展程序来敲过门没有，main/chrome-ext.ts），
 * 三步装法（chrome://extensions → 开发者模式 → 加载已解压的扩展程序），「在 Finder 中显示」扩展程序文件夹，本机端口。
 * Chrome 不让别的应用打开 chrome:// 网址，所以第一步是拷贝网址、粘贴到 Chrome 地址栏。
 * 叫法：Chrome 自己叫「扩展程序」，家族词表里浏览器的也叫扩展程序（软件自己的叫插件）。
 */
import { useEffect, useState } from 'react'
import type { ChromeExtView } from '../../shared/chrome-ext'
import { when } from '../../shared/when'
import { ipcOn } from '../crash/ipc'
import { useT } from '../i18n'
import type { SettingsProps } from '../Settings'
import { Group, Row, useSaid } from './ui'

const errText = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

export function ChromeSettingsPage(_props: SettingsProps) {
  const t = useT()
  const said = useSaid()
  const [v, setV] = useState<ChromeExtView | null>(null)
  useEffect(() => {
    void window.cnChromeExt.get().then(setV)
    return ipcOn(window.cnChromeExt.onChanged, 'cnChromeExt.onChanged')(setV)
  }, [])
  if (!v) return null
  const fail = (e: unknown) => said.say(t('失败：{why}', { why: errText(e) }))
  const state =
    v.state === 'paired' ? (
      <>
        <i className="dot" />
        {v.lastSeen ? t('已连接 · {when} 使用', { when: when(v.lastSeen, { time: true }) }) : t('已连接')}
      </>
    ) : v.state === 'knocked' ? (
      <>
        <i className="dot warn" />
        {t('已安装，未配对 · 在 Chrome 的画布笔记小窗中点「配对」')}
      </>
    ) : (
      t('未安装')
    )
  return (
    <>
      <Group title={t('连接')}>
        <Row id="chState" desc={<span data-testid="chrome-state" data-state={v.state}>{state}</span>}>
          {v.state === 'paired' && (
            <button type="button" className="sa-btn" onClick={() => void window.cnChromeExt.unpair().then((n) => (setV(n), said.say(t('已取消配对：再次连接需要重新配对'))), fail)}>
              {t('取消配对')}
            </button>
          )}
        </Row>
        <Row
          id="chPort"
          desc={
            v.error ? (
              <>
                <i className="dot warn" />
                {t('端口 {port} 被占用：{why}', { port: v.port, why: v.error })}
              </>
            ) : (
              t('127.0.0.1:{port} · 只接受本机上这个扩展程序的连接', { port: v.port })
            )
          }
          info
        />
      </Group>
      <Group title={t('安装')} row="chInstall">
        <Row id="chStep1" label={t('1. 打开扩展程序页面')} desc={t('在 Chrome 地址栏中输入 chrome://extensions')}>
          <button type="button" className="sa-btn" onClick={() => void window.cnChromeExt.copyUrl().then(() => said.say(t('已拷贝 chrome://extensions：粘贴到 Chrome 地址栏')), fail)}>
            {t('拷贝网址')}
          </button>
        </Row>
        <Row id="chStep2" label={t('2. 打开开发者模式')} desc={t('扩展程序页面右上角的「开发者模式」开关')} info />
        <Row id="chStep3" label={t('3. 加载扩展程序')} desc={t('点「加载已解压的扩展程序」，选择「{name}」文件夹', { name: v.dir.split('/').pop() ?? '' })}>
          <button type="button" className="sa-btn" onClick={() => void window.cnChromeExt.reveal().catch(fail)}>
            {t('在 Finder 中显示')}
          </button>
        </Row>
        {/* 装的时候要「所有网站」：重开网页时标出以前的划线、图标亮小点，都要在每个网站上运行（用户 12-12 定装的时候就要） */}
        <Row id="chSites" label={t('网站访问权限')} desc={t('在所有网站上：重新打开网页时标出以前的划线，工具栏图标亮小点')} info />
      </Group>
    </>
  )
}
