/** 站内 UI / 浏览器图标内联为本地 data URI，不发起网络请求；桌面 PWA 图标见 /pwa/ */
import { APP_ICON_DATA } from './appIconData.js'

export const APP_ICON_URL = APP_ICON_DATA

export function isAppIconUrl(url) {
  const s = String(url || '')
  return s === APP_ICON_URL || s.startsWith('data:image/png;base64,') || s.startsWith('/icon.png')
}
