import type { PluginLogo } from '@cn/plugin-api/app'

const box = (size: number) => ({ width: size, height: size, viewBox: '0 0 18 18', 'aria-hidden': true, className: 'plogo', focusable: false }) as const

/** 剪藏：绿色方块上的剪刀（颜色写死：这是插件自己的标志，不跟主题变，同 Chrome 插件的图标） */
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
