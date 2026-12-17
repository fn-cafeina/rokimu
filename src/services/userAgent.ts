// The device's own WebView user agent, captured once. Every request to the
// source and its stream hosts goes out with the UA the phone really carries,
// so the traffic looks like the browser it claims to be. Until the probe
// reports (or if it never does), a plausible Android Chrome UA stands in.

let deviceUserAgent: string | null = null;

const FALLBACK_USER_AGENT =
  "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

export function setDeviceUserAgent(ua: string): void {
  const trimmed = ua.trim();
  if (trimmed !== "") deviceUserAgent = trimmed;
}

export function currentUserAgent(): string {
  return deviceUserAgent ?? FALLBACK_USER_AGENT;
}
