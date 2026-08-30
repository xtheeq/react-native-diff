/**
 * Small LRU cache for parsed diff models plus a cache-key helper.
 *
 * The guide (GUIDE §6) calls for an LRU `Map` keyed on the raw patch, capped
 * at ~16–32 entries, invalidated only on explicit API call. Store values by
 * caller key; a caller that mutates a returned model must supply a fresh key.
 */

const CACHE_KEY_VERSION = 1;

/** Encodes caller-controlled cache-key segments without delimiter ambiguity. */
export function composeCacheKey(scope: string, ...segments: readonly string[]): string {
  return `ck${CACHE_KEY_VERSION}:${JSON.stringify([scope, ...segments])}`;
}

/** A minimal LRU cache over a `Map`, refreshing entries on access. */
export class LruCache<K, V> {
  readonly maxEntries: number;
  private map = new Map<K, V>();

  constructor(maxEntries = 32) {
    this.maxEntries = maxEntries;
  }

  get(key: K): V | undefined {
    const value = this.map.get(key);
    if (value === undefined) {
      return undefined;
    }
    // Refresh recency by re-inserting.
    this.map.delete(key);
    this.map.set(key, value);
    return value;
  }

  set(key: K, value: V): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) {
        this.map.delete(oldest);
      }
    }
    this.map.set(key, value);
  }

  has(key: K): boolean {
    return this.map.has(key);
  }

  delete(key: K): boolean {
    return this.map.delete(key);
  }

  clear(): void {
    this.map.clear();
  }

  get size(): number {
    return this.map.size;
  }
}
