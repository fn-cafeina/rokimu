import assert from "node:assert/strict";
import { normalizeTitle, parseSkipResponse, titleMatches } from "./aniskip";

// --- normalizeTitle: fold case, accents and punctuation ---

assert.equal(normalizeTitle("Shingeki no Kyojin!"), "shingeki no kyojin");
assert.equal(normalizeTitle("Kimetsu no Yaiba: Yuukaku-hen"), "kimetsu no yaiba yuukaku hen");
assert.equal(normalizeTitle("  BOKU NO HERO "), "boku no hero");

// --- titleMatches: confident matches only ---

assert.equal(titleMatches("One Piece", ["One Piece", "ワンピース"]), true);
assert.equal(titleMatches("My Hero Academia", ["Boku no Hero Academia", "My Hero Academia (US)"]), true);
assert.equal(titleMatches("Re:Zero kara Hajimeru Isekai Seikatsu", ["Re:Zero"]), true);
// Spanish-only titles have no counterpart in AniList's names: no guess
assert.equal(titleMatches("Ataque a los Titanes", ["Shingeki no Kyojin", "Attack on Titan"]), false);
// The six-character floor keeps a fragment from matching a longer series
assert.equal(titleMatches("Bokurano", ["Boku"]), false);
assert.equal(titleMatches("ab", ["ab"]), false);

// --- parseSkipResponse: op and ed lifted, everything else ignored ---

const full = parseSkipResponse(JSON.stringify({
  found: true,
  results: [
    { interval: { startTime: 28.5, endTime: 118.5 }, skipType: "op", skipId: "a" },
    { interval: { startTime: 1300, endTime: 1400 }, skipType: "ed", skipId: "b" },
  ],
}));
assert.deepEqual(full, { op: { start: 28.5, end: 118.5 }, ed: { start: 1300, end: 1400 } });

// Only the first entry of each type is kept
const duplicated = parseSkipResponse(JSON.stringify({
  results: [
    { interval: { startTime: 1, endTime: 2 }, skipType: "op" },
    { interval: { startTime: 3, endTime: 4 }, skipType: "op" },
  ],
}));
assert.deepEqual(duplicated, { op: { start: 1, end: 2 }, ed: null });

// Malformed intervals and unknown types are skipped, not fatal
const partial = parseSkipResponse(JSON.stringify({
  results: [
    { interval: { startTime: 1 }, skipType: "op" },
    { skipType: "ed" },
    { interval: { startTime: 5, endTime: 6 }, skipType: "mixed-op" },
  ],
}));
assert.deepEqual(partial, { op: null, ed: null });

assert.deepEqual(parseSkipResponse("not json"), { op: null, ed: null });
assert.deepEqual(parseSkipResponse("{}"), { op: null, ed: null });
assert.deepEqual(parseSkipResponse(JSON.stringify({ results: [] })), { op: null, ed: null });
