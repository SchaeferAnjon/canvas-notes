/**
 * 新版第一次打开时（task-hvl0d）：以前「从 Chrome 导入」是一股脑全导进来、全开着的，用户说「一导入之后就变得非常卡」。
 * 不替用户删、不替用户关，左栏底下弹一句（共用的弹出提示，偏好「提示弹在左栏底部」）：
 * 「已导入 N 个扩展程序，其中 X 个占用资源较多」，按钮「全部停用」（关掉那 X 个，带撤销）、「查看」（开「⋯ › 插件」，那几个标出来）。
 * X 只算开着的、估的资源占用为高的（shared/ext-weight.ts）；没有就不提示。只提示一次，记在本机（没提示的也记下：以后自己勾选导入的不再提）。
 * N、X 和「全部停用」都只算从 Chrome 导入的：随软件安装的（第一次启动自动安装，main/web/ext-bundled.ts）、商店页自己装的不算（task-9ht1l）。
 */
import { showToast } from '@cn/design/toast'
import { useEffect } from 'react'
import { importedFromChrome } from '../../shared/extension-apis'
import { errText } from '../WebPanel'

const SEEN = 'cn.ext-heavy-hint'

const seen = (): boolean => {
  try {
    return localStorage.getItem(SEEN) === '1'
  } catch {
    return false
  }
}

const remember = () => {
  try {
    localStorage.setItem(SEEN, '1')
  } catch {
    // 本机存不了（隐私模式这类）：下次再提示一次也无妨
  }
}

async function setAll(ids: string[], on: boolean) {
  for (const id of ids) await window.cnWeb.setExtensionEnabled(id, on)
}

export function ExtHeavyHint(props: { onView(ids: string[]): void; onNotice(t: string): void }) {
  useEffect(() => {
    if (seen()) return
    let alive = true
    void window.cnWeb.extensions().then((list) => {
      if (!alive) return
      remember()
      const imported = list.filter(importedFromChrome)
      const heavy = imported.filter((x) => x.enabled && x.weight === 'high')
      if (!heavy.length) return
      const ids = heavy.map((x) => x.id)
      // 等你处理的：底栏那一格，不自己收起，点按钮或 × 才走（偏好「提示按四类放」，task-vv9nd）
      showToast({
        key: 'ext-heavy',
        at: 'bar',
        tone: 'warn',
        text: `已导入 ${imported.length} 个扩展程序，其中 ${heavy.length} 个占用资源较多`,
        testId: 'ext-heavy-hint',
        // 只提示这一次：不自己收起，点按钮或 × 才关
        ms: 0,
        close: true,
        actions: [
          {
            label: '全部停用',
            primary: true,
            testId: 'ext-heavy-off',
            run: () =>
              void setAll(ids, false).then(
                () =>
                  showToast({
                    key: 'ext-heavy',
                    at: 'bar',
                    text: `已停用 ${ids.length} 个扩展程序`,
                    actions: [{ label: '撤销', icon: 'discard', run: () => void setAll(ids, true).catch((e) => props.onNotice(errText(e))) }],
                  }),
                (e) => props.onNotice(errText(e)),
              ),
          },
          { label: '查看', testId: 'ext-heavy-view', run: () => props.onView(ids) },
        ],
      })
    })
    return () => {
      alive = false
    }
  }, [])
  return null
}
