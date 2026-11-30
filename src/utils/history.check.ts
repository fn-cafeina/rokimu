import assert from "node:assert/strict";
import { HISTORY_LIMIT, withHistoryEntry } from "./history";
import type { HistoryItem } from "@/types";

const entry = (number: string, progress = 30): HistoryItem => ({
  title: "One Piece",
  image: "",
  url: "one-piece",
  number,
  progress,
  duration: 100,
  timestamp: 1,
});

// A long series keeps every episode: the cap is not below what a series holds
const whole = Array.from({ length: 60 }, (_, i) => entry(String(i + 1)));
const kept = whole.reduce<HistoryItem[]>((list, item) => withHistoryEntry(list, item, 500), []);
assert.equal(kept.length, 60);
assert.equal(kept[0]?.number, "60");

// The same episode replaces its entry instead of stacking a second one
const repeated = withHistoryEntry([entry("1", 10)], entry("1", 99));
assert.equal(repeated.length, 1);
assert.equal(repeated[0]?.progress, 99);
assert.ok((repeated[0]?.timestamp ?? 0) > 1);

// Another episode of the same anime is a separate entry
assert.equal(withHistoryEntry([entry("1")], entry("2")).length, 2);

// Past the limit the oldest goes, never a newer one
const capped = withHistoryEntry([entry("1"), entry("2"), entry("3")], entry("4"), 3);
assert.deepEqual(capped.map((item) => item.number), ["4", "1", "2"]);
assert.equal(HISTORY_LIMIT, 500);

console.log("history ok");
