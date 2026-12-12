/**
 * 我们自己插件的彩色图标（设计页「网页栏自己的插件」和它的 proto.html 里画的，18 格）：
 * 网页栏彩色插件那一排、小窗头、插件面板、设置 › 插件、设置整页左上角（28）都用这一颗。
 * 剪藏照 Fable 那套是绿色方块上的剪刀；视频是 Fable 那份（设计页「画布笔记插件重新设计」#icon）的紫色圆上一个播放三角加两个取景角；
 * 翻译是青绿方块上的「文 A」；拦广告是 Fable 那份的红色八角牌加一道白杠；书签管家是 Fable 那份的蓝色方块上一枚白色书签。颜色写死：这是插件自己的标志，不跟主题变（同 Chrome 插件的图标）。
 */
import { type ComponentType, useId } from 'react'

export type PluginLogo = ComponentType<{ size?: number }>

const box = (size: number) => ({ width: size, height: size, viewBox: '0 0 18 18', 'aria-hidden': true, className: 'plogo', focusable: false }) as const

export const ClipLogo: PluginLogo = ({ size = 18 }) => (
  <svg {...box(size)}>
    <rect width="18" height="18" rx="4.5" fill="#1f9d55" />
    <g fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round">
      <circle cx="5.6" cy="12.6" r="2" />
      <circle cx="12.4" cy="12.6" r="2" />
      <path d="M7 11.2L12.6 3.8M11 11.2L5.4 3.8" />
    </g>
  </svg>
)

/**
 * 视频（Fable 那份 24 格的图按 18 格画）：紫色渐变的圆，白色播放三角，左上、右下两个取景角（记下这一刻、框一块问）；
 * 深色主题下外沿一圈很淡的白边（plugins.css 的 .plogo-ring），不糊在深底上
 */
export const VideoLogo: PluginLogo = ({ size = 18 }) => {
  const id = useId()
  return (
    <svg {...box(size)}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#9068f7" />
          <stop offset="1" stopColor="#6a3fdc" />
        </linearGradient>
      </defs>
      <circle cx="9" cy="9" r="7.8" fill={`url(#${id})`} />
      <circle className="plogo-ring" cx="9" cy="9" r="7.8" fill="none" strokeWidth="0.5" />
      <g fill="none" stroke="#fff" strokeLinecap="round" strokeLinejoin="round">
        <path d="M7.5 6.2l4.5 2.8-4.5 2.8z" fill="#fff" strokeWidth="1" />
        <path d="M4.7 6.9V4.7h2.2M13.3 11.1v2.2h-2.2" strokeWidth="1.3" />
      </g>
    </svg>
  )
}

export const TranslateLogo: PluginLogo = ({ size = 18 }) => (
  <svg {...box(size)}>
    <rect width="18" height="18" rx="4.5" fill="#0f8a86" />
    <g fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3.5 5h5.5M6.2 3.6V5M8 5c-.4 2.3-1.9 4-4 5M4.8 7.2c.7 1.2 1.8 2.1 3.2 2.6" />
      <path d="M9.4 14.6l2.3-6 2.3 6M10.3 12.6h2.8" />
    </g>
  </svg>
)

export const AdblockLogo: PluginLogo = ({ size = 18 }) => (
  <svg {...box(size)}>
    <path d="M6 1h6l5 5v6l-5 5H6l-5-5V6z" fill="#d93b30" />
    <path d="M5.2 9h7.6" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
)

export const BookmarksLogo: PluginLogo = ({ size = 18 }) => (
  <svg {...box(size)}>
    <rect width="18" height="18" rx="4.5" fill="#2f86ea" />
    <path d="M5.76 3.96h6.48a.81.81 0 0 1 .81.81v9.45L9 11.61l-4.05 2.61V4.77a.81.81 0 0 1 .81-.81z" fill="#fff" />
  </svg>
)

/** 微信读书：棕色的一本打开的书，左页一行白字、右页一道黄色划线（这颗插件做的就是把划线带进笔记）；轮廓是书，和别的几颗方块、圆、八角都不一样 */
export const WereadLogo: PluginLogo = ({ size = 18 }) => (
  <svg {...box(size)}>
    <path d="M1 3.6c2.9-.5 5.6 0 8 1.4 2.4-1.4 5.1-1.9 8-1.4v11.2c-2.9-.5-5.6 0-8 1.4-2.4-1.4-5.1-1.9-8-1.4z" fill="#a4632c" />
    <path d="M9 5.2v10.4" stroke="#6e3d14" strokeWidth="1.2" />
    <path d="M3.4 8h3.4M3.4 10.6h2.6" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M11 9.2h4" stroke="#ffd23f" strokeWidth="2.6" strokeLinecap="round" />
  </svg>
)

/**
 * 课程笔记（task-29yit，照 Fable 那份「每颗轮廓、颜色都不一样，粗线或实心」补一颗，学习流程演示里那一颗按 18 格画）：
 * 玫红渐变的一页纸（右上角折起），白色实心播放三角，下面两行字。深色主题外沿一圈很淡的白边
 */
export const CourseNotesLogo: PluginLogo = ({ size = 18 }) => {
  const id = useId()
  return (
    <svg {...box(size)}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ec5f9f" />
          <stop offset="1" stopColor="#c2327a" />
        </linearGradient>
      </defs>
      <path d="M4.6 1h6.6l4.6 4.6v8.6a2.8 2.8 0 0 1-2.8 2.8H4.6a2.8 2.8 0 0 1-2.8-2.8V3.8A2.8 2.8 0 0 1 4.6 1z" fill={`url(#${id})`} />
      <path className="plogo-ring" d="M4.6 1h6.6l4.6 4.6v8.6a2.8 2.8 0 0 1-2.8 2.8H4.6a2.8 2.8 0 0 1-2.8-2.8V3.8A2.8 2.8 0 0 1 4.6 1z" fill="none" strokeWidth="0.5" />
      <path d="M5.5 4.6l4.2 2.5-4.2 2.5z" fill="#fff" stroke="#fff" strokeWidth="0.9" strokeLinejoin="round" />
      <path d="M5.3 12.1h7.2M5.3 14.4h4.3" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}
