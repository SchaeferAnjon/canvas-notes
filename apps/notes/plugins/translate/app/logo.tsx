import type { PluginLogo } from '@cn/plugin-api/app'

export const TranslateLogo: PluginLogo = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden className="plogo" focusable={false}>
    <rect width="18" height="18" rx="4.5" fill="#0f8a86" />
    <g fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3.5 5h5.5M6.2 3.6V5M8 5c-.4 2.3-1.9 4-4 5M4.8 7.2c.7 1.2 1.8 2.1 3.2 2.6" />
      <path d="M9.4 14.6l2.3-6 2.3 6M10.3 12.6h2.8" />
    </g>
  </svg>
)
