export interface MasterVariant {
  quality: string;
  height: number;
  bandwidth: number;
  url: string;
}

export function parseMaster(body: string, baseUrl: string): MasterVariant[] {
  const result: MasterVariant[] = [];
  let info: { height: number; bw: number } | null = null;
  for (const line of body.split("\n")) {
    const t = line.trim();
    if (t.startsWith("#EXT-X-STREAM-INF:")) {
      const h = t.match(/RESOLUTION=(\d+)x(\d+)/);
      const b = t.match(/BANDWIDTH=(\d+)/);
      const height = h?.[2];
      const bw = b?.[1];
      info = { height: height != null ? parseInt(height, 10) : 0, bw: bw != null ? parseInt(bw, 10) : 0 };
    } else if (t !== "" && !t.startsWith("#") && info) {
      const url = t.startsWith("http") ? t : new URL(t, baseUrl).href;
      result.push({
        quality: info.height !== 0 ? `${info.height}p` : `bw-${info.bw}`,
        height: info.height,
        bandwidth: info.bw,
        url,
      });
      info = null;
    }
  }
  return result;
}

/** Highest resolution wins; with no RESOLUTION in the master, highest bandwidth does. */
export function bestStream(streams: MasterVariant[]): MasterVariant | null {
  if (streams.length === 0) return null;
  return streams.reduce((best, s) => {
    if (s.height !== best.height) return s.height > best.height ? s : best;
    return s.bandwidth > best.bandwidth ? s : best;
  });
}
