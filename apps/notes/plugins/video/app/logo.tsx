import type { PluginLogo } from '@cn/plugin-api/app'
import { useId } from 'react'

const box = (size: number) => ({ width: size, height: size, viewBox: '0 0 18 18', 'aria-hidden': true, className: 'plogo', focusable: false }) as const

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
