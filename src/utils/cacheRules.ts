/**
 * The cache expiration index: key → expiration, kept next to the cache entries.
 * Pure storage plumbing so a sweep never has to parse every payload to find
 * its date, and so the write ordering runs in its self-check with a fake store.
 */
export interface CacheIndexStore {
  read(): Promise<unknown>;
  write(raw: string): Promise<void>;
}

export class CacheIndex {
  private expirations = new Map<string, number>();
  private loaded: Promise<void> | null = null;
  // Bumped by clear(): a read still in flight from before the purge must not
  // merge the stale keys it finds back into the emptied map
  private generation = 0;
  // One write at a time: the index is rewritten whole, so two in flight race
  private writes: Promise<void> = Promise.resolve();

  constructor(private readonly store: CacheIndexStore) {}

  /** Reads the stored index once; a read failure only means an empty index. */
  load(): Promise<void> {
    const generation = this.generation;
    this.loaded ??= Promise.resolve()
      .then(() => this.store.read())
      .then((stored) => {
        if (generation !== this.generation) return;
        if (stored == null || typeof stored !== 'object') return;
        for (const [key, value] of Object.entries(stored as Record<string, unknown>)) {
          // Values written by this session are newer than anything on disk
          if (typeof value === 'number' && !this.expirations.has(key)) {
            this.expirations.set(key, value);
          }
        }
      })
      .catch(() => {});
    return this.loaded;
  }

  get(key: string): number | undefined {
    return this.expirations.get(key);
  }

  /** Learned value, written by the sweep's next persist() instead of one write per key. */
  learn(key: string, expiration: number): void {
    this.expirations.set(key, expiration);
  }

  remember(key: string, expiration: number): void {
    this.expirations.set(key, expiration);
    void this.persist();
  }

  forget(key: string): void {
    if (!this.expirations.delete(key)) return;
    void this.persist();
  }

  /** Drops every key and writes the empty index: a purge must not reload stale ones. */
  clear(): Promise<void> {
    this.generation++;
    this.expirations.clear();
    this.loaded = Promise.resolve();
    return this.persist();
  }

  /**
   * The snapshot waits for the stored keys inside the write chain, so the first
   * write of a session never clobbers entries another launch recorded.
   */
  persist(): Promise<void> {
    this.writes = this.writes
      .then(async () => {
        await this.load();
        await this.store.write(JSON.stringify(Object.fromEntries(this.expirations)));
      })
      .catch(() => {});
    return this.writes;
  }
}
