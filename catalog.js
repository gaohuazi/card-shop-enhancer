import { readPublicShopPages, validProductId } from './adapters.js';

const sites = {
  'https://www.16688.store': { key: '16688', label: '16688', delay: 0 },
  'https://www.16688.com.cn': { key: '16688', label: '16688', delay: 0 },
  'https://catfk.com': { key: 'catfk', label: '云猫', delay: 400 },
  'https://wzyp.cn': { key: 'liandong', label: '链动小铺', delay: 2000 },
};
export const shopMatches = Object.keys(sites).map(origin => origin + '/shop/*');
export const cacheTtl = 5 * 60_000;
const cachePrefix = 'lufei-shop-catalog:v1:';
const maxEntries = 4;
const maxCacheEntryBytes = 1_500_000;

export function identifyShop(href) {
  const { origin, pathname } = new URL(href);
  const config = sites[origin];
  const match = pathname.match(/^\/shop\/([a-z\d_-]{1,80})\/?$/i);
  if (!config || !match) return null;
  const slug = match[1];
  return { ...config, origin, slug, cacheKey: cachePrefix + origin + '/' + slug };
}

export function sortByPrice(rows) {
  return [...rows].sort((a, b) => {
    if (a.price === null) return b.price === null ? 0 : 1;
    if (b.price === null) return -1;
    return Math.round(a.price * 100) - Math.round(b.price * 100);
  });
}

export const isOutOfStock = row => row.stock === 0 || row.stockStatus === 'out';

export function filterCatalogItems(rows, { query = '', hideOutOfStock = false } = {}) {
  const normalize = value => value.normalize('NFKC').toLowerCase();
  const terms = [...new Set(normalize(query).trim().split(/\s+/).filter(Boolean))];
  return rows.filter(row => {
    if (hideOutOfStock && isOutOfStock(row)) return false;
    if (!terms.length) return true;
    const text = normalize(`${row.name} ${row.id}`);
    return terms.every(term => text.includes(term));
  });
}

export function loadCatalogCache(storage, shop, now = Date.now()) {
  return storage.get(shop.cacheKey).then(values => {
    const saved = values[shop.cacheKey];
    if (!saved || !Number.isFinite(saved.at) || saved.at > now || !Array.isArray(saved.items)) return null;
    return { ...saved, fresh: now - saved.at < cacheTtl };
  });
}

export async function saveCatalogCache(storage, shop, items, at = Date.now()) {
  const entry = { at, items };
  if (new TextEncoder().encode(JSON.stringify(entry)).length > maxCacheEntryBytes) return;
  await storage.set({ [shop.cacheKey]: entry });
  const entries = Object.entries(await storage.get(null))
    .filter(([key]) => key.startsWith(cachePrefix))
    .sort(([, a], [, b]) => b.at - a.at);
  if (entries.length > maxEntries) await storage.remove(entries.slice(maxEntries).map(([key]) => key));
}

export async function readShop(shop, { fetcher = fetch, signal, onProgress } = {}) {
  const seen = new Map();
  let expected = null;
  try {
    await readPublicShopPages(shop, {
      fetcher,
      signal,
      onPage(rows, { total }) {
        expected = total;
        let invalid = false, repeated = false;
        for (const row of rows) {
          if (!validProductId(shop, row.id) || typeof row.name !== 'string' || !row.name.trim()) {
            invalid = true;
            continue;
          }
          if (seen.has(row.id)) {
            repeated = true;
            continue;
          }
          const price = typeof row.price === 'number' && Number.isFinite(row.price) && row.price >= 0 && row.price <= 999999.99
            ? row.price : null;
          seen.set(row.id, {
            id: row.id,
            name: row.name.trim().slice(0, 500),
            price,
            stock: row.stock,
            stockStatus: row.stockStatus,
          });
        }
        onProgress?.({ items: [...seen.values()], expected });
        if (repeated) throw new Error('检测到重复商品，目录可能在加载期间变化');
        if (invalid) throw new Error('部分商品字段无效，无法核验目录完整性');
      },
    });
    const items = sortByPrice(seen.values());
    return expected === items.length
      ? { items, expected, complete: true }
      : { items, expected, complete: false, unverified: expected === null, error: '平台未提供可核验的商品总数' };
  } catch (error) {
    if (signal?.aborted) throw error;
    return {
      items: sortByPrice(seen.values()), expected, complete: false,
      error: /time.?out|fetch failed|failed to fetch|networkerror|load failed/i.test(error.message)
        ? '连接平台超时或失败，请稍后刷新' : String(error.message || '商品目录读取失败'),
      retryAt: retryTime(error),
    };
  }
}

function retryTime(error) {
  if (error.status !== 429) return 0;
  const raw = error.retryAfter;
  if (!raw) return Date.now() + 30_000;
  const time = /^\d+$/.test(raw) ? Date.now() + Number(raw) * 1000 : Date.parse(raw);
  return Number.isFinite(time) ? Math.max(Date.now(), time) : Date.now() + 30_000;
}

export function productUrl(shop, id) {
  const path = shop.key === '16688' ? 'goods' : 'item';
  return `${shop.origin}/${path}/${encodeURIComponent(id)}`;
}
