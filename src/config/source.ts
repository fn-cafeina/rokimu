// One source speaks for the whole app: animeav1.com (SvelteKit, no Cloudflare
// challenge on the public routes).
export const SOURCE_CONFIG = {
  baseUrl: "https://animeav1.com",
} as const;

// Posters and backdrops live on the site's CDN, keyed by media id: the cover
// URL is deterministic, no scraping needed for images.
export const CDN_BASE = "https://cdn.animeav1.com";

export function coverUrl(mediaId: string | number): string {
  return `${CDN_BASE}/covers/${mediaId}.jpg`;
}

// The player page of the default server checks the Referer before serving.
export const SOURCE_REFERER = `${SOURCE_CONFIG.baseUrl}/`;

// Segment requests to the default server's CDN are rejected by its WAF unless
// they carry the fetch-metadata headers a browser would send. The user agent
// travels separately: it is the device's own, captured at boot.
export const ZILLA_FETCH_METADATA: Record<string, string> = {
  "Sec-Fetch-Dest": "empty",
  "Sec-Fetch-Mode": "cors",
  "Sec-Fetch-Site": "same-origin",
};

// Display names for the two servers the app understands. The stored preference
// keeps the site's own server ids ("HLS" | "Byse"), so nothing migrates.
export const SERVER_LABELS: Record<"HLS" | "Byse", string> = {
  HLS: "Kuro",
  Byse: "Shiro",
};

// The episode payload groups servers under a language key ("variants"). The
// site names its dub track DUB, and the dub it carries is the latino one.
export const LANGUAGE_MAP: Record<string, string> = {
  SUB: "Subtitulado",
  LAT: "Latino",
  DUB: "Latino",
  CAST: "Castellano",
  ESP: "Castellano",
};

/** The site's own status numbers, in its own order */
export const STATUS_LABELS = ["Finalizado", "Próximamente", "En emisión"] as const;

export function statusLabel(status: number | null | undefined): string {
  if (status == null || status < 0 || status >= STATUS_LABELS.length) return "";
  return STATUS_LABELS[status] ?? "";
}
