import { count, type Table } from '../core'

/** 右栏网页（renderer/WebPanel.tsx）：顶上那一排、地址框、标签右键、「⋯」菜单、新标签页的说明（task-99etn） */
export const WEB: Table = {
  // 顶上那一排、地址框
  '网页（收起）': 'Web (collapsed)',
  '点开：地址、标签、视频条都出来': 'Expand to show the address bar, tabs, and video bar',
  查看网站信息: 'View site information',
  输入网址或要搜的词: 'Search or URL',
  点一下改地址: 'Click to edit the address',
  修改书签: 'Edit bookmark',
  '更多：这一页、书签、浏览器': 'More: this page, bookmarks, browser',
  '打开配对的笔记{name}': 'Open paired note {name}',
  '打开配对的笔记：{names}': 'Open paired notes: {names}',
  '和中间这篇配成一对…': 'Pair with the open note…',
  '好，以后从这里接着读': 'Reading position moved here',
  '顶上收成一行 · 记住了，下次打开还是这样': 'Toolbar collapsed · stays this way next time',
  '顶上展开 · 记住了': 'Toolbar expanded',
  // 标签右键
  在下方新建标签页: 'New tab below',
  复制标签页: 'Duplicate tab',
  在中间开成一页: 'Open in center',
  关闭其他标签页: 'Close other tabs',
  关闭下方的标签页: 'Close tabs below',
  // 网页改了版、上次那段找不到
  '找不到上次那段：网页已改版。': 'Can’t find where you left off: the page has changed.',
  '按上次的位置停在了差不多的地方。上次那段是「{text}」': 'Stopped at about the same place. You left off at “{text}”',
  就从这里读: 'Read from here',
  关闭这一句: 'Dismiss',
  // 新标签页上的说明
  '输入网址打开网页。选中一段文字即可剪藏到笔记；网页中的图片可直接拖到白板上。': 'Enter an address to open a page. Select text to clip it to a note; drag images from the page onto a board.',
  '新标签页默认显示书签管家（BookmarkKeeper）的主页，但内置文件缺失（安装包不完整，请重新安装应用）。':
    'New tabs show the BookmarkKeeper home page, but its built-in files are missing (the install is incomplete; reinstall the app).',
  '网站需要登录时，先点右上角「⋯」中的「导入 Chrome 登录」，导入 Chrome 的登录状态。': 'If a site needs you to sign in, choose “Import Chrome sign-ins” from “⋯” at the top right.',
  // 书签的三个根文件夹（给书签管家几页看的名字，照 Chrome 的叫法；main/web/bookmarkkeeper/bookmark-tree.ts）
  书签栏: 'Bookmarks bar',
  其他书签: 'Other bookmarks',
  移动设备书签: 'Mobile bookmarks',
  // 「⋯」菜单
  加书签: 'Add bookmark',
  '已添加书签 · 编辑标签和备注': 'Bookmarked · edit tags and notes',
  取消书签: 'Remove bookmark',
  '书签和历史…': 'Bookmarks and history…',
  显示书签栏: 'Show bookmarks bar',
  '插件…': 'Plugins…',
  '导入 Chrome 登录…': 'Import Chrome sign-ins…',
  网页占满: 'Fill window with web page',
  收起顶上: 'Collapse toolbar',
  书签栏里的书签: 'Bookmarks bar',
  '点眼睛藏起不用的，拖着在组里换顺序': 'Click the eye to hide an item; drag to reorder within a group',
  书签: 'Bookmarks',
  浏览器: 'Browser',
  '恢复「{name}」': 'Show “{name}”',
  '藏起「{name}」': 'Hide “{name}”',
  '一直在：从这里回到调整': 'Always shown: the way back to Customize',
  '网页「⋯」里藏起了 {n} 样': (p) => `${count(p.n, 'item')} hidden in the web “⋯” menu`,
  '网页「⋯」还是全部都在': 'All items shown in the web “⋯” menu',
  调整: 'Customize',
  '调整这个菜单…': 'Customize this menu…',
  网页设置: 'Web settings',
  '网页设置…': 'Web settings…',
}
