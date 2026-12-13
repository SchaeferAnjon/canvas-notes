import type { PluginLogo } from '@cn/plugin-api/app'

/** 书签管家：Fable 那份的蓝色方块上一枚白色书签（颜色写死：插件自己的标志，不跟主题变） */
export const BookmarksLogo: PluginLogo = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden className="plogo" focusable={false}>
    <rect width="18" height="18" rx="4.5" fill="#2f86ea" />
    <path d="M5.76 3.96h6.48a.81.81 0 0 1 .81.81v9.45L9 11.61l-4.05 2.61V4.77a.81.81 0 0 1 .81-.81z" fill="#fff" />
  </svg>
)
