/**
 * 地址框左边「查看网站信息」点开的那一块（照 Chrome 地址框左边那颗，task-xk3cn 做法 1）：网站的域名、连接安不安全。
 * 贴在按钮下面、左边对齐；点外面、Esc 收起（网页面板的 useDismiss）。
 */
import { Codicon } from '@cn/design'
import { Popover } from '../shell/Shell'

export function SiteInfo(props: { anchor: HTMLElement; url: string; onClose(): void }) {
  let host = props.url
  try {
    host = new URL(props.url).hostname
  } catch {
    // 不是网址：照原样写
  }
  const secure = props.url.startsWith('https:')
  return (
    <Popover anchor={props.anchor} label="网站信息" className="siteinfo" gap={6} onClose={props.onClose}>
      <div className="si-host truncate">{host}</div>
      <div className={'si-row' + (secure ? '' : ' bad')}>
        <Codicon name={secure ? 'lock' : 'warning'} size={14} />
        <span>{secure ? '连接是安全的' : '连接不安全'}</span>
      </div>
    </Popover>
  )
}
