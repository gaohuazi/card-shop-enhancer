const marketTypes = ['card', 'article', 'resource', 'equity'];
const marketPageSize = 50;
const maxMarketProducts = 5000;

export function validProductId(shop, value) {
  if (typeof value !== 'string') return false;
  return shop.key === '16688' ? /^G\d{1,20}$/.test(value) : /^[a-z0-9_-]{1,40}$/i.test(value);
}

function naturalNumber(value) {
  if (typeof value === 'string' && /^\d{1,9}$/.test(value.trim())) value = Number(value);
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function normalizePrice(value) {
  if (typeof value === 'string' && /^\d+(?:\.\d{1,2})?$/.test(value.trim())) return Number(value);
  return value;
}

const withoutTrailingSlash = value => typeof value === 'string' ? value.trim().replace(/\/+$/, '') : '';

export async function readPublicShopPages(shop, { fetcher, signal, onPage }) {
  async function read(endpoint, body) {
    signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(15_000);
    const response = await fetcher(shop.origin + '/shopApi/' + endpoint, {
      method: 'POST',
      redirect: 'error',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const restricted = status => Object.assign(new Error(`${shop.label} ${endpoint} 触发访问限制（${status}）`), {
      status, retryAfter: response.headers.get('Retry-After'),
    });
    if ([403, 429].includes(response.status)) throw restricted(response.status);
    if (!response.ok) throw new Error(`${shop.label} ${endpoint} HTTP ${response.status}`);
    const payload = await response.json().catch(() => {
      throw new Error(`${shop.label} ${endpoint} 返回非 JSON（可能触发安全验证页）`);
    });
    if ([403, 429].includes(Number(payload?.code))) throw restricted(Number(payload.code));
    if (payload?.code !== 1 || !payload.data) throw new Error(`${shop.label} ${endpoint} 未返回有效数据`);
    return payload.data;
  }

  if (shop.key === '16688') {
    const detail = await read('shop/detail', { shop_no: shop.slug });
    if (!/^S\d{1,20}$/.test(detail.shop_no) ||
        ![detail.shop_alias, detail.shop_no].some(value => String(value ?? '').toLowerCase() === shop.slug.toLowerCase())) {
      throw new Error('16688 店铺身份不匹配');
    }
    onPage([], { total: naturalNumber(detail.goods_count) });
    const result = await read('goods/list', { shop_no: detail.shop_no, goods_category_no: '', keywords: '', sort: 'default' });
    if (!Array.isArray(result.list)) throw new Error('16688 目录结构已变化');
    const reported = result.total ?? detail.goods_count;
    const total = naturalNumber(reported);
    const rows = result.list.map(row => ({
      id: row?.goods_no,
      name: row?.name,
      price: normalizePrice(row?.price),
      stock: String(row?.stock_available_quantity).trim() === '-1' ? -1 : naturalNumber(row?.stock_available_quantity),
      stockStatus: typeof row?.stock_available_status === 'string' ? row.stock_available_status.slice(0, 32) : '',
    }));
    onPage(rows, { total });
    if (reported != null && reported !== '' && total !== rows.length) {
      throw new Error('16688 目录返回数量与店铺总数不一致');
    }
    return;
  }

  const shopUrl = shop.origin + '/shop/' + shop.slug;
  const readMarket = (endpoint, body) => read('Shop/' + endpoint, { token: shop.slug, ...body });
  const detail = await readMarket('info', {});
  if (detail.token !== shop.slug || withoutTrailingSlash(detail.link) !== shopUrl) {
    throw new Error(`${shop.label}店铺身份不匹配`);
  }
  const counts = marketTypes.map(type => naturalNumber(detail[type + '_count']));
  const total = naturalNumber(detail.goods_count);
  if (total === null || total > maxMarketProducts || counts.includes(null) ||
      counts.reduce((sum, count) => sum + count, 0) !== total) {
    throw new Error(`${shop.label}商品类型或总数不匹配`);
  }

  onPage([], { total });
  let requested = false;
  for (const [index, type] of marketTypes.entries()) {
    const count = counts[index];
    for (let offset = 0; offset < count; offset += marketPageSize) {
      if (requested && shop.delay > 0) await new Promise(resolve => setTimeout(resolve, shop.delay));
      requested = true;
      const page = await readMarket('goodsList', {
        keywords: '', category_id: 0, goods_type: type, current: offset / marketPageSize + 1, pageSize: marketPageSize,
      });
      if (!Array.isArray(page.list) || page.list.length > marketPageSize) {
        throw new Error(`${shop.label}分页返回结构无效`);
      }
      const rows = page.list.map(row => {
        if (row?.goods_type !== type || !validProductId(shop, row.goods_key) ||
            withoutTrailingSlash(row.link) !== shop.origin + '/item/' + row.goods_key ||
            row.user?.token !== shop.slug || withoutTrailingSlash(row.user?.link) !== shopUrl) {
          throw new Error(`${shop.label}商品链接或店铺归属不匹配`);
        }
        const quantity = naturalNumber(row.extend?.stock_count);
        const stockStatus = quantity === null ? '' : quantity === 0 ? 'out' : quantity <= 5 ? 'low' : quantity < 20 ? 'normal' : 'high';
        return {
          id: row.goods_key, name: row.name, price: normalizePrice(row.price), stockStatus,
          stock: quantity === 0 || Number(row.extend?.show_stock_type) === 1 ? quantity : null,
        };
      });
      onPage(rows, { total });
      if (naturalNumber(page.total) !== count || rows.length !== Math.min(marketPageSize, count - offset)) {
        throw new Error(`${shop.label}分页数据不完整`);
      }
    }
  }
}
