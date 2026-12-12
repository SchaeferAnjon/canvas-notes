/**
 * 我们自己插件的彩色图标（设计页「网页栏自己的插件」和它的 proto.html 里画的，18 格）：
 * 网页栏彩色插件那一排、小窗头、插件面板、设置 › 插件、设置整页左上角（28）都用这一颗。
 * 剪藏照 Fable 那套是绿色方块上的剪刀；视频和翻译是靛蓝方块上的屏幕和两行字幕；双语翻译（合成视频和翻译之前）是青绿方块上的「文 A」；
 * 拦广告是 Fable 那份的红色八角牌加一道白杠。颜色写死：这是插件自己的标志，不跟主题变（同 Chrome 插件的图标）。
 */
import type { ComponentType } from 'react'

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

export const VideoTranslateLogo: PluginLogo = ({ size = 18 }) => (
  <svg {...box(size)}>
    <rect width="18" height="18" rx="4.5" fill="#4f46c8" />
    <g fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round">
      <rect x="3" y="4" width="12" height="9.5" rx="1.8" />
      <path d="M5.6 10.6h3.4M10.6 10.6h1.8" />
    </g>
    <path d="M7.6 6v3l2.6-1.5z" fill="#fff" />
  </svg>
)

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
