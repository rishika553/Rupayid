// The share link must open on any phone, so never use the LAN dev URL here. Default is the live
// customer web app; rupayaid.com is a separate marketing site with no /login route.
const SHARE_BASE_URL = (process.env.EXPO_PUBLIC_SHARE_URL || 'https://rupayaidwebappp.vercel.app').replace(/\/+$/, '');

export function referralInviteUrl(code: string): string {
  return `${SHARE_BASE_URL}/login?ref=${encodeURIComponent(code)}`;
}

export function referralInviteMessage(code: string): string {
  return `Join RupayAid with my referral code ${code}\n${referralInviteUrl(code)}`;
}
