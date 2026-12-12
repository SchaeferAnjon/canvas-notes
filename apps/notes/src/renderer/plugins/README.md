# 我们自己的插件：界面这半怎么接

一个内置插件最多三块，靠插件 id 对上：主进程 `main/plugins/<id>/`（权限、方法，见 `main/plugins/host.ts`）、界面 `renderer/plugins/<id>/`（这份说明）、网页里 `preload/plugins/<id>.ts`。总说明在 `shared/plugins.ts`，类型在 `types.ts`。

照设计页「网页栏自己的插件」（Chrome 扩展程序那一套），框架画外壳，插件只给内容。同一样东西只用框架这一套：彩色图标、角标、小窗外壳、设置整页外壳都不要自己另画。

## 一个插件给什么（`RendererPlugin`，`types.ts`）

| 字段 | 给什么 | 框架画在哪 |
|---|---|---|
| `logo` | 彩色图标组件 `({ size }) => <svg>`，18 格；放 `logos.tsx`（剪藏、视频和翻译、双语翻译、拦广告四颗已画好） | 网页栏彩色那一排、小窗头、插件面板、设置 › 插件、设置整页左上角（28） |
| `action` | 网页栏那一排的一颗：`useBadge(page)` 角标（hook），`useOn(page)` 亮着（图标下一道强调色短线），`click(page)` 返回 true 就是直接做了事、不开小窗，`noPage` 空网页上也能点 | 地址栏右边，我们的在 Chrome 插件前面，28 × 26 按钮、图标 18（同 Chrome 插件）；放不下时 Chrome 插件先收，我们的最后从后往前收进拼图（`web/ActionButtons.tsx` 量） |
| `popup` | `Body`（小窗中间），`useStatus(page)` 右上状态（「已剪藏 · 14:32」，`tone` ok 绿 / off 灰 / warn 黄，能给 `onClick`），`Foot` 底下右边一小格 | 340 宽，挂在图标下 4、右边和图标对齐、离右栏左边至少 8；底下左边一直是「设置」；Esc、点外面、再点图标收起 |
| `settingsPages` | `[{ name?: 组名, pages: [{ id, name, icon, desc?, Body }] }]` | 设置整页：和软件设置同一个框架（`@cn/design/settings` 的 `SettingsShell`），左边搜索和分组的页，右边页头（页名、说明、「启用」）+ `Body` |
| `keys` | `[{ id, name, keys?, icon, hint?, home?, fixed?, run(page) }]` | 进命令表：⌘K、设置 › 快捷键里能改、查冲突；网页有焦点时主进程转回来；按下时 `run` 拿到当前网页 |

老的几样照旧：`button`（地址栏里的按钮，双语翻译那一对）、`FreePopup`（自己画外壳的弹窗，书签管家）、`PageMenu` / `pageMenu`（「⋯」里的项）、`commands`（⌘K 命令）、`Settings`（没有设置整页的插件在设置 › 插件里的一块）。

## 小窗 `Body` 拿到的

`{ page, onClose, openSettings(pageId?), onNotice }`。`page` 是右栏当前网页（`{ wcId, url, title }`），空网页是 null（`action.noPage` 不给时空网页上根本开不了）。

中间能直接用的几块样式（`plugins.css`，照原型）：`.ps-sec`（一段，左右 14）、`.ps-lab`（灰色小标题，`.r` 靠右）、`.ps-big`（36 高的大按钮，里面 `<span className="k">⇧⌘S</span>` 是右边键帽）、`.ps-row`（32 高一行，`.r` 靠右放开关）、`.ps-dest`（大按钮下面那句去处）、`.ps-hr`（横线）。

## 设置整页 `Body` 拿到的

`{ info, onChange(patch), onNotice }`，同老的 `Settings`。`info.settings` 是存着的设置，`onChange` 马上存（主进程推回来就刷新）。里面用软件设置的部件（`@cn/design/settings` 的 `Group`、`Row`、`Sel`、`Seg`、`Toggle`）。页名和说明是中文原句，在 `scripts/i18n.mjs` 的数据表里登记一行（照双语翻译、拦广告的 `PAGES`），英文写进 `shared/i18n/en/settings.ts`。

## 从别处打开

- 小窗：`openPluginPopup(id)`（`host.ts`，右栏网页藏着时先显示出来）。
- 设置整页：`openPluginSettings(id, pageId?)`（`settings-page.tsx`）。小窗底下「设置」、插件面板那一行的齿轮、设置 › 插件那一块的「设置」都走它。

## 示例

完整的例子是剪藏（`clip/`：小窗 `popup.tsx`、设置整页十页 `settings.tsx`、快捷键和角标 `index.tsx`，主进程 `main/plugins/clip/`，网页里 `preload/plugins/clip.ts`）。最小的写法：

```tsx
import { badgeCount } from '../frame'
import { ClipLogo } from '../logos'
import { openPluginPopup, usePageState } from '../host'
import type { PluginSettingsGroup, RendererPlugin } from '../types'

const PAGES: PluginSettingsGroup[] = [
  { pages: [{ id: 'general', name: '常规', icon: 'settings-gear', desc: '点击图标、剪进哪里、快捷键', Body: GeneralPane }] },
  { name: '网站', pages: [{ id: 'sites', name: '按网站', icon: 'globe', Body: SitesPane }] },
]

export const clip: RendererPlugin = {
  id: 'clip',
  icon: 'quote',
  logo: ClipLogo,
  action: {
    useBadge: (page) => {
      const n = usePageState<{ clips: number }>(page?.wcId, 'clip')?.clips
      return n ? { text: badgeCount(n), label: `这一页剪过 ${n} 段` } : null
    },
  },
  popup: {
    Body: ({ page, onClose, openSettings }) => (
      <div className="ps-sec">
        <button type="button" className="ps-big" onClick={() => (clipPage(page), onClose())}>
          剪藏这一页<span className="k">⇧⌘S</span>
        </button>
      </div>
    ),
    useStatus: (page) => (clippedAt(page) ? { text: `已剪藏 · ${clippedAt(page)}`, tone: 'ok' } : null),
  },
  settingsPages: PAGES,
  keys: [{ id: 'clip-open-popup', name: '打开剪藏窗口', keys: '⌥⌘S', icon: 'quote', run: () => openPluginPopup('clip') }],
}
```

然后在 `index.tsx` 的 `PLUGINS` 里加一行；主进程那半加到 `main/plugins/index.ts`。

## 测试

- `test/plugin-frame.test.ts`：登记（`checkPlugins`：id 不重、有 `action` 要有 `logo`、设置页 id 不重、快捷键 id 不和命令表撞、默认键要带 ⌘ 或 ⌃）、角标（`badgeCount`）、小窗位置（`popupPlace`）、快捷键变命令和撞键（`keyCommands`、`keyClashes`）。
- `test/plugin-registry.test.ts`：软件里真的插件表登记得对、默认键谁也不撞。加了插件这条自动查它。
- `e2e/m73jf-plugin-frame.spec.ts`：真点图标开小窗、对齐、角标、Esc 和点外面收起、齿轮开设置整页、换页、回到设置 › 插件、空网页。
- `e2e/m73jf-clip.spec.ts`：剪藏插件真点一遍（四种剪法、四个开关、配对菜单、快捷键、设置整页十页、重开软件设置还在、视频页）；`test/clip-plugin.test.ts`：剪藏的设置、新建那篇的写法、小窗「这个网站」认回来的几条。
