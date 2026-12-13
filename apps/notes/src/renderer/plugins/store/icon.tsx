import { Codicon } from '@cn/design'
import type { CatalogItem } from '../../../shared/plugin-catalog'
import { pluginLogo } from '../spec/trusted-app-more'

/** 货架卡片、详情页上插件的彩色图标：自带的用它自己的 logo，即将推出的用目录里的图 */
export function ShelfIcon({ x, size }: { x: CatalogItem; size: number }) {
  const Logo = pluginLogo(x.id)
  return (
    <span className="plug-ic wxp-ic logo pst-ic" style={{ width: size, height: size }}>
      {Logo ? <Logo size={size} /> : x.icon ? <img src={x.icon} width={size} height={size} alt="" draggable={false} /> : <Codicon name="extensions" size={20} />}
    </span>
  )
}
