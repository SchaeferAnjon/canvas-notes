/**
 * 设置 › 隐私和联网（方向 A 新的一页）：软件什么时候联网、联到哪，散在更新、插件、Git 几处的开关列在一起（关这里等于关那里），
 * 写明不收集使用数据。
 */
import { errText, pluginInfo, setPluginEnabled, setPluginSettings, usePlugins } from '../plugins/host'
import { Toggle, type SettingsProps } from '../Settings'
import { useT } from '../i18n'
import { Group, Lnk, Row, useSaid } from './ui'

export function PrivacyPage(props: SettingsProps) {
  const t = useT()
  const said = useSaid()
  usePlugins()
  // 移除了的插件不列（装回来才有）
  const ad = pluginInfo('adblock')
  const weread = pluginInfo('weread')
  // 微信读书的设置照它自己的写法读：没写过 sync 是开着
  const wereadSync = weread ? weread.settings.sync !== false : false
  const fail = (e: unknown) => said.say(errText(e))
  return (
    <>
      <Group title={t('联网项目')}>
        <Row id="netList">
          <Toggle
            on={props.settings.autoUpdate}
            label={t('检查更新')}
            onChange={(v) => {
              void props.onChange({ autoUpdate: v })
              said.saved(v ? t('已开启自动检查更新（与一般页为同一开关）') : t('不再自己查更新（一般页里是同一个开关）'), () => void props.onChange({ autoUpdate: !v }))
            }}
          />
        </Row>
        <Row id="netFamily">
          <Toggle
            on={props.settings.familyFetch}
            label={t('每天获取家族应用列表')}
            onChange={(v) => {
              void props.onChange({ familyFetch: v })
              said.saved(v ? t('每天检查家族是否有新应用') : t('不再从总站获取家族名单，仅使用内置名单'), () => void props.onChange({ familyFetch: !v }))
            }}
          />
        </Row>
        {ad?.installed && (
          <Row id="netAd">
            <Toggle
              on={ad.enabled}
              label={t('广告拦截规则')}
              onChange={(v) => {
                void setPluginEnabled('adblock', v).catch(fail)
                said.saved(v ? t('已开启广告拦截：访问网站时获取规则') : t('已关闭广告拦截：不再获取规则，网页不拦截广告'), () => void setPluginEnabled('adblock', !v).catch(fail))
              }}
            />
          </Row>
        )}
        {weread?.installed && (
          <Row id="netWeread" dim={!weread.enabled} desc={weread.enabled ? undefined : t('微信读书插件已关闭；可在插件页中开启')}>
            <Toggle
              on={weread.enabled && wereadSync}
              label={t('微信读书同步划线')}
              onChange={(v) => {
                if (!weread.enabled) return
                void setPluginSettings('weread', { sync: v }).catch(fail)
                said.saved(v ? t('阅读微信读书时将划线和想法同步到「阅读」') : t('不再把划线和想法同步进「阅读」'), () => void setPluginSettings('weread', { sync: !v }).catch(fail))
              }}
            />
          </Row>
        )}
        <Row id="netGit">
          <Lnk onClick={() => props.onGoRow('autoSync')}>{t('Git 和同步 ›')}</Lnk>
        </Row>
        <Row id="netAi" info />
        <Row id="netWeb" info />
      </Group>
      <Group title={t('不收集的数据')}>
        <Row id="netNone" info />
        <Row id="netMcp" info />
      </Group>
      <p className="sa-note">{t('与各处的开关同步')}</p>
    </>
  )
}
