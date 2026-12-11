/**
 * Which install instruction fits this browser (spec §11.3). Each kind maps to one instruction in InstallGuide.
 * - `ios-safari`: positively Safari on iPhone, iPod or iPad. The only kind that gets Safari's steps.
 * - `ios-other`: any other iOS browser or unmarked web view (Chrome, Edge, Firefox, Opera, Brave, DuckDuckGo…).
 * - `ios-inapp` / `android-inapp`: a social or chat app's built-in browser; it cannot install.
 * - `unknown`: anything not positively recognised; gets the instruction that is true in every browser.
 */
export type InstallPlatform =
  | 'ios-safari'
  | 'ios-other'
  | 'ios-inapp'
  | 'android-chrome'
  | 'android-samsung'
  | 'android-firefox'
  | 'android-inapp'
  | 'desktop-chromium'
  | 'desktop-safari'
  | 'desktop-firefox'
  | 'unknown'

// App markers: Facebook/Messenger, Instagram, Threads, TikTok, Snapchat, LinkedIn, X, Pinterest, Line, WeChat,
// Google app, WhatsApp, Reddit, plus a few others that tag their web view.
const IN_APP =
  /FBAN|FBAV|FB_IAB|FB4A|MetaIAB|Instagram|Barcelona|musical_ly|Bytedance|TikTok|Snapchat|LinkedInApp|Twitter|Pinterest|\bLine\/|MicroMessenger|\bGSA\/|WAiOS|WA4A|WhatsApp|Reddit\/|Discord|Telegram|KAKAOTALK/i

// Positive identification only: the exact shape Safari sends, with no extra product token. Any added token
// (CriOS, EdgiOS, FxiOS, OPT, Brave, Ddg, an app marker…) breaks the match.
const IOS_SAFARI =
  /^Mozilla\/5\.0 \((?:iPhone|iPad|iPod touch|iPod); CPU (?:iPhone )?OS \d+(?:_\d+)* like Mac OS X\) AppleWebKit\/[\d.]+ \(KHTML, like Gecko\) Version\/[\d.]+ Mobile\/\w+ Safari\/[\d.]+$/
const MAC_SAFARI = /^Mozilla\/5\.0 \(Macintosh; Intel Mac OS X \d+(?:_\d+)*\) AppleWebKit\/[\d.]+ \(KHTML, like Gecko\) Version\/(\d+)[\d.]* Safari\/[\d.]+$/
const ANDROID_CHROME = /^Mozilla\/5\.0 \(Linux; Android [^)]*\) AppleWebKit\/[\d.]+ \(KHTML, like Gecko\) Chrome\/[\d.]+ (?:Mobile )?Safari\/[\d.]+$/
const DESKTOP_CHROMIUM =
  /^Mozilla\/5\.0 \((?:Windows NT|Macintosh|X11|CrOS)[^)]*\) AppleWebKit\/537\.36 \(KHTML, like Gecko\) Chrome\/[\d.]+ Safari\/537\.36(?: Edg\/[\d.]+)?$/
const DESKTOP_FIREFOX = /^Mozilla\/5\.0 \((?:Windows NT|Macintosh|X11)[^)]*rv:[\d.]+\) Gecko\/20100101 Firefox\/[\d.]+$/

/** Which install instructions fit this browser. iPadOS reports a desktop Mac UA, so touch support gives it away. */
export function detectPlatform(ua: string, maxTouchPoints: number): InstallPlatform {
  const ipadDesktop = /Macintosh/.test(ua) && maxTouchPoints > 1
  if (/iPhone|iPad|iPod/.test(ua) || ipadDesktop) {
    if (IN_APP.test(ua)) return 'ios-inapp'
    return IOS_SAFARI.test(ua) || (ipadDesktop && MAC_SAFARI.test(ua)) ? 'ios-safari' : 'ios-other'
  }
  if (/Android/.test(ua)) {
    if (IN_APP.test(ua) || /; wv\)/.test(ua)) return 'android-inapp'
    if (/SamsungBrowser\/\d/.test(ua)) return 'android-samsung'
    if (/^Mozilla\/5\.0 \(Android [^)]*rv:[\d.]+\) Gecko\/[\d.]+ Firefox\/[\d.]+$/.test(ua)) return 'android-firefox'
    return ANDROID_CHROME.test(ua) ? 'android-chrome' : 'unknown'
  }
  if (DESKTOP_CHROMIUM.test(ua)) return 'desktop-chromium'
  if (DESKTOP_FIREFOX.test(ua)) return 'desktop-firefox'
  // File > Add to Dock arrived in Safari 17 (macOS Sonoma); older Safari gets the fallback.
  const mac = MAC_SAFARI.exec(ua)
  if (mac && Number(mac[1]) >= 17) return 'desktop-safari'
  return 'unknown'
}

/** Any iPhone or iPad browser: its Home Screen app gets separate, empty storage (spec §11.2 tab rule). */
export const isIosPlatform = (p: InstallPlatform) => p.startsWith('ios-')
