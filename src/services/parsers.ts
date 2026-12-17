import type { AnimeDetail, AnimeRelations, Episode, RelatedAnime } from "@/types";
import { coverUrl, LANGUAGE_MAP, statusLabel } from "@/config/source";

export interface Pagination {
  page: number;
  lastPage: number;
}

/**
 * The source is a SvelteKit app: every route answers `__data.json` with a
 * devalue payload. Index 0 is the root; every integer stored inside an object
 * or array is a reference into the payload array, resolved recursively.
 */
export function decodeDevalue(payload: unknown[]): unknown {
  const resolve = (index: number, seen: ReadonlySet<number>): unknown => {
    if (seen.has(index)) return null;
    const value = payload[index];
    if (value == null || typeof value !== "object") return value;
    const next = new Set(seen);
    next.add(index);
    if (Array.isArray(value)) {
      return value.map((item) => (typeof item === "number" ? resolve(item, next) : item));
    }
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      out[key] = typeof item === "number" ? resolve(item, next) : item;
    }
    return out;
  };
  return resolve(0, new Set());
}

export interface DataNodeResult {
  root: Record<string, unknown> | null;
  /** The route itself answered 404 inside a 200 response */
  notFound: boolean;
}

/**
 * The `nodes` array carries the layout (index 1) and the page (index 2); the
 * page node holds the devalue payload or an in-band error.
 */
export function extractDataNode(body: string): DataNodeResult {
  let json: { nodes?: (Record<string, unknown> | null)[] };
  try {
    json = JSON.parse(body) as typeof json;
  } catch {
    // An HTML body here means the origin answered a challenge, not data
    throw new Error("challenge-body");
  }
  const node = json.nodes?.[2];
  if (node == null) throw new Error("data node missing");
  if (node["type"] === "error") {
    return { root: null, notFound: node["status"] === 404 };
  }
  const data = node["data"];
  if (!Array.isArray(data)) throw new Error("data payload missing");
  const root = decodeDevalue(data);
  if (root == null || typeof root !== "object") throw new Error("data root missing");
  return { root: root as Record<string, unknown>, notFound: false };
}

// --- catalog and search: both ride the same `/catalogo` payload ---

interface RawCard {
  id: unknown;
  title: unknown;
  slug: unknown;
  category?: { name?: unknown } | null;
}

function readCards(results: unknown): { id: string; title: string; slug: string; categoryName: string | null }[] {
  if (!Array.isArray(results)) return [];
  return results.flatMap((item) => {
    const card = item as RawCard | null;
    if (card == null || typeof card.slug !== "string" || typeof card.title !== "string") return [];
    const id = card.id != null ? String(card.id) : "";
    if (id === "") return [];
    const categoryName = typeof card.category?.name === "string" ? card.category.name : null;
    return [{ id, title: card.title, slug: card.slug, categoryName }];
  });
}

export function parseCatalog(root: Record<string, unknown>): { items: { id: string; title: string; slug: string; categoryName: string | null }[]; pagination: Pagination } {
  const pagination = root["pagination"] as { currentPage?: unknown; totalPages?: unknown } | null;
  const page = typeof pagination?.currentPage === "number" ? pagination.currentPage : 1;
  const lastPage = typeof pagination?.totalPages === "number" ? pagination.totalPages : 1;
  return { items: readCards(root["results"]), pagination: { page, lastPage } };
}

// --- detail ---

const RELATION_LABELS: Record<number, "prequel" | "sequel" | "related"> = {
  1: "prequel",
  2: "sequel",
};

function readRelations(raw: unknown): AnimeRelations | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const relations: AnimeRelations = { prequel: [], sequel: [], related: [] };
  for (const item of raw) {
    const relation = item as { type?: unknown; destination?: { id?: unknown; slug?: unknown; title?: unknown } | null } | null;
    const destination = relation?.destination;
    if (destination == null || typeof destination.slug !== "string" || typeof destination.title !== "string") continue;
    const id = typeof destination.id === "number" ? destination.id : Number(destination.id);
    if (!Number.isFinite(id)) continue;
    const related: RelatedAnime = {
      id,
      name: destination.title,
      poster: coverUrl(id),
      slug: destination.slug,
      type: "",
      vote_average: 0,
    };
    const key = typeof relation?.type === "number" ? RELATION_LABELS[relation.type] : undefined;
    if (key === "prequel") relations.prequel.push(related);
    else if (key === "sequel") relations.sequel.push(related);
    else relations.related.push(related);
  }
  return relations;
}

export function parseDetail(root: Record<string, unknown>, slug: string): AnimeDetail {
  const media = root["media"] as Record<string, unknown> | null;
  if (media == null) throw new Error("media missing");
  const id = typeof media["id"] === "number" ? media["id"] : Number(media["id"]);
  const image = Number.isFinite(id) ? coverUrl(id) : "";

  const genres: string[] = Array.isArray(media["genres"])
    ? media["genres"].flatMap((genre) => {
        const name = (genre as { name?: unknown } | null)?.name;
        return typeof name === "string" ? [name] : [];
      })
    : [];

  const episodes: Episode[] = Array.isArray(media["episodes"])
    ? media["episodes"].flatMap((item) => {
        const episode = item as { id?: unknown; number?: unknown } | null;
        if (episode == null || !Number.isFinite(Number(episode.number))) return [];
        const number = String(episode.number);
        return [{ id: String(episode.id ?? number), number, url: `/media/${slug}/${number}` }];
      })
    : [];

  return {
    title: typeof media["title"] === "string" ? media["title"] : "",
    image,
    synopsis: typeof media["synopsis"] === "string" ? media["synopsis"].trim() : "",
    banner: image,
    status: statusLabel(typeof media["status"] === "number" ? media["status"] : null),
    genres,
    episodes,
    relations: readRelations(media["relations"]),
    url: slug,
  };
}

// --- episode servers ---

interface RawEmbed {
  server?: unknown;
  url?: unknown;
}

/**
 * The payload groups the embeds under a language key (`variants` names them).
 * Only the two understood servers ride the ladder; the rest stay out until
 * their player is understood.
 */
export function parseEpisodeServers(root: Record<string, unknown>): { id: string; title: string; url: string; language: string }[] {
  const embeds = root["embeds"] as Record<string, unknown> | null;
  if (embeds == null) return [];
  const servers: { id: string; title: string; url: string; language: string }[] = [];
  for (const [variant, list] of Object.entries(embeds)) {
    if (!Array.isArray(list)) continue;
    const language = LANGUAGE_MAP[variant] ?? variant;
    for (const item of list) {
      const embed = item as RawEmbed | null;
      const server = embed?.server;
      if (server !== "HLS" && server !== "Byse") continue;
      if (typeof embed?.url !== "string" || embed.url === "") continue;
      servers.push({ id: `${server}_${variant}`, title: server, url: embed.url, language });
    }
  }
  return servers;
}
