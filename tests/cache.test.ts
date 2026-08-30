import { describe, expect, test } from "vite-plus/test";

import { LruCache, composeCacheKey } from "../src/cache";

describe("LruCache", () => {
  test("stores and retrieves entries", () => {
    const cache = new LruCache<string, number>(2);
    cache.set("a", 1);
    expect(cache.get("a")).toBe(1);
    expect(cache.has("a")).toBe(true);
    expect(cache.size).toBe(1);
  });

  test("evicts the least-recently-used entry past the cap", () => {
    const cache = new LruCache<string, number>(2);
    cache.set("a", 1);
    cache.set("b", 2);
    cache.set("c", 3);
    expect(cache.size).toBe(2);
    expect(cache.get("a")).toBeUndefined();
    expect(cache.get("b")).toBe(2);
  });

  test("refreshes recency on access", () => {
    const cache = new LruCache<string, number>(2);
    cache.set("a", 1);
    cache.set("b", 2);
    // Touch `a` so it becomes most-recent; `b` is now the eviction candidate.
    expect(cache.get("a")).toBe(1);
    cache.set("c", 3);
    expect(cache.get("b")).toBeUndefined();
    expect(cache.get("a")).toBe(1);
    expect(cache.get("c")).toBe(3);
  });

  test("re-set refreshes an existing key without growing the cache", () => {
    const cache = new LruCache<string, number>(2);
    cache.set("a", 1);
    cache.set("b", 2);
    cache.set("a", 10);
    expect(cache.size).toBe(2);
    expect(cache.get("a")).toBe(10);
  });

  test("delete and clear behave", () => {
    const cache = new LruCache<string, number>(2);
    cache.set("a", 1);
    cache.set("b", 2);
    expect(cache.delete("a")).toBe(true);
    expect(cache.delete("a")).toBe(false);
    cache.clear();
    expect(cache.size).toBe(0);
  });
});

describe("composeCacheKey", () => {
  test("encodes segments without delimiter ambiguity", () => {
    expect(composeCacheKey("patch-file", "prefix", "0")).toBe('ck1:["patch-file","prefix","0"]');
    expect(composeCacheKey("diff", "old-key", "new-key")).toBe('ck1:["diff","old-key","new-key"]');
  });

  test("produces distinct keys for different segment shapes", () => {
    expect(composeCacheKey("s", "a", "b")).not.toBe(composeCacheKey("s", "a,b"));
  });
});
