# 我们自己的插件：界面这半怎么接

> 2026-12-12 起插件照规范写（task-ubzwo，说明页 `docs/plugins.md`）：插件是一个 Chrome 插件文件夹，manifest.json 里多一节 `canvas_notes`，只引公开接口包 `@cn/plugin-api`。
> 七个自带插件都放 `apps/notes/plugins/<编号>/`，都照插件规范改好了（拦广告、剪藏、视频、课程笔记、翻译、微信读书、书签管家）：主进程那一半 `main/` 用 `defineMain`，窗口那一半 `app/` 用 `defineApp`，右栏网页里那一半 `page/` 用 `definePage`，只引 `@cn/plugin-api`。
> 接进来的是 `main/plugins/spec/trusted.ts`（软件的本事经 `spec/main-host.ts`、`spec/trusted-more.ts` 交给它）、`renderer/plugins/spec/trusted-app.ts`（经 `spec/app-host.tsx`、`spec/trusted-app-more.ts`；`app-host.tsx` 由本目录 `index.tsx` 交进去，引的先后决定样式表的先后）、`preload/plugins/page-host.ts`（网页那一半，网页预加载里 `pagePlugin(它)`）；插件登记的服务软件这边经 `renderer/plugins/services.ts`、`main/plugins/services.ts` 用。
> 别人写的插件经 `chrome.canvasNotes` 调接口（`main/plugin-api/`），装、开关、自动停用在 `main/plugins/spec/`，界面在 `renderer/plugins/spec/`（右键菜单、选中工具条两处出现位置在 `spec/places.ts`）。公开接口一览见 `docs/plugins.md`。
> 下面是老写法（`RendererPlugin` 直接写在软件里）的说明，留给读软件这边插件表的人；新插件照 `docs/plugins.md` 写，类型照旧从这里的 `types.ts` 拿也行（它的那几样就是从 `@cn/plugin-api/app` 来的）。

一个内置插件最多三块，靠插件 id 对上：主进程 `main/plugins/<id>/`（权限、方法，见 `main/plugins/host.ts`）、界面 `renderer/plugins/<id>/`（这份说明）、网页里 `preload/plugins/<id>.ts`。总说明在 `shared/plugins.ts`，类型在 `types.ts`。

照设计页「网页栏自己的插件」（Chrome 扩展程序那一套），框架画外壳，插件只给内容。同一样东西只用框架这一套：彩色图标、角标、小窗外壳、设置整页外壳都不要自己另画。

## 一个插件给什么（`RendererPlugin`，`types.ts`）

| 字段 | 给什么 | 框架画在哪 |
|---|---|---|
| `logo` | 彩色图标组件 `({ size }) => <svg>`，18 格；放在插件自己的 `app/logo.tsx` | 网页栏彩色那一排、小窗头、插件面板、设置 › 插件、设置整页左上角（28） |
| `action` | 网页栏那一排的一颗：`useBadge(page)` 角标（hook），`useOn(page)` 亮着（图标下一道强调色短线），`click(page)` 返回 true 就是直接做了事、不开小窗，`noPage` 空网页上也能点 | 地址栏右边，我们的在 Chrome 插件前面，28 × 26 按钮、图标 18（同 Chrome 插件）；放不下时 Chrome 插件先收，我们的最后从后往前收进拼图（`web/ActionButtons.tsx` 量） |
| `popup` | `Body`（小窗中间），`useStatus(page)` 右上状态（「已剪藏 · 14:32」，`tone` ok 绿 / off 灰 / warn 黄 / err 红（字也红），能给 `onClick`），`Foot` 底下右边一小格 | 340 宽，挂在图标下 4、右边和图标对齐、离右栏左边至少 8；底下左边一直是「设置」；Esc、点外面、再点图标收起 |
| `settingsPages` | `[{ name?: 组名, pages: [{ id, name, icon, desc?, Body }] }]` | 设置整页：和软件设置同一个框架（`@cn/design/settings` 的 `SettingsShell`），左边搜索和分组的页，右边页头（页名、说明、「启用」）+ `Body` |
| `keys` | `[{ id, name, keys?, icon, hint?, home?, fixed?, run(page) }]` | 进命令表：⌘K、设置 › 快捷键里能改、查冲突；网页有焦点时主进程转回来；按下时 `run` 拿到当前网页 |

| `appPopup` | 从顶栏（或窗口最右一列）点开时的小窗：作用在中间这篇笔记和整个软件上的那一面（翻译：翻这篇笔记），和 `popup` 同样的三样 | 顶栏那一颗下面，340 宽、右边和图标对齐（`bar.tsx` 的 `BarPopup`，外壳和网页栏的是同一份 `PopupFrame`）；不给时顶栏上开的还是 `popup`，作用在右栏当前网页，右栏没开网页时小窗里写「先打开一个网页」 |

老的几样照旧：`button`（地址栏里的按钮，双语翻译那一对）、`FreePopup`（自己画外壳的弹窗，书签管家的星标小卡和整理全部书签；`openPopup('<id>:all')` 开它整理全部那一种）、`PageMenu` / `pageMenu`（「⋯」里的项）、`commands`（⌘K 命令）、`Settings`（没有设置整页的插件在设置 › 插件里的一块）。

## 小窗 `Body` 拿到的

`{ page, onClose, openSettings(pageId?), onNotice }`。`page` 是右栏当前网页（`{ wcId, url, title }`），空网页是 null（`action.noPage` 不给时空网页上根本开不了）。

中间能直接用的几块样式（`plugins.css`，照原型；下拉 `.vtp-sel`、两段选择 `.vtp-seg` 包在 `.vtp` 里用，视频、翻译两颗共用）：`.ps-sec`（一段，左右 14）、`.ps-lab`（灰色小标题，`.r` 靠右）、`.ps-big`（36 高的大按钮，里面 `<span className="k">⇧⌘S</span>` 是右边键帽）、`.ps-row`（32 高一行，`.r` 靠右放开关）、`.ps-dest`（大按钮下面那句去处）、`.ps-hr`（横线）、`.ps-it`（列表的一行：图标、`.n` 名字、`.tm` 右边时间，书签管家「最近添加」）、`button.ps-row`（整行能点的一行，悬停 `--fill` 底）、`.ps-card`（一张小卡：`.ic` 图标、`.tx` 里 `.t` 名字和 `.s` 一行小字，剪藏「配对的笔记」、微信读书「这本书」）、`.ps-btn`（卡里的「打开」这种小按钮）。

## 设置整页 `Body` 拿到的

`{ info, onChange(patch), onNotice }`，同老的 `Settings`。`info.settings` 是存着的设置，`onChange` 马上存（主进程推回来就刷新）。里面用软件设置的部件（`@cn/design/settings` 的 `Group`、`Row`、`Sel`、`Seg`、`Toggle`）；网站名单那一行用 `SitesRow`、快捷键那几行用 `useKeyRows`（都在 `@cn/plugin-api/ui`，`site-list.tsx`、`key-rows.tsx` 是软件这边的同一份）（和 设置 › 快捷键 同一个录键按钮，能改；视频、翻译用默认的行号前缀 vt，书签管家传 bk）。页名和说明是中文原句，在 `scripts/i18n.mjs` 的数据表里登记一行（照双语翻译、拦广告的 `PAGES`），英文写进 `shared/i18n/en/settings.ts`。

几样插件都一样的页用 `common.tsx`：`PermGroup`（权限：每条写拿来做什么）、`AboutGroup`（版本、重置设置），剪藏和微信读书都用它，别再各写一份。

插件面板、设置 › 插件、设置整页左上角的「画布笔记自带」由框架统一画（`index.tsx`、`settings-page.tsx`），插件不用自己写。

## 放在哪（顶栏、网页栏、拼图）

2026-12-12 设计页「插件放哪和插件规范」：每个插件的默认位置按它作用在哪（`place.ts` 的表，核心线的插件格式出来后改成读清单）：作用在网页上的放网页栏，作用在笔记和整个软件上的放顶栏，两样都有的两处都放（翻译）；书签管家默认隐藏。用户能改每一个：右键插件图标（`bar.tsx` 的 `OwnPlaceMenu`：放在网页栏、放在顶栏、两处都放、收进拼图、隐藏）、拼图里的图钉（`OwnPuzzleRows`：网页栏拼图里是固定到网页栏，顶栏拼图里是固定到顶栏）、设置 › 插件「位置」一组、插件页卡片的下拉，四处改的是同一份 `appearance.pluginBar`（`shared/plugin-place.ts`：只记改过的，插件更新后默认变了不盖掉；「恢复默认位置」清掉）。顶栏那一排放在哪是另一行设置：顶栏右边（默认，从右往左）、顶栏左边（从左往右，放不下时「+ 新建」收成「+」）、窗口最右一列（`RailPlugins`）。排法照设计页量过的：一颗 28 宽、间隔 2，拼图一直在，放不下的留在拼图里，顶栏那一段离搜索框至少 28（留着拖窗口）。

## 从别处打开

- 小窗：`openPluginPopup(id)`（`host.ts`，右栏网页藏着时先显示出来）。
- 设置整页：`openPluginSettings(id, pageId?)`（`settings-page.tsx`）。小窗底下「设置」、插件面板那一行的齿轮、设置 › 插件那一块的「设置」都走它。

## 视频的字幕和画面（主进程）

要一个视频的字幕、某一秒的画面，不自己去网站取：用共享的「视频资料」那一层（`main/video/material.ts` 的 `videoMaterial()`；照规范写的插件经 `ctx.video`，别人的插件经 `chrome.canvasNotes.video.cues / frame`）。一个视频（`VideoRef.key`）的字幕按哪一条存一份、标来源（人工、网站 AI 字幕、自己听写），画面按第几秒存，都在软件数据目录 `video-cache/`（上限 500 MB，旧的先清）。`cuesOr` / `frameOr` 没有才抓、同时要的只抓一次；写进笔记用 `copyFrame` 拷进库里的附件，笔记不引用缓存里的文件。视频插件取到的字幕、截的画面都存进这一层，课程笔记（`apps/notes/plugins/course-notes/main/`）生成时先从这里读；后台开一页视频截画面是 `main/plugins/spec/main-host.ts` 的 `openVideoTab`，课程笔记和公开接口共用。

## 示例

完整的例子是剪藏（`apps/notes/plugins/clip/`：清单 `manifest.json`，窗口那一半 `app/`（小窗 `popup.tsx`、设置整页十页 `settings.tsx`、快捷键和角标 `index.tsx`），主进程 `main/`，网页里 `page/`）。下面是老写法的最小样子：

```tsx
import { badgeCount } from '../frame'
import { ClipLogo } from './logo'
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
- `e2e/0cdg7-video-plugin.spec.ts`：视频插件真点一遍（点图标先出小窗、小窗里每样、视频条的 × ⋯ ⌥V ⌥S、380 宽和网页占满那一排、设置整页六页、插件关了不管用、重开软件还在）。
- `e2e/m73jf-clip.spec.ts`：剪藏插件真点一遍（四种剪法、四个开关、配对菜单、快捷键、设置整页十页、重开软件设置还在、视频页）；`test/clip-plugin.test.ts`：剪藏的设置、新建那篇的写法、小窗「这个网站」认回来的几条。
- `e2e/ubzwo-plugin-spec.spec.ts`：插件规范真走一遍（装说明页的最小示例、装插件时那一张、顶栏小窗、能力两档、插件页面卡死只卡它自己、受信任插件卡住后下次自动停用）；单元测试 `packages/plugin-api/test/manifest.test.ts`、`test/plugin-api.test.ts`、`plugin-gate.test.ts`、`plugin-watchdog.test.ts`、`plugin-imports.test.ts`。
- `test/plugin-place.test.ts`：放在哪的规则（改过的记住、改回默认不记、图钉、恢复默认、读坏设置）、顶栏放得下几颗（照设计页量的 1440、1200、960 宽）。
- `e2e/ubzwo-plugin-places.spec.ts`：别人的插件放在网页右键菜单（选中的字上、空白处）、选中工具条上的项真点到、插件收到；清单里写的默认键 ⌃⌥Y 真按到；`pairing.pair / unpair`、`video.cues`、`ai.models`、`ai.ask` 带图真调一遍。单元测试 `packages/plugin-api/test/places.test.ts`。
- `e2e/ubzwo-plugin-place.spec.ts`：顶栏插件真点一遍（默认只有翻译、右键五种放法、拼图图钉、右栏收起时小窗说「先打开一个网页」、顶栏的翻译翻这篇笔记、设置里三种位置和恢复默认、960 宽最多 6 颗留够拖窗口的空白、顶栏左边「+ 新建」收成「+」、插件页卡片的能力小块和筛选和下拉）。
- `e2e/plug6-weread.spec.ts`：微信读书插件真点一遍（阅读页、书架、没登录、不在微信读书上四种小窗，同步这本书、打开书摘、两个开关，设置整页四页，⌘K 两条，重开软件设置还在，插件面板和设置 › 插件的「来源：画布笔记自带」）。
