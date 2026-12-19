import { findServer, orderServers } from './serverOrder';

function assertEqual(actual: unknown, expected: unknown, message: string): void {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${message}: got ${a}, want ${e}`);
}

const servers = [
  { id: 'HLS_SUB', title: 'HLS', url: 'a', language: 'Subtitulado' },
  { id: 'Byse_SUB', title: 'Byse', url: 'b', language: 'Subtitulado' },
  { id: 'HLS_LAT', title: 'HLS', url: 'c', language: 'Latino' },
];

// No preference keeps the site order
assertEqual(orderServers(servers, null), servers, 'no preference keeps site order');

// The preferred server jumps the queue, every copy of it first
assertEqual(
  orderServers(servers, 'Byse').map((s) => s.id),
  ['Byse_SUB', 'HLS_SUB', 'HLS_LAT'],
  'preferred jumps the queue',
);

// A preference the list does not offer changes nothing
assertEqual(orderServers(servers, 'Voe'), servers, 'unknown preference is a no-op');

// Case and spacing do not hide a match
assertEqual(orderServers(servers, 'hls ').map((s) => s.id), ['HLS_SUB', 'HLS_LAT', 'Byse_SUB'], 'family match');

// The same server in a fresh list: id first, then name and language
assertEqual(findServer(servers, servers[1]), servers[1], 'id match');
assertEqual(
  findServer(servers, { id: 'changed', title: 'HLS', url: 'x', language: 'Latino' }),
  servers[2],
  'name and language match',
);
assertEqual(
  findServer(servers, { id: 'changed', title: 'HLS', url: 'x', language: 'Castellano' }),
  null,
  'no substitute',
);
