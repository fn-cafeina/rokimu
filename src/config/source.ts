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
// they carry the fetch-metadata headers a browser would send.
export const ZILLA_SEGMENT_HEADERS: Record<string, string> = {
  "Sec-Fetch-Dest": "empty",
  "Sec-Fetch-Mode": "cors",
  "Sec-Fetch-Site": "same-origin",
};

export const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

// The episode payload groups servers under a language key ("variants").
export const LANGUAGE_MAP: Record<string, string> = {
  SUB: "Subtitulado",
  LAT: "Latino",
  CAST: "Castellano",
  ESP: "Castellano",
};

/** The site's own status numbers, in its own order */
export const STATUS_LABELS = ["Finalizado", "Próximamente", "En emisión"] as const;

export function statusLabel(status: number | null | undefined): string {
  if (status == null || status < 0 || status >= STATUS_LABELS.length) return "";
  return STATUS_LABELS[status] ?? "";
}
