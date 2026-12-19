// One route carries every filter: `/catalogo` reads `genre`, `category`,
// `status`, `minYear`/`maxYear`, `letter` and `page` server-side and they
// combine. The search uses the same route with `search`, so text and filters
// share one grid and one pagination.
const BROWSE = {
  home: "/catalogo",
};

export interface BrowseFilter {
  genre: string | null;
  type: string | null;
  status: string | null;
  year: number | null;
}

export const EMPTY_FILTER: BrowseFilter = { genre: null, type: null, status: null, year: null };

export interface BrowseOption {
  value: string;
  label: string;
}

/** `category` values, as the site's own select uses the slugs */
export const BROWSE_TYPES: BrowseOption[] = [
  { value: "tv-anime", label: "Serie" },
  { value: "pelicula", label: "Película" },
  { value: "especial", label: "Especial" },
  { value: "ova", label: "Ova" },
  { value: "ona", label: "Ona" },
];

/** `status` values: the site echoes its own names back in the data payload */
export const BROWSE_STATUSES: BrowseOption[] = [
  { value: "finalizado", label: "Finalizado" },
  { value: "emision", label: "En Emisión" },
  { value: "proximamente", label: "Próximamente" },
];

/** The site's own genre list, slug by slug */
export const GENRES: BrowseOption[] = [
  { value: "accion", label: "Acción" },
  { value: "aventura", label: "Aventura" },
  { value: "ciencia-ficcion", label: "Ciencia Ficción" },
  { value: "comedia", label: "Comedia" },
  { value: "deportes", label: "Deportes" },
  { value: "drama", label: "Drama" },
  { value: "fantasia", label: "Fantasía" },
  { value: "misterio", label: "Misterio" },
  { value: "recuentos-de-la-vida", label: "Recuentos de la Vida" },
  { value: "romance", label: "Romance" },
  { value: "seinen", label: "Seinen" },
  { value: "shoujo", label: "Shoujo" },
  { value: "shounen", label: "Shounen" },
  { value: "sobrenatural", label: "Sobrenatural" },
  { value: "suspenso", label: "Suspenso" },
  { value: "terror", label: "Terror" },
  { value: "antropomorfico", label: "Antropomórfico" },
  { value: "artes-marciales", label: "Artes Marciales" },
  { value: "carreras", label: "Carreras" },
  { value: "detectives", label: "Detectives" },
  { value: "ecchi", label: "Ecchi" },
  { value: "elenco-adulto", label: "Elenco Adulto" },
  { value: "escolares", label: "Escolares" },
  { value: "espacial", label: "Espacial" },
  { value: "gore", label: "Gore" },
  { value: "gourmet", label: "Gourmet" },
  { value: "harem", label: "Harem" },
  { value: "historico", label: "Histórico" },
  { value: "idols-hombre", label: "Idols (Hombre)" },
  { value: "idols-mujer", label: "Idols (Mujer)" },
  { value: "infantil", label: "Infantil" },
  { value: "isekai", label: "Isekai" },
  { value: "josei", label: "Josei" },
  { value: "juegos-estrategia", label: "Juegos Estrategia" },
  { value: "mahou-shoujo", label: "Mahou Shoujo" },
  { value: "mecha", label: "Mecha" },
  { value: "militar", label: "Militar" },
  { value: "mitologia", label: "Mitología" },
  { value: "musica", label: "Música" },
  { value: "parodia", label: "Parodia" },
  { value: "psicologico", label: "Psicológico" },
  { value: "samurai", label: "Samurai" },
  { value: "shoujo-ai", label: "Shoujo Ai" },
  { value: "shounen-ai", label: "Shounen Ai" },
  { value: "superpoderes", label: "Superpoderes" },
  { value: "vampiros", label: "Vampiros" },
];

const FIRST_YEAR = 1990;

/** The site's own year range: the current year down to 1990 */
export const YEARS: number[] = Array.from(
  { length: new Date().getFullYear() - FIRST_YEAR + 1 },
  (_, index) => new Date().getFullYear() - index,
);

/** Only the picked values travel: the route ignores absent keys */
export function browseQuery(filter: BrowseFilter, page: number): string {
  const params = new URLSearchParams();
  if (filter.genre != null) params.set("genre", filter.genre);
  if (filter.type != null) params.set("category", filter.type);
  if (filter.status != null) params.set("status", filter.status);
  if (filter.year != null) {
    params.set("minYear", String(filter.year));
    params.set("maxYear", String(filter.year));
  }
  params.set("page", String(page));
  const query = params.toString();
  return query === "" ? BROWSE.home : `${BROWSE.home}?${query}`;
}

/** What the filter button says: the picked values, or how many */
export function filterSummary(filter: BrowseFilter): string | null {
  const labels: string[] = [];
  const type = BROWSE_TYPES.find((option) => option.value === filter.type);
  const status = BROWSE_STATUSES.find((option) => option.value === filter.status);
  const genre = GENRES.find((option) => option.value === filter.genre);
  if (type != null) labels.push(type.label);
  if (genre != null) labels.push(genre.label);
  if (status != null) labels.push(status.label);
  if (filter.year != null) labels.push(String(filter.year));
  if (labels.length === 0) return null;
  if (labels.length === 1) return labels[0] ?? null;
  return `${labels.length} filtros`;
}
