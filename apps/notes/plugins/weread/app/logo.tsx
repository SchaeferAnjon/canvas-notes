import type { PluginLogo } from '@cn/plugin-api/app'

/** 微信读书：棕色的一本打开的书，左页一行白字、右页一道黄色划线（这颗插件做的就是把划线带进笔记）；轮廓是书，和别的几颗方块、圆、八角都不一样 */
export const WereadLogo: PluginLogo = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden className="plogo" focusable={false}>
    <path d="M1 3.6c2.9-.5 5.6 0 8 1.4 2.4-1.4 5.1-1.9 8-1.4v11.2c-2.9-.5-5.6 0-8 1.4-2.4-1.4-5.1-1.9-8-1.4z" fill="#a4632c" />
    <path d="M9 5.2v10.4" stroke="#6e3d14" strokeWidth="1.2" />
    <path d="M3.4 8h3.4M3.4 10.6h2.6" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M11 9.2h4" stroke="#ffd23f" strokeWidth="2.6" strokeLinecap="round" />
  </svg>
)
