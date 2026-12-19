import assert from 'node:assert/strict';
import { CacheIndex } from './cacheRules';

function fakeStore(read: () => Promise<unknown>) {
  const snapshots: Record<string, number>[] = [];
  return {
    snapshots,
    store: {
      read,
      write: async (raw: string) => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        snapshots.push(JSON.parse(raw) as Record<string, number>);
      },
    },
  };
}

async function run() {
  // The first write of a session waits for the stored index: it never clobbers
  // the keys an earlier launch recorded
  {
    const { snapshots, store } = fakeStore(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return { old: 100 };
    });
    const index = new CacheIndex(store);
    index.remember('fresh', 200);
    await index.persist();
    assert.deepEqual(snapshots.at(-1), { old: 100, fresh: 200 }, 'first snapshot keeps stored keys');
  }

  // Two concurrent writes serialize and the last snapshot holds both keys
  {
    const { snapshots, store } = fakeStore(async () => ({}));
    const index = new CacheIndex(store);
    index.remember('a', 1);
    index.remember('b', 2);
    await index.persist();
    assert.deepEqual(snapshots.at(-1), { a: 1, b: 2 }, 'concurrent remembers both survive');
  }

  // forget removes a key from the next snapshot
  {
    const { snapshots, store } = fakeStore(async () => ({ a: 1, b: 2 }));
    const index = new CacheIndex(store);
    await index.load();
    index.forget('a');
    await index.persist();
    assert.deepEqual(snapshots.at(-1), { b: 2 }, 'forget drops the key');
  }

  // A learned value waits for the sweep's own persist, not a write per key
  {
    const { snapshots, store } = fakeStore(async () => ({}));
    const index = new CacheIndex(store);
    index.learn('k', 50);
    await index.persist();
    assert.equal(snapshots.length, 1);
    assert.deepEqual(snapshots[0], { k: 50 });
  }

  // A failed read only means an empty index; writes still land
  {
    const { snapshots, store } = fakeStore(async () => {
      throw new Error('disk?');
    });
    const index = new CacheIndex(store);
    index.remember('x', 7);
    await index.persist();
    assert.deepEqual(snapshots.at(-1), { x: 7 }, 'write survives a read failure');
  }

  // A purge writes the empty index and never reloads the stale keys
  {
    const { snapshots, store } = fakeStore(async () => ({ stale: 99 }));
    const index = new CacheIndex(store);
    await index.load();
    await index.clear();
    assert.deepEqual(snapshots.at(-1), {}, 'clear writes an empty index');
    await index.load();
    assert.equal(index.get('stale'), undefined, 'stale keys do not come back');
    index.remember('new', 1);
    await index.persist();
    assert.deepEqual(snapshots.at(-1), { new: 1 });
  }

  // A load in flight when clear() lands must not repopulate the cleared keys
  {
    const { snapshots, store } = fakeStore(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return { stale: 99 };
    });
    const index = new CacheIndex(store);
    const pending = index.load();
    await index.clear();
    await pending;
    assert.equal(index.get('stale'), undefined, 'in-flight load does not repopulate after clear');
    index.remember('new', 1);
    await index.persist();
    assert.deepEqual(snapshots.at(-1), { new: 1 }, 'post-clear writes stay clean');
  }

  console.log('cache index ok');
}

await run();
