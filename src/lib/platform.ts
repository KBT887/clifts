export type InstallPlatform = 'ios-safari' | 'ios-inapp' | 'other'

// In-app browsers on iOS cannot add to the Home Screen; the user has to open the page in Safari.
const IOS_IN_APP = /FBAN|FBAV|FB_IAB|Instagram|musical_ly|TikTok|BytedanceWebview|Snapchat|LinkedInApp|Twitter|Line\/|MicroMessenger|Pinterest|GSA\//

/** Which install instructions fit this browser. iPadOS reports a desktop Mac UA, so touch support gives it away. */
export function detectPlatform(ua: string, maxTouchPoints: number): InstallPlatform {
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1)
  if (!ios) return 'other'
  return IOS_IN_APP.test(ua) ? 'ios-inapp' : 'ios-safari'
}
