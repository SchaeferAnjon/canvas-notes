/**
 * chrome.privacy 的各项和 Chrome 的默认值（Mac 上的 Chrome）：主进程 main/web/ext-api/privacy.ts 回值，
 * 插件那边的预加载 preload/ext-api.ts 照这张表搭出 chrome.privacy.network / services / websites。
 */
export const PRIVACY_DEFAULTS: Record<string, unknown> = {
  'network.networkPredictionEnabled': true,
  'network.webRTCIPHandlingPolicy': 'default',
  'services.alternateErrorPagesEnabled': false,
  'services.autofillEnabled': true,
  'services.autofillAddressEnabled': true,
  'services.autofillCreditCardEnabled': true,
  'services.passwordSavingEnabled': true,
  'services.safeBrowsingEnabled': true,
  'services.safeBrowsingExtendedReportingEnabled': false,
  'services.searchSuggestEnabled': true,
  'services.spellingServiceEnabled': false,
  'services.translationServiceEnabled': true,
  'websites.thirdPartyCookiesAllowed': true,
  'websites.hyperlinkAuditingEnabled': true,
  'websites.referrersEnabled': true,
  'websites.doNotTrackEnabled': false,
  'websites.protectedContentEnabled': true,
  'websites.topicsEnabled': true,
  'websites.fledgeEnabled': true,
  'websites.adMeasurementEnabled': true,
  'websites.relatedWebsiteSetsEnabled': true,
}

/**
 * 内置浏览器本来就没有的功能：如实回它们现在的样子（没有就是 false），插件改不了（levelOfControl: not_controllable）。
 * 网络预测（预连接）Electron 照 Chromium 默认开着，算有、改不了。
 */
export const PRIVACY_NOT_AVAILABLE: Record<string, unknown> = {
  'network.networkPredictionEnabled': true,
  'services.alternateErrorPagesEnabled': false,
  'services.autofillEnabled': false,
  'services.autofillAddressEnabled': false,
  'services.autofillCreditCardEnabled': false,
  'services.passwordSavingEnabled': false,
  'services.safeBrowsingEnabled': false,
  'services.safeBrowsingExtendedReportingEnabled': false,
  'services.searchSuggestEnabled': false,
  'services.spellingServiceEnabled': false,
  'services.translationServiceEnabled': false,
  'websites.protectedContentEnabled': false,
  'websites.topicsEnabled': false,
  'websites.fledgeEnabled': false,
  'websites.adMeasurementEnabled': false,
  'websites.relatedWebsiteSetsEnabled': false,
}
