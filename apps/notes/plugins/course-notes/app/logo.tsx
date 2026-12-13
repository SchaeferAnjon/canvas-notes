import type { PluginLogo } from '@cn/plugin-api/app'
import { useId } from 'react'

const box = (size: number) => ({ width: size, height: size, viewBox: '0 0 18 18', 'aria-hidden': true, className: 'plogo', focusable: false }) as const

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
