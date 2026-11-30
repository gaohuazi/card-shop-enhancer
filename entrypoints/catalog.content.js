import { defineContentScript } from 'wxt/utils/define-content-script';
import { browser } from 'wxt/browser';
import { filterCatalogItems, identifyShop, isOutOfStock, loadCatalogCache, productUrl, readShop, saveCatalogCache, shopMatches, sortByPrice } from '../catalog.js';
import { enabledKey, hideOutOfStockKey, normalizePageSize, pageSizeKey, pageSizes } from '../preferences.js';
import css from '../panel.css?inline';

const priceFormat = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' });
const stampFormat = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' });
const stockLabels = { out: '缺货', low: '库存较少', normal: '有货', high: '库存充足' };

export default defineContentScript({
  matches: shopMatches,
  runAt: 'document_idle',
  async main(ctx) {
    const storage = browser.storage.local;
    let view, enabled;
    function updatePage() {
      const shop = enabled === true ? identifyShop(location.href) : null;
      if (view?.key === shop?.cacheKey) return;
      view?.dispose();
      view = shop ? mountCatalog(shop, ctx) : null;
    }
    function onStorageChange(changes) {
      if (!Object.hasOwn(changes, enabledKey)) return;
      enabled = changes[enabledKey].newValue !== false;
      updatePage();
    }
    storage.onChanged.addListener(onStorageChange);
    ctx.addEventListener(window, 'wxt:locationchange', () => ctx.setTimeout(updatePage, 0));
    ctx.onInvalidated(() => {
      storage.onChanged.removeListener(onStorageChange);
      view?.dispose();
    });
    const settings = await storage.get(enabledKey).catch(() => ({}));
    if (ctx.isInvalid) return;
    enabled ??= settings[enabledKey] !== false;
    updatePage();
  },
});

function mountCatalog(shop, ctx) {
  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'open' });
  // All markup is bundled. Platform fields only enter the DOM as text and validated links.
  root.innerHTML = `
    <style>${css}</style>
    <button class="launcher" type="button">查看全部商品</button>
    <dialog aria-labelledby="catalog-title">
      <header class="heading">
        <div>
          <p class="shop"></p>
          <h2 id="catalog-title">全部商品</h2>
        </div>
        <div class="header-actions">
          <button class="refresh" type="button">刷新目录</button>
          <button class="close" type="button" aria-label="关闭商品目录">×</button>
        </div>
      </header>
      <div class="tools">
        <div class="search-field">
          <span class="search-icon" aria-hidden="true"></span>
          <input class="search" type="search" aria-label="搜索商品" placeholder="搜索商品，空格分词" autocomplete="off" maxlength="200">
          <button type="button" class="clear" aria-label="清空搜索" hidden>×</button>
        </div>
        <label class="stock-filter"><input type="checkbox"> 排除缺货</label>
      </div>
      <div class="summary">
        <p class="status" role="status" aria-live="polite"></p>
        <span class="order"><span aria-hidden="true">↑</span> 售价从低到高</span>
      </div>
      <div class="table-head" aria-hidden="true"><span>商品名称</span><span>售价</span><span>库存</span></div>
      <div class="results" aria-busy="false">
        <ul aria-label="店铺商品"></ul>
        <div class="empty" hidden><strong>暂无匹配商品</strong><p>试试删减关键词，或取消排除缺货。</p></div>
      </div>
      <footer class="footer">
        <div class="pager">
          <label class="size-label">每页 <select class="page-size" aria-label="每页商品数"></select> 件</label>
          <span class="match-count" aria-live="polite">显示 0 件</span>
          <div class="navigation">
            <button class="previous" type="button" aria-label="上一页">‹</button>
            <select class="page" aria-label="跳转页码"></select>
            <button class="next" type="button" aria-label="下一页">›</button>
          </div>
        </div>
        <a class="promotion" href="https://lufeiai.shop/" target="_blank" rel="noopener noreferrer">
          <span class="promotion-tag">开发者推广</span><strong>路飞 AI 商城</strong><span class="promotion-domain">lufeiai.shop <span aria-hidden="true">↗</span></span>
        </a>
      </footer>
    </dialog>`;
  document.body.append(host);
  const get = selector => root.querySelector(selector);
  const launcher = get('.launcher');
  const dialog = get('dialog');
  const refresh = get('.refresh');
  const status = get('.status');
  const results = get('.results');
  const list = get('ul');
  const search = get('.search');
  const clear = get('.clear');
  const stockFilter = get('.stock-filter input');
  const sizeSelect = get('.page-size');
  const pageSelect = get('.page');
  const empty = get('.empty');
  const count = get('.match-count');
  const previous = get('.previous');
  const next = get('.next');
  get('.shop').textContent = `${shop.label} / ${shop.slug}`;
  const storage = browser.storage.local;
  const cooldownKey = 'lufei-shop-rate:' + shop.origin;
  let page = 1, pageSize = 30, pageOptions = 0, items = [], request, retryAt = 0, timer;
  let disposed = false;
  for (const size of pageSizes) sizeSelect.add(new Option(String(size), String(size)));
  sizeSelect.value = String(pageSize);
  void storage.get([pageSizeKey, hideOutOfStockKey]).then(saved => {
    if (disposed) return;
    if (!sizeSelect.dataset.changed) pageSize = normalizePageSize(saved[pageSizeKey]);
    sizeSelect.value = String(pageSize);
    if (!stockFilter.dataset.changed) stockFilter.checked = saved[hideOutOfStockKey] === true;
    renderItems();
  }).catch(() => {});
  renderItems();

  function renderItems() {
    const filtered = filterCatalogItems(items, { query: search.value, hideOutOfStock: stockFilter.checked });
    const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
    page = Math.min(page, pages);
    const fragment = document.createDocumentFragment();
    for (const row of filtered.slice((page - 1) * pageSize, page * pageSize)) {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = productUrl(shop, row.id);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = row.name;
      const price = document.createElement('strong');
      price.textContent = row.price === null ? '价格未知' : priceFormat.format(row.price);
      const stock = document.createElement('span');
      stock.className = 'stock';
      stock.textContent = row.stock === 0 ? '缺货'
        : row.stock === -1 ? '不限量'
        : row.stock > 0 ? `库存 ${row.stock}` : stockLabels[row.stockStatus] || '库存未知';
      if (isOutOfStock(row)) {
        stock.textContent = '缺货';
        stock.classList.add('out');
      }
      item.append(link, price, stock);
      fragment.append(item);
    }
    list.replaceChildren(fragment);
    clear.hidden = search.value === '';
    empty.hidden = Boolean(filtered.length) || (!items.length && !search.value.trim() && !stockFilter.checked) || (Boolean(request) && !items.length);
    const visibleThrough = Math.min(page * pageSize, filtered.length);
    count.textContent = filtered.length !== items.length ? `匹配 ${filtered.length} / ${items.length} 件`
      : filtered.length ? `${(page - 1) * pageSize + 1}–${visibleThrough} / ${filtered.length} 件` : '显示 0 件';
    previous.disabled = page === 1;
    next.disabled = page === pages;
    if (pages !== pageOptions) {
      const options = document.createDocumentFragment();
      for (let index = 1; index <= pages; index++) options.append(new Option(`第 ${index} / ${pages} 页`, String(index)));
      pageSelect.replaceChildren(options);
      pageOptions = pages;
    }
    pageSelect.value = String(page);
    pageSelect.disabled = pages === 1;
  }

  function message(text, warning = false) {
    status.textContent = text;
    status.classList.toggle('warning', warning);
  }

  function updateRefresh() {
    const remaining = retryAt - Date.now();
    refresh.disabled = Boolean(request) || remaining > 0;
    refresh.textContent = request ? '读取中…' : remaining > 0 ? `${Math.ceil(remaining / 1000)} 秒后可刷新` : '刷新目录';
    clearTimeout(timer);
    if (remaining > 0 && dialog.open && !ctx.isInvalid) timer = ctx.setTimeout(updateRefresh, Math.min(1000, remaining));
  }

  async function load(force = false) {
    if (request) return;
    const controller = new AbortController();
    const { signal } = controller;
    request = controller;
    results.setAttribute('aria-busy', 'true');
    renderItems();
    message('正在读取公开目录…');
    updateRefresh();
    try {
      const [cache, cooldown] = await Promise.all([
        loadCatalogCache(storage, shop).catch(() => null),
        storage.get(cooldownKey).catch(() => ({})),
      ]);
      if (signal.aborted) return;
      retryAt = Math.max(retryAt, Number(cooldown[cooldownKey]) || 0);
      if (cache) {
        items = cache.items;
        renderItems();
        if (!force && cache.fresh) {
          message(`已加载全部 ${items.length} 件 · 更新于 ${stampFormat.format(cache.at)}`);
          return;
        }
      }
      if (retryAt > Date.now()) {
        message(cache ? '平台正在限流，当前显示上次保存的目录。' : '平台正在限流，请等待后刷新。', true);
        return;
      }
      const result = await readShop(shop, {
        signal,
        onProgress({ items: loaded, expected }) {
          if (loaded.length) {
            items = sortByPrice(loaded);
            renderItems();
          }
          const progress = expected === null ? `${loaded.length} 件` : `${loaded.length} / ${expected} 件`;
          message(`正在读取 ${progress}…`);
        },
      });
      if (signal.aborted) return;
      if (result.complete) {
        items = result.items;
        renderItems();
        await saveCatalogCache(storage, shop, items).catch(() => {});
        if (signal.aborted) return;
        message(items.length ? `已加载全部 ${items.length} 件` : '该店铺暂无公开商品');
        return;
      }
      if (result.unverified) {
        items = result.items;
        renderItems();
        message(`已读取 ${items.length} 件 · 平台未提供商品总数`);
        return;
      }
      items = result.items.length ? result.items : cache?.items || [];
      renderItems();
      const scope = result.items.length ? `部分结果 · 已读 ${items.length}${result.expected === null ? '' : ' / ' + result.expected} 件`
        : cache ? '显示上次保存的目录' : '未能读取商品';
      message(`${scope}。 ${result.error}`, true);
      if (result.retryAt > Date.now()) {
        retryAt = result.retryAt;
        void storage.set({ [cooldownKey]: retryAt }).catch(() => {});
      }
    } catch {
      if (!signal.aborted) message('目录暂时无法读取，请刷新再试。', true);
    } finally {
      if (request === controller) {
        request = null;
        results.setAttribute('aria-busy', 'false');
        renderItems();
        updateRefresh();
      }
    }
  }

  function changePage(value) {
    page = value;
    renderItems();
    results.scrollTop = 0;
  }

  launcher.onclick = () => {
    if (dialog.open) return;
    dialog.showModal();
    host.setAttribute('data-open', '');
    void load();
  };
  refresh.onclick = () => { page = 1; results.scrollTop = 0; void load(true); };
  get('.close').onclick = () => dialog.close();
  previous.onclick = () => changePage(page - 1);
  next.onclick = () => changePage(page + 1);
  pageSelect.onchange = () => changePage(Number(pageSelect.value));
  search.oninput = event => { if (!event.isComposing) changePage(1); };
  search.oncompositionend = () => changePage(1);
  clear.onclick = () => {
    search.value = '';
    changePage(1);
    search.focus();
  };
  stockFilter.onchange = () => {
    stockFilter.dataset.changed = '';
    changePage(1);
    void storage.set({ [hideOutOfStockKey]: stockFilter.checked }).catch(() => {});
  };
  sizeSelect.onchange = () => {
    sizeSelect.dataset.changed = '';
    pageSize = normalizePageSize(sizeSelect.value);
    changePage(1);
    void storage.set({ [pageSizeKey]: pageSize }).catch(() => {});
  };
  dialog.onclose = () => {
    host.removeAttribute('data-open');
    request?.abort();
    request = null;
    clearTimeout(timer);
    if (host.isConnected) launcher.focus();
  };
  return {
    key: shop.cacheKey,
    dispose() {
      disposed = true;
      request?.abort();
      request = null;
      clearTimeout(timer);
      dialog.close();
      host.remove();
    },
  };
}
