const DEFAULT_TTL_MS = 30_000;

const cacheStore = new Map();
const inflightLoads = new Map();

function isCacheEnabled() {
  return process.env.NODE_ENV !== 'test' && process.env.DISABLE_CATALOG_CACHE !== 'true';
}

async function getOrSetCatalogCache(key, loader, ttlMs = DEFAULT_TTL_MS) {
  if (!isCacheEnabled()) {
    return loader();
  }

  const now = Date.now();
  const hit = cacheStore.get(key);
  if (hit && hit.expiresAt > now) {
    return hit.value;
  }

  const inflight = inflightLoads.get(key);
  if (inflight) {
    return inflight;
  }

  const promise = Promise.resolve()
    .then(loader)
    .then((value) => {
      if (isCacheEnabled() && value !== null && value !== undefined) {
        cacheStore.set(key, {
          value,
          expiresAt: Date.now() + ttlMs,
        });
      }
      return value;
    })
    .finally(() => {
      inflightLoads.delete(key);
    });

  inflightLoads.set(key, promise);
  return promise;
}

function invalidateCatalogCache() {
  cacheStore.clear();
  inflightLoads.clear();
}

module.exports = {
  getOrSetCatalogCache,
  invalidateCatalogCache,
};
