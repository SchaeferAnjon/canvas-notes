import type { PluginLogo } from '@cn/plugin-api/app'

/** 拦广告：红色八角牌加一道白杠（颜色写死：这是插件自己的标志，不跟主题变，同 Chrome 插件的图标） */
export const AdblockLogo: PluginLogo = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden className="plogo" focusable={false}>
    <path d="M6 1h6l5 5v6l-5 5H6l-5-5V6z" fill="#d93b30" />
    <path d="M5.2 9h7.6" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
)
