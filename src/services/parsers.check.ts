import { decodeDevalue, extractDataNode, parseCatalog, parseDetail, parseEpisodeServers } from './parsers';

function assertEqual(actual: unknown, expected: unknown, message: string): void {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${message}: got ${a}, want ${e}`);
}

function didThrow(fn: () => unknown, message: string): void {
  let threw = false;
  try {
    fn();
  } catch {
    threw = true;
  }
  if (!threw) throw new Error(message);
}

// --- decodeDevalue ---

// Ints inside objects and arrays are references into the payload array; only
// the primitives stored in the array itself are literal values
assertEqual(
  decodeDevalue([{ a: 1, list: 3 }, 'root', { id: 4 }, [2], 7]),
  { a: 'root', list: [{ id: 7 }] },
  'decodeDevalue: refs resolve recursively',
);

// A self-reference must not hang the walk
assertEqual(decodeDevalue([{ b: 1 }, { self: 1 }]), { b: { self: null } }, 'decodeDevalue: cycle guards');

// Floats ride as payload values too
assertEqual(decodeDevalue([{ score: 1 }, 7.57]), { score: 7.57 }, 'decodeDevalue: floats');

// --- extractDataNode ---

const page = {
  type: 'data',
  nodes: [
    null,
    { type: 'data', data: [{ user: 1 }, null] },
    { type: 'data', data: [{ results: 1, pagination: 2 }, [3], { currentPage: 4, totalPages: 5 }, 'card-slug', 3, 4] },
  ],
} as unknown as string;
const node = extractDataNode(JSON.stringify(page));
assertEqual(node.notFound, false, 'extractDataNode: data node');
assertEqual(node.root, { results: ['card-slug'], pagination: { currentPage: 3, totalPages: 4 } }, 'extractDataNode: deref');

// The route answers 404 inside a 200: the caller decides what null means
const missing = extractDataNode(JSON.stringify({
  type: 'data',
  nodes: [null, null, { type: 'error', error: { message: 'Titulo no encontrado' }, status: 404 }],
}));
assertEqual(missing.notFound, true, 'extractDataNode: in-band 404');

// An HTML body is a block page, not data
didThrow(() => extractDataNode('<!doctype html><html>Just a moment</html>'), 'extractDataNode: html rejects');

// --- parseCatalog ---

const catalog = parseCatalog({
  results: [
    { id: '4479', title: 'Battle Spirits', slug: 'battle-spirits', category: { name: 'TV Anime' } },
    { id: 4476, title: 'Otra', slug: 'otra', category: { name: 'ONA' } },
    { title: 'sin id', slug: 'x' },
  ],
  pagination: { currentPage: 2, totalPages: 50 },
});
assertEqual(catalog.items.length, 2, 'parseCatalog: cards without id are skipped');
assertEqual(catalog.pagination, { page: 2, lastPage: 50 }, 'parseCatalog: pagination');

// --- parseDetail ---

const detail = parseDetail(
  {
    media: {
      id: 4496,
      title: 'Chitose-kun wa Ramune Bin no Naka Part 2',
      synopsis: ' Segunda parte. ',
      status: 2,
      genres: [{ name: 'Escolares' }, { name: 'Harem' }],
      episodes: [
        { id: 60429, number: 1 },
        { id: 60505, number: 2 },
      ],
      relations: [{ type: 1, destination: { id: 2923, slug: 'part-1', title: 'Part 1' } }],
    },
  },
  'chitose-part-2',
);
assertEqual(detail.title, 'Chitose-kun wa Ramune Bin no Naka Part 2', 'parseDetail: title');
assertEqual(detail.image, 'https://cdn.animeav1.com/covers/4496.jpg', 'parseDetail: deterministic cover');
assertEqual(detail.synopsis, 'Segunda parte.', 'parseDetail: synopsis trimmed');
assertEqual(detail.status, 'En emisión', 'parseDetail: status label');
assertEqual(detail.genres, ['Escolares', 'Harem'], 'parseDetail: genres');
assertEqual(detail.episodes[0], { id: '60429', number: '1', url: '/media/chitose-part-2/1' }, 'parseDetail: episodes');
assertEqual(detail.relations?.prequel[0]?.slug, 'part-1', 'parseDetail: prequel relation');
assertEqual(detail.relations?.prequel[0]?.poster, 'https://cdn.animeav1.com/covers/2923.jpg', 'parseDetail: relation cover');

// --- parseEpisodeServers ---

const servers = parseEpisodeServers({
  embeds: {
    SUB: [
      { server: 'HLS', url: 'https://player.zilla-networks.com/play/abc' },
      { server: 'Voe', url: 'https://voe.sx/e/x' },
      { server: 'Byse', url: 'https://byselapuix.com/e/ep5' },
    ],
    LAT: [{ server: 'HLS', url: 'https://player.zilla-networks.com/play/def' }],
  },
});
assertEqual(servers, [
  { id: 'HLS_SUB', title: 'HLS', url: 'https://player.zilla-networks.com/play/abc', language: 'Subtitulado' },
  { id: 'Byse_SUB', title: 'Byse', url: 'https://byselapuix.com/e/ep5', language: 'Subtitulado' },
  { id: 'HLS_LAT', title: 'HLS', url: 'https://player.zilla-networks.com/play/def', language: 'Latino' },
], 'parseEpisodeServers: only understood servers ride the ladder');
