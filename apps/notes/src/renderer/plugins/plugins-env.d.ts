import type { CnPluginSpecApi } from '../../shared/plugin-spec'
import type { CnPluginsApi } from '../../shared/plugins'

declare global {
  interface Window {
    cnPlugins: CnPluginsApi
    cnPluginSpec: CnPluginSpecApi
  }
}
