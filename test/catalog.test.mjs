import test from 'node:test';
import assert from 'node:assert/strict';
import { cacheTtl, filterCatalogItems, identifyShop, loadCatalogCache, productUrl, readShop, saveCatalogCache } from '../catalog.js';
import { catalogFixture, sampleUrls } from './fixtures.mjs';
import { registerCatalogBroker } from '../catalog-broker.js';
import { catalogPortName } from '../catalog-channel.js';

const fetcher = mode => async (url, options) => {
  assert.equal(options.credentials, 'same-origin');
  assert.equal(options.redirect, 'error');
  assert.deepEqual(options.headers, { 'Content-Type': 'application/json' });
  return catalogFixture(url, JSON.parse(options.body), mode);
};

test('目录进度只传计数，结束后按全目录价格排序', async () => {
  const progress = [];
  const result = await readShop({...identifyShop(sampleUrls[1]), delay:0}, {
    fetcher:fetcher(), onProgress:entry => progress.push(entry),
  });
  assert.deepEqual(progress.map(row => row.count),[0,50,51,52,53,54]);
  assert.ok(progress.every(row => row.expected === 54 && !Object.hasOwn(row, 'items')));
  assert.equal(result.items[0].name,'末尾最低价');
});

test('同店合并请求，主标签页退出后接力，旧结果不会覆盖新任务', async () => {
  function event() {
    let listener;
    return {addListener(fn) { listener=fn; }, emit(...args) { listener?.(...args); }};
  }
  const runtime = {id:'extension',onConnect:event()};
  const writes = [];
  registerCatalogBroker(runtime, {
    get:async()=>({}),
    set:async values=>writes.push(values),
    remove:async()=>{},
  });
  function connect(url) {
    const port = {name:catalogPortName,sender:{id:runtime.id,frameId:0,url},
      messages:[],onMessage:event(),onDisconnect:event(),
      postMessage(message) { this.messages.push(message); },
      disconnect() { this.onDisconnect.emit(); },
    };
    runtime.onConnect.emit(port);
    return port;
  }
  const tab1 = connect(sampleUrls[1]), tab2 = connect(sampleUrls[1]), other = connect(sampleUrls[2]);
  tab1.onMessage.emit({type:'subscribe'});
  const firstId = tab1.messages[0].id;
  tab2.onMessage.emit({type:'subscribe'});
  assert.deepEqual(tab2.messages,[]);
  other.onMessage.emit({type:'subscribe'});
  assert.equal(other.messages[0].type,'start');
  tab1.onMessage.emit({type:'progress',id:firstId,count:5,expected:10});
  assert.deepEqual(tab2.messages.at(-1),{type:'progress', count:5, expected:10});
  tab1.disconnect();
  const restarted = tab2.messages.at(-1);
  assert.equal(restarted.type,'start');
  assert.notEqual(restarted.id,firstId);
  tab1.onMessage.emit({type:'result',id:firstId,result:{complete:true,items:[]}});
  assert.equal(writes.length,0);
  const result = {complete:true,items:[{id:'card1'}],expected:1};
  tab2.onMessage.emit({type:'result',id:restarted.id,result});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(writes.length,1);
  assert.deepEqual(tab2.messages.at(-1),{type:'result',result});
  other.onMessage.emit({type:'unsubscribe'});
  assert.equal(other.messages.at(-1).type,'stop');
});

test('多词模糊搜索兼容全角和大小写，只排除确认缺货的商品', () => {
  const rows = [
    { id:'A1', name:'Gemini Pro 独享月卡', stock:null },
    { id:'A2', name:'Gemini Pro 会员', stock:0 },
    { id:'A3', name:'Gemini Pro 年卡', stock:null, stockStatus:'out' },
    { id:'A4', name:'Gemini Ultra', stock:-1 },
  ];
  assert.deepEqual(filterCatalogItems(rows, {query:'   ｐｒｏ　GEM ',hideOutOfStock:true}), [rows[0]]);
  assert.deepEqual(filterCatalogItems(rows, {query:'gem    a3'}), [rows[2]]);
  assert.deepEqual(filterCatalogItems(rows, {query:'   ',hideOutOfStock:true}), [rows[0],rows[3]]);
});

for (const [url, count] of sampleUrls.map((url, index) => [url, [33,54,54,33][index]])) {
  const shop = { ...identifyShop(url), delay: 0 };
  test(`${shop.label} 验证全目录后按售价排序并保留缺货和未知价格`, async () => {
    const result = await readShop(shop, { fetcher: fetcher() });
    assert.equal(result.complete, true);
    assert.equal(result.items.length, count);
    assert.equal(result.items[0].name, '末尾最低价');
    assert.equal(result.items[0].price, 0.1);
    assert.equal(result.items.at(-1).price, null);
    assert.ok(result.items.some(row => row.stock === 0));
    assert.equal(new URL(productUrl(shop, result.items[0].id)).origin, shop.origin);
  });
}

test('16688 截断与总数未公开分别标记，保留已读商品', async () => {
  const shop = identifyShop(sampleUrls[0]);
  for (const mode of ['short','no-total']) {
    const result = await readShop(shop, {fetcher:fetcher(mode)});
    assert.equal(result.complete, false);
    assert.equal(Boolean(result.unverified), mode === 'no-total');
    assert.equal(result.items.length, 33);
    assert.equal(result.expected, mode === 'short' ? 43 : null);
  }
});

test('分页缺失、重复及 429 都保留第一页并停止', async () => {
  const shop = {...identifyShop(sampleUrls[2]), delay:0};
  for (const mode of ['short','duplicate','limited']) {
    const result = await readShop(shop, {fetcher:fetcher(mode)});
    assert.equal(result.complete, false);
    assert.equal(result.items.length, 50);
    assert.equal(result.expected, 54);
    assert.match(result.error, /分页|重复|429/);
    if (mode === 'limited') assert.ok(result.retryAt - Date.now() > 30000);
  }
});

test('只识别支持的平台店铺路径，缓存按平台和店铺隔离且五分钟过期', async () => {
  assert.equal(identifyShop('https://wzyp.cn/merchant'), null);
  assert.equal(identifyShop('https://catfk.com.evil.example/shop/lufei'), null);
  assert.equal(identifyShop('https://catfk.com/shop/a%2Fb'), null);
  const cache = {};
  const storage = {
    get: async key => key === null ? {...cache} : {[key]:cache[key]},
    set: async values => Object.assign(cache, values),
    remove: async keys => keys.forEach(key => delete cache[key]),
  };
  const shop = identifyShop(sampleUrls[1]), at = 100000;
  await saveCatalogCache(storage, shop, [{id:'card0'}], at);
  assert.equal((await loadCatalogCache(storage, shop, at + cacheTtl - 1)).fresh, true);
  assert.equal((await loadCatalogCache(storage, shop, at + cacheTtl)).fresh, false);
  assert.equal(await loadCatalogCache(storage, identifyShop('https://catfk.com/shop/another'), at), null);
  assert.equal(await loadCatalogCache(storage, identifyShop(sampleUrls[2]), at), null);
});
