# 给画布笔记写插件

> 接口草案：这一阶段还会改，不保证向后兼容。接口版本 0.1.0（`chrome.canvasNotes.version`）。

画布笔记的插件就是一个 Chrome 插件文件夹，在 manifest.json 里多写一节 `canvas_notes`。会写 Chrome 插件，就会写画布笔记插件；只动网页的 Chrome 插件不用改一个字就能装。

最小示例在 [`docs/plugins/word-count/`](plugins/word-count/)，照下面「安装和调试」装上就能用。

## 1. 插件长什么样

一个文件夹，最少两个文件：清单 manifest.json 和一个网页（点图标弹出的小窗）。要在后台一直做事的，再加一个后台脚本。

```
word-count/
├─ manifest.json   清单：名字、版本、要哪组能力、出现在哪
├─ icon.png        128 × 128 的彩色图标
├─ popup.html      点顶栏图标弹出的小窗
├─ popup.js
└─ background.js   后台：收 ⌘K 里的命令（可以没有）
```

Chrome 标准的字段照 Chrome 写；画布笔记自己的东西都写在 `canvas_notes` 里。Chrome 不认识这一节，装进 Chrome 时只是不用它。

`canvas_notes` 里能写的：

| 字段 | 写什么 |
|---|---|
| `acts_on` | 插件作用在哪：`"web"` 网页、`"app"` 笔记和整个软件、`"both"` 两样都有。画布笔记照它给默认位置：网页放网页栏那排，笔记和软件放顶栏，两样都有的两处各一颗。用户能在设置里改，改过的以用户的为准，插件更新也不会盖掉。不写时按有没有 `action`（网页栏按钮）和 `contributes.toolbar`（顶栏图标）推出来 |
| `permissions` | 装的时候同意的能力（见下一节） |
| `optional_permissions` | 用的时候再问的能力：只有 `notes.edit` |
| `contributes` | 出现在哪（第 3 节） |
| `settings` | 设置项：`{ "key", "type": "toggle" | "select" | "text" | "number", "title", "options", "default" }`，画布笔记照设置页的样子画 |
| `min_app_version` | 最低画布笔记版本，低于它装不上 |
| `platforms` | 能在哪用；不写是 Mac；写了要含 `"mac"` |
| `run` | 不写是单独运行；写 `"in-app"` 是受信任的插件（第 5 节） |
| `main`、`app` | 受信任的插件在主进程、窗口里跑的那个文件 |
| `run_reason` | 受信任的插件写一句为什么要在软件里运行，装的时候给用户看 |

清单哪里写错了，装的时候会一条一条说出来（比如「notes.edit 要写在 optional_permissions 里」）。自己先查一遍可以用 `@cn/plugin-api` 的 `readManifest`。

## 2. 两组能力

插件要什么，都在清单里写明。装的时候，画布笔记按这两组告诉用户它要动什么，用户点「添加插件」才装上。

| 组 | 写在哪 | 能做什么 | 什么时候问用户 |
|---|---|---|---|
| 能动网页 | `permissions`、`host_permissions`、`content_scripts`（Chrome 标准） | 读取、更改右栏网页里的内容；在网页里加按钮 | 装的时候，按 Chrome 的写法列出网站；写「所有网站」的标红 |
| 能动画布笔记 | `notes.active` | 读正在看的这一篇、选中的字 | 装的时候列出 |
| | `notes.read` | 读、搜整个库，收库里的变化 | 装的时候列出 |
| | `notes.write` | 新建笔记、往末尾添加、往白板加卡、在光标处插一段 | 装的时候列出 |
| | `ai` | 用设置里选的 AI 问一次（会用用户的 AI 额度）、用翻译服务 | 装的时候列出 |
| | `notes.edit`（写在 `optional_permissions`） | 改写、改名、删到废纸篓、提交 | 每次用的时候：弹一句「「网页高亮」要改写《第 3 讲》」，用户点「允许」才做 |

每次写库都是单独一次 Git 提交，提交说明写「插件「X」：…」，用户在历史里能撤回。写之前这一篇上用户没提交的字先单独提交，撤回插件那次不带走用户的字。`.git` 和软件自己的设置文件夹，插件永远读不到。

没写进清单就调的接口一律报错，错误里写着该在清单里加哪一项，在插件的开发者工具里看得到。

## 3. 出现在哪

插件在清单里声明出现在哪，按钮、菜单、设置项的样子由画布笔记画，和软件自己的一样。插件要自己画的界面（小窗、面板）是它自己的网页，嵌进来。

| 位置 | 清单里写 | 这一版 |
|---|---|---|
| 网页栏那排 | `action`（Chrome 标准） | 有 |
| 顶栏 | `contributes.toolbar: [{ id, title, popup 或 command }]` | 有：点了开 `popup` 那个网页当小窗，或者直接跑 `command` |
| ⌘K 命令 | `contributes.commands: [{ id, title, keys }]` | 有：点了插件收到 `commands.onRun(id)`。`keys` 是默认快捷键，写法照 Chrome（`Alt+Cmd+L`、`Ctrl+Shift+K`），要带 Cmd 或 Ctrl；装上就能按，用户在设置 › 快捷键里能改 |
| 网页里右键菜单 | `contributes.menus: [{ id, title, contexts }]` | 有：`contexts` 写在哪右键时出现，`page`（网页空白处，不写就是它）、`selection`（选中的字上）、`link`、`image`；排在菜单最后一组，一个插件好几项时收进以插件名为名的子菜单。点了插件收到 `menus.onClicked({ id, selection, link, url, title })` |
| 选中工具栏 | `contributes.selection: [{ id, title, icon }]` | 有：网页上选中字时小条上一颗（`icon` 是 Codicons 的名字，不写是拼图），排在用户自己加的后面。点了插件收到 `menus.onClicked({ id, selection, url, title })`，小条收起 |
| 底栏 | `contributes.statusBar`、`statusBar.set()`、`tasks.start()` | 有：一项文字；后台的事带进度，点开有「停止」 |
| 面板 | `contributes.views` | 清单认，这一版还没地方画 |
| 窗口最右一列一格 | `contributes.rail: [{ id, title, icon, url }]` | 有（受信任的插件，微信读书） |
| 地址栏星标 | `contributes.star: { title }` | 有（受信任的插件，书签管家） |
| 编辑器里的右键菜单和选中工具条、/ 菜单、代码块 | — | 以后 |
| AI 工具 | 主进程 `ctx.aiTools.add` | 受信任的插件有（微信读书 `weread_books`）；单独运行的插件以后 |

## 4. 接口

画布笔记的接口都在 `chrome.canvasNotes` 下面。用 `if (chrome.canvasNotes)` 判断自己是不是在画布笔记里，这样同一个插件在 Chrome 里也能装。方法都返回 Promise；事件写 `xxx.onYyy(cb)`，返回取消监听的函数。类型说明在 `packages/plugin-api/src/api.ts`（`@cn/plugin-api`），每个接口要哪项能力在 `packages/plugin-api/src/methods.ts`。

| 组 | 主要的几个 | 要哪项能力 |
|---|---|---|
| `notes` 笔记 | `getActive()` `read(path)` `list(folder)` `search(q)` `create({folder,title,text})` `append(path,text)` `replace(path,{from,text})` `rename(path,name)` `trash(path)` | `notes.active` / `notes.read` / `notes.write` / `notes.edit` |
| `workspace` 工作区 | `openNote(path)` `openUrl(url)` `notice(text)` `activeTab()` `onActiveTabChanged(cb)` | 不用 |
| `editor` 编辑器 | `getSelection()` `insert(text)` `replaceSelection(text)` | `notes.active`；改字要 `notes.write` |
| `commands` 命令 | `onRun(cb)` | 不用 |
| `menus` 右键菜单、选中工具条 | `onClicked(cb)` | 不用 |
| `settings` 设置 | `get()` `set(patch)` `onChanged(cb)` | 不用 |
| `statusBar` 底栏 | `set({id,text})` `clear(id)` | 不用 |
| `tasks` 后台的事 | `start({title,total})` `update(id,{done})` `finish(id)` `onStop(cb)` | 不用 |
| `events` 库里的变化 | `on('note.saved' \| 'note.created' \| 'note.renamed' \| 'note.trashed' \| 'vault.opened' \| 'sync.done', cb)` | `notes.read` |
| `board` 白板 | `get(path)` `addCard(path,{text,column})` `addColumn(path,title)` `link(path,a,b)` | `notes.read` / `notes.write` |
| `ai` | `ask({prompt,system,images,model},{onText})` `engine()` `models()` | `ai`（`models()` 不用） |
| `web` 网页 | `activePage()` `toMarkdown(tabId?)` `openAt(url,seconds)` | `toMarkdown` 要 `host_permissions` 盖住那个网站 |
| `sync` 同步 | `status()` `commit(message)` | 看：不用；提交：`notes.edit` |
| `video` 视频资料 | `material(url)`：存着的字幕；`cues(url)`：取字幕（存着的，没有时右栏正放着这个视频就用它读到的）；`frame(url, seconds)`：截某一秒的画面（存着就用，没有时后台开这个视频截一张，回 JPEG 的 base64）。同一个视频只取一次，和视频插件、课程笔记共用 | `host_permissions` 盖住视频网站 |
| `pairing` 网页配对的笔记 | `notes(url)`：这一页对应哪几篇；`pair(url, path)`：配上（这个网页配到这一篇，整个网站还是只这一页照剪藏设置）；`unpair(url)`：拆开 | 看：`notes.read`；配上、拆开：`notes.write` |
| `translate` 翻译服务 | `available()` `blocks([{id,text}],{to})`（翻译插件开着时） | `ai` |
| `locale` 界面语言 | `lang()` `onChanged(cb)` | 不用 |

`ai.ask` 的问题里能带几张图（`images: [{ type: 'image/png' | 'image/jpeg', data: <base64> }]`，最多 4 张、每张 8 MB），能指定模型（`model`，取自 `ai.models()` 列的 `id`，比如 `claude:sonnet`）；都不写时用设置 › AI 里选的快模型。`ai.models()` 列这台 Mac 上找到的每一家、每个模型，本机命令行没登录的写 `state: 'login'`。

插件放到不是它作用的地方也照样用：只动网页的插件被用户放进顶栏，点开时 `web.activePage()` 还是右栏当前的网页；右栏没开网页时它是 `null`，小窗里写「先打开一个网页」，不要放灰按钮。

## 5. 在哪运行

插件默认单独运行：后台在它自己的进程里，小窗、面板是它自己的网页，只能通过上面的接口请画布笔记办事。一个插件卡死或出错，只是它那一块没反应，上面一行「「X」没有响应 · 重新载入 · 停用」，画布笔记照常能用；连续出错 3 次自动停用，插件页里写「已停用：出错」和原因。

### 受信任的插件

有些事单独运行做不到，比如改编辑器里每一行怎么显示、改按键、读写本机文件。要做这些，在清单里写 `"run": "in-app"`，再用 `"main"` 指一个在主进程里跑的文件：

```js
// main.js
module.exports = {
  activate(ctx) {
    // ctx.api 就是 chrome.canvasNotes 那 17 组，不受两组能力限制；ctx.dir 是插件自己的文件夹；
    // 自己挂的回调（定时器、ipcMain）用 ctx.guarded(fn) 包一下
    ctx.api.commands.onRun((id) => { /* … */ })
  },
}
```

代价是它不受两组能力的限制，卡住时整个软件会跟着卡。装的时候画布笔记会用橙色说明这一点，用户勾选「我信任这个插件的作者」才能添加。它卡住软件、被强制退出后，下次打开自动停用，左栏底下说一句「上次「X」卡住了画布笔记，已停用」。

画布笔记自带的插件也是受信任的插件，七个都照这份规范写好了，写法见 `apps/notes/plugins/`（拦广告、剪藏、视频、课程笔记、翻译、微信读书、书签管家）：主进程那一半用 `@cn/plugin-api/main` 的 `defineMain`，窗口那一半用 `@cn/plugin-api/app` 的 `defineApp`，右栏网页里那一半（剪藏、翻译、微信读书有）用 `@cn/plugin-api/page` 的 `definePage`，设置页的部件从 `@cn/plugin-api/ui` 拿，只引 `@cn/plugin-api`（`apps/notes/test/plugin-imports.test.ts` 查：插件文件夹里引了软件内部的路径、别的共用包，这条测试就挂）。只给自带插件的权力写在 `canvas_notes.privileged`，别人的插件写了装不上：`net.block`（在网络层拦请求，拦广告）、`web.intercept`（截获网页请求，微信读书）、`ai.cli`（本机 AI 命令行，翻译）。

翻译的清单里写了 `contributes.menus`（网页右键「翻译」，在选中的字上）和 `contributes.selection`（选中工具栏「翻译」）：这两项软件照旧画在原来的位置和样子（右键菜单 AI 那一组、带翻译那一家的标志；选中工具栏上能在设置里排序的那颗），点了照旧在选区下面出译文小卡，不另画一份进插件那一组；插件关着、清单里没写就不出（`renderer/plugins/spec/places.ts` 的 `IN_PLACE`）。

受信任的插件除了 `ctx.api`（上面那 17 组）还拿得到下面这几组（类型都在 `packages/plugin-api/src/`，文件写在最后一列）：

| 在哪 | 名字 | 一句说明 | 文件 |
|---|---|---|---|
| 主进程、窗口、网页 | `ctx.services` | 提供一项服务：`provide('名字', impl)` 登记，软件和别的插件按名字 `get`；名字和类型写进 `MainServices` / `AppServices` / `PageServices` 表。翻译插件登记 `translate`（视频字幕、PDF、笔记右键、选中工具栏、底栏、对照读都经它），课程笔记交给 Chrome 扩展程序小窗的那一份叫 `course` | `services.ts`、`translate.ts` |
| 窗口 | `ctx.pairing` | 网页配对：这个网页配的那一篇、读到哪、换一篇或新建（弹软件的选笔记框）、配上和拆开、打开、右栏「笔记」里看、这个网站剪过的几条、配对那一行的 ⌄ 菜单 | `pairing.ts` |
| 窗口 | `ctx.clip` | 剪进配对的那篇：整页剪藏（和 ⇧⌘S 同一份）、剪一块、截图那一块、选中的一段那一块（`textPiece`，带一句想法就是划线）、存图进附件、截右栏网页的一块、正在剪；去处别处已经选好的不再问：`pieceTo(块, 去处)`、`pageTo(抽好正文的一页, 去处)`，去处是 `{ note }`、`{ dir }` 或 `null`（照配对，没配对进收件箱）。官方 Chrome 扩展程序存进库走的就是这两样 | `pairing.ts` |
| 窗口 | `ctx.video` | 视频：这一页的视频（标题、字幕、时刻、选集）、播到哪、视频自己的设置、视频那一行（开关、按网站自动显示）、字幕（显示方式、翻成什么、换一条、重翻、听写）、记下这一刻和框一块问、跳到某一秒、选集列表；`momentTo` 记下别处截好的一刻（Chrome 里截的画面），去处同 `ctx.clip.pieceTo` | `video.ts` |
| 窗口 | `ctx.editor` | 编辑器：中间这一栏开着什么（`center()`、`visible()`）、哪个标签开着这一篇（`find`）、打开（`open`）；一篇文档能在光标处插（`insertAtCursor`）、后台改了整篇合进去不进撤销（`sync`）、存盘、滚到、闪一下，`showBelow(range, { text, load })` 在一段下面弹一张卡显示内容、不写进文件（翻译的译文卡） | `editor.ts` |
| 窗口 | `ctx.vault` | 库名、文件夹、收件箱、笔记名、Markdown 里写路径；库的语言（`folder('阅读')`、`onLangChanged`） | `vault.ts` |
| 主进程 | `ctx.vault` | 直接读写库（照 Obsidian 的 app.vault）：根目录和相对路径、读、先比后写（中间被改过就不写，回磁盘上的字）、新建、搜、先提交用户没提交的、自己定说明提交、告诉开着的编辑器（`noteChanged`）和左栏；记一条活动；库的语言 | `vault.ts` |
| 窗口 | `ctx.commands` | 命令现在的快捷键（`useKey`、`useKeys`，界面上写键帽从这里取）、跑一条软件命令、一句里的 `{k:命令}` 换成键、软件界面有焦点时接某条命令的键 | `app-places.ts` |
| 窗口 | `ctx.nav`、`ctx.plugins`、`ctx.time`、`ctx.ui` | 打开设置 › AI、设置里某一行、某一页、别的插件的设置整页，收起设置；别的自带插件的开关和设置；钟点和日期的写法；软件版本、AI 那一家的标志 | `host-more.ts` |
| 窗口 | `AppPlugin.useJob`、`AppPlugin.commands` | 底栏「后台在做的事」里自己那一件（进度、点开的详情插件自己画）；⌘K 里按当前网页给的几条命令 | `host-more.ts` |
| 窗口 | `AppPlugin` 的 `appPopup`、`menuItem`、`background`、`pageMenu`；`ctx.workspace`、`ctx.webPanel`、`ctx.useVideoPage`、`ctx.pageStateOf`、`ctx.logoOf`、`ctx.ai.EngineLogo` | 顶栏小窗、「⋯」菜单一项、一直挂着的一块；在中间打开一篇、在右栏打开网址、问 AI、记一条活动；右栏看不看得见、阅读视图；视频页；别的插件的图标；各家 AI 的标志 | `app-places.ts` |
| 主进程 | `ctx.video` | 视频资料的缓存（字幕、画面，同一个视频只取一次）、后台开一页视频（静音、带网页栏的登录）等时长、跳到某一秒截一张 | `video.ts` |
| 主进程 | `ctx.ai` | AI 对话选的那一家、快模型的名字、能用的模型；问一次（带图、选模型）；用快模型问一次 | `ai-more.ts` |
| 主进程 | `ctx.tabs`、`ctx.setSettings` | 在某一页网页里取网址（带着网站的登录）、取正文；插件自己改自己的设置 | `host-more.ts` |
| 主进程 | `ctx.intercept` | 截获网页请求（`web.intercept`）：`watch` 登记网址、`attach` 挂到网页上、`onResponse` 读回答，读完原样放行 | `intercept.ts` |
| 主进程 | `ctx.cli()`、`ctx.aiErrorCode` | 本机 AI 命令行（`ai.cli`）：哪家能用、问一次（不给工具）；AI 原话认成哪种出错 | `cli.ts` |
| 主进程 | `ctx.secrets` | 插件自己的 API Key：加密存在插件文件夹，界面只拿最后 4 位 | `secrets.ts` |
| 清单、主进程 | `contributes.rail`、`ctx.rail` | 窗口最右一列一格（点了在右栏开网址）；`setUrl` 换网址 | `rail.ts` |
| 主进程 | `ctx.aiTools` | 给 AI 加工具：和软件自己的工具排在一起，AI 自己决定什么时候调；名字用插件编号开头 | `rail.ts` |
| 主进程 | `ctx.browser` | 书签（增删改，和书签栏、chrome.bookmarks 同一份）、每个网址上次打开的时间、新标签页（BookmarkKeeper）的设置和「稍后再看」 | `browser.ts` |
| 窗口 | `ctx.browser`、清单 `contributes.star`、`AppPlugin.star` | 网站图标（`Favicon`）、书签变了、新标签页开什么；地址栏星标那一处（点星标开插件的小卡，写了的插件默认不放图标） | `browser.ts` |
| 网页 | `definePage` 的 `PageContext` | 插件在右栏网页里那一半（同 Chrome 插件的内容脚本）：开关和设置、调自己主进程那一半（`call`）、收事件（`onEvent`）和命令（`onCommand`）、报这一页的状态（`report`）、在网页自己的环境里跑脚本（`mainWorld`）、接软件命令表的键（`isKey`）、网页里的服务；下一次拖动画一个框（`box`）、整页剪藏取正文的选项（`extract`）、剪下选着的那段（同 ⌘S）、选中工具条先别弹（`selection`） | `page.ts` |

设置页的公用部件也在 `@cn/plugin-api/ui`：`SitesRow`（网站名单那一行）、`useKeyRows`（快捷键那几行，和 设置 › 快捷键 同一个录键按钮）、`PermGroup`（权限一组）、`AboutGroup`（关于一组）、`Lnk`（一行右边的文字链接）、`useDismiss` / `dismissable`（自己画的弹层点外面、Esc、窗口失焦收起），和软件自己的设置页同一套。另外 `@cn/plugin-api/format` 是笔记的 Markdown 写法（属性、块、合并，和软件同一套 `@cn/format`）。

## 6. 最小示例：字数统计

在顶栏放一颗图标，点开显示中间这一篇有多少字；⌘K 里「显示字数」在底栏说一句。只要一项能力：读正在看的这一篇。完整文件在 [`docs/plugins/word-count/`](plugins/word-count/)。

manifest.json：

```json
{
  "manifest_version": 3,
  "name": "字数统计",
  "version": "1.0.0",
  "description": "在顶栏显示这一篇有多少字",
  "icons": { "128": "icon.png" },
  "background": { "service_worker": "background.js" },
  "canvas_notes": {
    "min_app_version": "0.5.21",
    "acts_on": "app",
    "permissions": ["notes.active"],
    "contributes": {
      "toolbar": [{ "id": "count", "title": "字数统计", "popup": "popup.html" }],
      "commands": [{ "id": "count", "title": "显示字数" }]
    }
  }
}
```

popup.html：

```html
<!doctype html>
<meta charset="utf-8">
<p id="title"></p>
<p><b id="n">0</b> 字</p>
<script src="popup.js" type="module"></script>
```

popup.js：

```js
const note = chrome.canvasNotes ? await chrome.canvasNotes.notes.getActive() : null
document.querySelector('#title').textContent = note ? note.title : '没有打开的笔记'
document.querySelector('#n').textContent = note ? note.text.replace(/\s/g, '').length : 0
```

background.js：

```js
chrome.canvasNotes?.commands.onRun(async (id) => {
  if (id !== 'count') return
  const note = await chrome.canvasNotes.notes.getActive()
  await chrome.canvasNotes.workspace.notice(note ? `《${note.title}》${note.text.replace(/\s/g, '').length} 字` : '没有打开的笔记')
})
```

Chrome 插件的网页不许写在 HTML 里的脚本（内容安全策略），脚本都放进 .js 文件。后台的监听要写在最上面一层：后台闲了会被停掉，有事再叫醒。

## 7. 安装和调试

⌘K 里点「加载已解压的插件…」（插件页的开发者模式里也会有这一颗），选这个文件夹。装插件那一张按两组列出它要什么，点「添加插件」装上，顶栏多一颗图标。

- 改了代码：再点一次「加载已解压的插件…」选同一个文件夹，就是重新加载（同一个文件夹每次是同一个插件编号）；插件页的卡片上也会有「重新加载」。
- 看报错：接口没权限、参数不对时，Promise 会带一句说得清的话拒掉，写着该在清单里加哪一项。
- 移除：本机文件夹装的插件移除时不动这个文件夹。

## 8. 以后

插件页左栏的「发现」（2026-12-12）这一版只有画布笔记自带的插件和推荐的 Chrome 扩展程序：货架读软件里带的插件目录 `apps/notes/src/shared/plugin-catalog.json`（分类、一句话、介绍、出现在哪、更新记录、截图；自带插件的名字、版本、能力读它自己的 manifest.json），自带插件在「我的插件」里能移除（只取消登记，开关、设置、库里的东西都留着），在「发现」里装回来。上架、审核、给别人下载以后再做，到时把这份目录换成从网上取的同样一份。别人的插件这一阶段只能在开发者模式里装本机文件夹。编辑器里的右键菜单和选中工具条、/ 菜单、面板、代码块这几处出现位置，别人的插件给 AI 加工具（现在只有受信任的插件能加），和受信任插件在软件窗口里那一半（`canvas_notes.app`）给别人用，也在以后。
