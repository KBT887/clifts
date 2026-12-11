import type { InstallPlatform } from './platform'

/**
 * Spec §11.3 table: one real user agent per browser family and the instruction it must get.
 * Sources: IAS = inapp-spy test fixtures (github.com/shalanah/inapp-spy, src/tests), DA = DeviceAtlas
 * "2025 list of mobile browser user agent strings", PIN = Pinterest Help "test your site" (help.pinterest.com/en/node/4225),
 * MS = Microsoft Learn "Detect Microsoft Edge from your website".
 * `touch` is navigator.maxTouchPoints (iPadOS hides behind a Mac UA; only touch tells it apart).
 */
export interface UaRow {
  name: string
  ua: string
  touch: number
  expect: InstallPlatform
  source: 'IAS' | 'DA' | 'PIN' | 'MS' | 'none'
}

export const UA_TABLE: UaRow[] = [
  // iOS / iPadOS Safari: the only rows that get Safari's steps
  { name: 'Safari, iPhone (iOS 18)', touch: 5, expect: 'ios-safari', source: 'IAS', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1' },
  { name: 'Safari, iPhone (iOS 26, frozen OS token)', touch: 5, expect: 'ios-safari', source: 'DA', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6.1 Mobile/15E148 Safari/604.1' },
  { name: 'Safari, iPad (mobile UA)', touch: 5, expect: 'ios-safari', source: 'IAS', ua: 'Mozilla/5.0 (iPad; CPU OS 10_3_1 like Mac OS X) AppleWebKit/603.1.30 (KHTML, like Gecko) Version/10.0 Mobile/14E304 Safari/602.1' },
  { name: 'Safari, iPadOS (desktop UA + touch)', touch: 5, expect: 'ios-safari', source: 'IAS', ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15' },

  // Other iOS browsers: share-menu steps, Safari as the way out
  { name: 'Chrome, iPhone', touch: 5, expect: 'ios-other', source: 'DA', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_6_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/153.0.8010.24 Mobile/15E148 Safari/604.1' },
  { name: 'Chrome, iPad', touch: 5, expect: 'ios-other', source: 'IAS', ua: 'Mozilla/5.0 (iPad; CPU OS 10_3_1 like Mac OS X) AppleWebKit/602.1.50 (KHTML, like Gecko) CriOS/58.0.3029.83 Mobile/14E304 Safari/602.1' },
  { name: 'Firefox, iPhone', touch: 5, expect: 'ios-other', source: 'DA', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/155.0 Mobile/15E148 Safari/604.1' },
  { name: 'Edge, iPhone', touch: 5, expect: 'ios-other', source: 'DA', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_6_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) EdgiOS/153.0.4234.32 Version/26.0 Mobile/15E148 Safari/604.1' },
  { name: 'Opera, iPhone', touch: 5, expect: 'ios-other', source: 'DA', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6 Mobile/15E148 Safari/604.1 OPT/6.7.2' },
  { name: 'DuckDuckGo, iPhone', touch: 5, expect: 'ios-other', source: 'DA', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6 Mobile/15E148 Safari/604.1 Ddg/26.6' },
  { name: 'Brave, iPhone', touch: 5, expect: 'ios-other', source: 'DA', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6 Mobile/15E148 Safari/604.1 Brave' },
  { name: 'Yandex, iPhone', touch: 5, expect: 'ios-other', source: 'DA', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_6_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 YaBrowser/26.8.4.594.10 SA/3 Mobile/15E148 Safari/604.1' },
  { name: 'Ecosia, iPhone', touch: 5, expect: 'ios-other', source: 'DA', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_6_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6.1 Mobile/15E148 Safari/604.1 (Ecosia ios@12.5.0.3262)' },
  // No marker at all (Gmail, Discord, Telegram-style web views): fallback-style iOS line, never Safari's steps
  { name: 'Unmarked web view, iPhone', touch: 5, expect: 'ios-other', source: 'DA', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148' },
  { name: 'Unmarked web view, iPad', touch: 5, expect: 'ios-other', source: 'DA', ua: 'Mozilla/5.0 (iPad; CPU OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148' },

  // iOS in-app browsers: open in Safari first
  { name: 'Facebook, iPhone', touch: 5, expect: 'ios-inapp', source: 'DA', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_6_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/23G83 Safari/604.1 [FBAN/FBIOS;FBAV/577.1.0.69.74;FBBV/1058113930;FBDV/iPhone18,2;FBMD/iPhone;FBSN/iOS;FBSV/26.6.1;FBSS/3;FBID/phone;FBLC/en_US;FBOP/5;FBRV/1062855898;IABMV/1]' },
  { name: 'Facebook (MetaIAB), iPhone', touch: 5, expect: 'ios-inapp', source: 'IAS', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22G100 Safari/604.1 MetaIAB Facebook' },
  { name: 'Messenger, iPhone', touch: 5, expect: 'ios-inapp', source: 'IAS', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 10_2_1 like Mac OS X) AppleWebKit/602.4.6 (KHTML, like Gecko) Mobile/14D27 {useragents: [FBAN/MessengerForiOS;FBAV/117.0.0.36.70;FBBV/57539258;FBDV/iPhone7,2;FBMD/iPhone;FBSN/iOS;FBSV/10.2.1;FBSS/2;FBCR/;FBID/phone;FBLC/zh_TW;FBOP/5;FBRV/0]' },
  { name: 'Instagram, iPhone', touch: 5, expect: 'ios-inapp', source: 'IAS', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22F76 Instagram 393.1.0.36.70 (iPhone15,3; iOS 18_5; en_US; en; scale=3.00; 1290x2796; IABMV/1; 776538208) Safari/604.1)' },
  { name: 'TikTok, iPhone', touch: 5, expect: 'ios-inapp', source: 'IAS', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari/604.1 musical_ly_41.9.0' },
  { name: 'Snapchat, iPhone', touch: 5, expect: 'ios-inapp', source: 'IAS', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_3_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.3.1 Mobile/15E148 Snapchat/12.72.0.39 (like Safari/8617.2.4.10.8, panda)' },
  { name: 'LinkedIn, iPhone', touch: 5, expect: 'ios-inapp', source: 'IAS', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 {useragents: [LinkedInApp]/9.30.1753' },
  { name: 'X (Twitter), iPhone', touch: 5, expect: 'ios-inapp', source: 'IAS', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 10_2_1 like Mac OS X) AppleWebKit/602.3.12 (KHTML, like Gecko) Mobile/14D27 Twitter for iPhone' },
  { name: 'Pinterest, iPhone', touch: 5, expect: 'ios-inapp', source: 'PIN', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Pinterest/iOS' },
  { name: 'Line, iPhone', touch: 5, expect: 'ios-inapp', source: 'IAS', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 10_2_1 like Mac OS X) AppleWebKit/602.4.6 (KHTML, like Gecko) Mobile/14D27 Safari Line/7.3.2' },
  { name: 'WeChat, iPhone', touch: 5, expect: 'ios-inapp', source: 'IAS', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 10_2_1 like Mac OS X) AppleWebKit/602.4.6 (KHTML, like Gecko) Mobile/14D27 MicroMessenger/6.5.8 NetType/WIFI Language/zh_CN' },
  { name: 'Google app (GSA), iPhone', touch: 5, expect: 'ios-inapp', source: 'IAS', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/334.0.674067880 Mobile/15E148 Safari/604.1' },
  { name: 'WhatsApp, iPhone', touch: 5, expect: 'ios-inapp', source: 'IAS', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0.1 Mobile/15E148 Safari/604.1 [WAiOS/2.25.31]' },
  { name: 'Messenger, iPad', touch: 5, expect: 'ios-inapp', source: 'IAS', ua: 'Mozilla/5.0 (iPad; CPU OS 10_3_1 like Mac OS X) AppleWebKit/603.1.30 (KHTML, like Gecko) Mobile/14E304 {useragents: [FBAN/MessengerForiOS;FBAV/117.0.0.36.70;FBBV/57539258;FBDV/iPad4,4;FBMD/iPad;FBSN/iOS;FBSV/10.3.1;FBSS/2;FBCR/;FBID/tablet;FBLC/zh_TW;FBOP/5;FBRV/0]' },

  // Android browsers
  { name: 'Chrome, Android phone (Brave and Vivaldi send the same UA)', touch: 5, expect: 'android-chrome', source: 'DA', ua: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Mobile Safari/537.36' },
  { name: 'Chrome, Android tablet', touch: 5, expect: 'android-chrome', source: 'DA', ua: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36' },
  { name: 'Samsung Internet', touch: 5, expect: 'android-samsung', source: 'DA', ua: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/30.0 Chrome/143.0.0.0 Mobile Safari/537.36' },
  { name: 'Firefox, Android', touch: 5, expect: 'android-firefox', source: 'DA', ua: 'Mozilla/5.0 (Android 16; Mobile; rv:155.0) Gecko/155.0 Firefox/155.0' },
  { name: 'Edge, Android', touch: 5, expect: 'unknown', source: 'DA', ua: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Mobile Safari/537.36 EdgA/152.0.0.0' },
  { name: 'Opera, Android', touch: 5, expect: 'unknown', source: 'DA', ua: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Mobile Safari/537.36 OPR/101.0.0.0' },
  { name: 'DuckDuckGo, Android', touch: 5, expect: 'unknown', source: 'DA', ua: 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/151.0.7922.199 Mobile DuckDuckGo/5 Safari/537.36' },
  { name: 'Xiaomi browser, Android', touch: 5, expect: 'unknown', source: 'DA', ua: 'Mozilla/5.0 (Linux; Android 16; Redmi 14C Build/BP2A.250605.031.A3) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.7049.79 Mobile Safari/537.36 XiaoMi/MiuiBrowser/14.62.1-gn' },

  // Android in-app browsers: open in the real browser first
  { name: 'Facebook, Android', touch: 5, expect: 'android-inapp', source: 'IAS', ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240905.003; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.6723.83 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/488.0.0.62.79;IABMV/1;]' },
  { name: 'Messenger, Android', touch: 5, expect: 'android-inapp', source: 'IAS', ua: 'Mozilla/5.0 (Linux; Android 6.0.1; D6653 Build/23.5.A.0.575; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/58.0.3029.83 Mobile Safari/537.36 {useragents: [FB_IAB/MESSENGER;FBAV/118.0.0.19.82;]' },
  { name: 'Instagram, Android', touch: 5, expect: 'android-inapp', source: 'IAS', ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240905.003; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.6723.58 Mobile Safari/537.36 Instagram 355.1.0.44.103 Android (34/14; 420dpi; 1080x2205; Google/google; Pixel 8; shiba; shiba; en_US; 658190016)' },
  { name: 'Threads, Android', touch: 5, expect: 'android-inapp', source: 'IAS', ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240905.003; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.6723.58 Mobile Safari/537.36 Barcelona 355.0.0.39.109 Android (34/14; 420dpi; 1080x2205; Google/google; Pixel 8; shiba; shiba; en_US; 657318936)' },
  { name: 'TikTok, Android', touch: 5, expect: 'android-inapp', source: 'IAS', ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UQ1A.240105.004; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/121.0.6167.143 Mobile Safari/537.36 musical_ly_2023303040 JsSdk/1.0 NetType/WIFI Channel/googleplay AppName/musical_ly app_version/33.3.4 ByteLocale/en ByteFullLocale/en Region/US AppId/1233 Spark/1.5.0.5-alpha.2 AppVersion/33.3.4 BytedanceWebview/d8a21c6' },
  { name: 'Line, Android', touch: 5, expect: 'android-inapp', source: 'IAS', ua: 'Mozilla/5.0 (Linux; Android 6.0.1; D6653 Build/23.5.A.0.575; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/58.0.3029.83 Mobile Safari/537.36 Line/7.4.0/IAB' },
  { name: 'WeChat, Android', touch: 5, expect: 'android-inapp', source: 'IAS', ua: 'Mozilla/5.0 (Linux; Android 6.0.1; D6653 Build/23.5.A.0.575; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/58.0.3029.83 Mobile Safari/537.36 MicroMessenger/6.5.7.1041 NetType/WIFI Language/zh_TW' },
  { name: 'Reddit, Android', touch: 5, expect: 'android-inapp', source: 'IAS', ua: 'Mozilla/5.0 (Linux; Android 15; 23129RN51X Build/AP3A.240905.015.A2; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/148.0.7778.215 Mobile Safari/537.36 Reddit/Version 2026.23.0/Build 2623040/Android 15' },
  { name: 'WhatsApp, Android', touch: 5, expect: 'android-inapp', source: 'IAS', ua: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.7390.124 Mobile Safari/537.36 [WA4A/2.25.32.75;]' },
  { name: 'Unmarked WebView, Android', touch: 5, expect: 'android-inapp', source: 'DA', ua: 'Mozilla/5.0 (Linux; Android 16; SM-A566B Build/BP4A.251205.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/151.0.7922.199 Mobile Safari/537.36' },

  // Desktop
  { name: 'Chrome, Mac', touch: 0, expect: 'desktop-chromium', source: 'IAS', ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36' },
  { name: 'Chrome, Windows', touch: 0, expect: 'desktop-chromium', source: 'IAS', ua: 'Mozilla/5.0 (Windows NT 6.1; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/58.0.3029.110 Safari/537.36' },
  { name: 'Chrome, Linux', touch: 0, expect: 'desktop-chromium', source: 'IAS', ua: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/60.0.3100.0 Safari/537.36' },
  { name: 'Edge, Windows', touch: 0, expect: 'desktop-chromium', source: 'MS', ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0' },
  { name: 'Safari 26, Mac', touch: 0, expect: 'desktop-safari', source: 'IAS', ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0.1 Safari/605.1.15' },
  { name: 'Safari 17, Mac (real Mac, no touch)', touch: 0, expect: 'desktop-safari', source: 'IAS', ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15' },
  { name: 'Firefox, Mac', touch: 0, expect: 'desktop-firefox', source: 'IAS', ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:141.0) Gecko/20100101 Firefox/141.0' },
  { name: 'Firefox, Windows', touch: 0, expect: 'desktop-firefox', source: 'IAS', ua: 'Mozilla/5.0 (Windows NT 6.1; WOW64; rv:53.0) Gecko/20100101 Firefox/53.0' },
  { name: 'Firefox, Linux', touch: 0, expect: 'desktop-firefox', source: 'IAS', ua: 'Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:53.0) Gecko/20100101 Firefox/53.0' },
  { name: 'Legacy Edge (EdgeHTML), Windows', touch: 0, expect: 'unknown', source: 'MS', ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/70.0.3538.102 Safari/537.36 Edge/18.19582' },
  { name: 'Internet Explorer 11', touch: 0, expect: 'unknown', source: 'IAS', ua: 'Mozilla/5.0 (Windows NT 6.1; WOW64; Trident/7.0; rv:11.0) like Gecko' },
  { name: 'Empty user agent', touch: 0, expect: 'unknown', source: 'none', ua: '' },
]

/**
 * Cases a user agent cannot tell apart (spec §11.3 honest floor). Listed, never guessed.
 * - SFSafariViewController (X/Twitter, Telegram and others on iOS) sends Safari's exact UA: gets Safari's steps.
 * - Android Custom Tabs (Gmail, Discord, Telegram) send Chrome's exact UA: gets Chrome's line, which says to open in Chrome first.
 * - Brave and Vivaldi on Android send Chrome's exact UA: Chrome's line is true for both.
 * - Which Safari toolbar layout is on (iOS 26 Compact vs Bottom/Top): the Safari steps cover both.
 */
