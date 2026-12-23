import assert from 'node:assert/strict';
import {
  buildLocalPlaylist,
  parseMediaPlaylist,
  sequenceIv,
} from './hls';

const BASE = 'https://cdn.example.com/hls/ep1/index.m3u8';

function segmentAt(playlist: ReturnType<typeof parseMediaPlaylist>, index: number) {
  const segment = playlist.segments[index];
  assert.ok(segment != null, `segment ${index} exists`);
  return segment;
}

function initAt(playlist: ReturnType<typeof parseMediaPlaylist>) {
  assert.ok(playlist.initSegment != null, 'init segment exists');
  return playlist.initSegment;
}

const plain = `#EXTM3U
#EXT-X-VERSION:3
#EXT-X-TARGETDURATION:10
#EXT-X-MEDIA-SEQUENCE:7
#EXT-X-PLAYLIST-TYPE:VOD
#EXTINF:9.5,title one
seg-0.ts
#EXTINF:10.0,
seg-1.ts
#EXT-X-ENDLIST
`;

{
  const playlist = parseMediaPlaylist(plain, BASE);
  assert.equal(playlist.targetDuration, 10);
  assert.equal(playlist.mediaSequence, 7);
  assert.equal(playlist.segments.length, 2);
  assert.equal(segmentAt(playlist, 0).uri, 'https://cdn.example.com/hls/ep1/seg-0.ts');
  assert.equal(segmentAt(playlist, 0).duration, 9.5);
  assert.equal(segmentAt(playlist, 0).sequence, 7);
  assert.equal(segmentAt(playlist, 1).sequence, 8);
  assert.equal(segmentAt(playlist, 0).key, null);
  assert.equal(playlist.initSegment, null);
  assert.equal(segmentAt(playlist, 0).range, null);
}

// Absolute segment URLs survive resolution untouched
{
  const playlist = parseMediaPlaylist(
    '#EXTM3U\n#EXTINF:4,\nhttps://other.example.net/a.ts\n',
    BASE,
  );
  assert.equal(segmentAt(playlist, 0).uri, 'https://other.example.net/a.ts');
}

// AES-128 with an explicit IV, key URI relative to the playlist
{
  const body = `#EXTM3U
#EXT-X-TARGETDURATION:6
#EXT-X-KEY:METHOD=AES-128,URI="../keys/k1.bin",IV=0x000102030405060708090a0b0c0d0e0f
#EXTINF:6,
seg-a.ts
#EXT-X-KEY:METHOD=NONE
#EXTINF:6,
seg-b.ts
`;
  const playlist = parseMediaPlaylist(body, BASE);
  const key = segmentAt(playlist, 0).key;
  assert.ok(key);
  assert.equal(key.uri, 'https://cdn.example.com/hls/keys/k1.bin');
  assert.ok(key.iv != null);
  assert.deepEqual([...key.iv], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  assert.equal(segmentAt(playlist, 1).key, null);
}

// Key without IV: derived from the media sequence
{
  const body = '#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:258\n#EXT-X-KEY:METHOD=AES-128,URI="k.bin"\n#EXTINF:6,\nseg.ts\n';
  const playlist = parseMediaPlaylist(body, BASE);
  const firstKey = segmentAt(playlist, 0).key;
  assert.ok(firstKey != null);
  assert.equal(firstKey.iv, null);
  const iv = sequenceIv(segmentAt(playlist, 0).sequence);
  assert.deepEqual([...iv], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2]);
}

// Byte ranges: explicit offset, then implicit continuation
{
  const body = `#EXTM3U
#EXT-X-TARGETDURATION:6
#EXTINF:6,
#EXT-X-BYTERANGE:1000@0
seg.ts
#EXTINF:6,
#EXT-X-BYTERANGE:500
seg.ts
`;
  const playlist = parseMediaPlaylist(body, BASE);
  assert.deepEqual(segmentAt(playlist, 0).range, { length: 1000, offset: 0 });
  assert.deepEqual(segmentAt(playlist, 1).range, { length: 500, offset: 1000 });
}

// fMP4 init segment, with its own byterange
{
  const body = `#EXTM3U
#EXT-X-TARGETDURATION:6
#EXT-X-MAP:URI="init.mp4",BYTERANGE="700@0"
#EXTINF:6,
#EXT-X-BYTERANGE:900
seg.m4s
`;
  const playlist = parseMediaPlaylist(body, BASE);
  assert.equal(initAt(playlist).uri, 'https://cdn.example.com/hls/ep1/init.mp4');
  assert.deepEqual(initAt(playlist).range, { length: 700, offset: 0 });
  // The first segment without an offset continues after the previous segment,
  // never after the init byterange
  assert.deepEqual(segmentAt(playlist, 0).range, { length: 900, offset: 0 });
}

// A second init segment starts a decode chain the local playlist cannot express:
// downloading only the last one would play garbage past the switch
{
  const body = `#EXTM3U
#EXT-X-TARGETDURATION:6
#EXT-X-MAP:URI="init-a.mp4"
#EXTINF:6,
a1.m4s
#EXT-X-MAP:URI="init-b.mp4"
#EXTINF:6,
b1.m4s
`;
  assert.throws(() => parseMediaPlaylist(body, BASE), /más de un segmento init/);
}

// The same init repeated is one init, not a switch
{
  const body = `#EXTM3U
#EXT-X-TARGETDURATION:6
#EXT-X-MAP:URI="init.mp4"
#EXTINF:6,
a.m4s
#EXT-X-MAP:URI="init.mp4"
#EXTINF:6,
b.m4s
`;
  const playlist = parseMediaPlaylist(body, BASE);
  assert.equal(playlist.segments.length, 2);
  assert.equal(initAt(playlist).uri, 'https://cdn.example.com/hls/ep1/init.mp4');
}

// SAMPLE-AES and friends cannot be downloaded, and must say so
{
  assert.throws(
    () => parseMediaPlaylist('#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="k"\n#EXTINF:6,\nseg.ts\n', BASE),
    /no soportado/,
  );
}

// Local playlist drops keys, keeps durations and points at local files
{
  const text = buildLocalPlaylist({
    targetDuration: 9.4,
    segments: [
      { duration: 9.5, file: 'seg_00000.ts' },
      { duration: 10, file: 'seg_00001.ts' },
    ],
    initFile: 'init.mp4'
  });
  assert.match(text, /^#EXTM3U/);
  assert.match(text, /#EXT-X-TARGETDURATION:10/);
  assert.match(text, /#EXT-X-MAP:URI="init.mp4"/);
  assert.match(text, /#EXTINF:9.5,\nseg_00000\.ts/);
  assert.match(text, /#EXT-X-ENDLIST/);
  assert.doesNotMatch(text, /#EXT-X-KEY|https?:\/\//);
  assert.doesNotMatch(text, /#EXT-X-INDEPENDENT-SEGMENTS/);
}

// Independent segments survive parsing and the local rewrite: seeking may then
// snap to the start of the next segment too
{
  const playlist = parseMediaPlaylist(
    '#EXTM3U\n#EXT-X-INDEPENDENT-SEGMENTS\n#EXTINF:6,\nseg.ts\n',
    BASE,
  );
  assert.equal(playlist.hasIndependentSegments, true);
  const local = buildLocalPlaylist({
    targetDuration: 6,
    segments: [{ duration: 6, file: 'seg_00000.ts' }],
    independentSegments: playlist.hasIndependentSegments,
  });
  assert.match(local, /#EXT-X-INDEPENDENT-SEGMENTS/);
}

// Encrypted segments keep their key and an explicit IV, so the player decrypts
// natively instead of the downloader paying for AES in JS
{
  const iv = sequenceIv(3);
  const text = buildLocalPlaylist({
    targetDuration: 6,
    segments: [
      { duration: 6, file: 'seg_00000.ts', keyFile: 'key_0.bin', iv },
      { duration: 6, file: 'seg_00001.ts', keyFile: 'key_0.bin', iv },
      { duration: 6, file: 'seg_00002.ts' },
    ],
  });
  assert.match(text, /#EXT-X-KEY:METHOD=AES-128,URI="key_0\.bin",IV=0x0{30}03\n#EXTINF:6,\nseg_00000\.ts/);
  assert.match(text, /seg_00001\.ts\n#EXT-X-KEY:METHOD=NONE\n#EXTINF:6,\nseg_00002\.ts/);
  assert.doesNotMatch(text, /https?:\/\//);
}

console.log('hls.check.ts OK');
