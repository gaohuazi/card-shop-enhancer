import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { catalogFixture, sampleUrls } from './fixtures.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const extension = fileURLToPath(new URL('../.output/chrome-mv3', import.meta.url));
const manifest = JSON.parse(await readFile(path.join(extension, 'manifest.json'), 'utf8'));
assert.equal(manifest.action.default_popup, 'popup.html');
assert.equal(manifest.name, '卡网店铺商品浏览助手');
assert.equal(manifest.background.service_worker, 'background.js');
const browsers = [
  ['Chrome', process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'],
  ['Edge', process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'],
];
const mode = process.argv.includes('--live') ? 'live' : 'fixture';
const evidence = process.env.SHOP_EXTENSION_TEST_OUTPUT;
if (evidence) await mkdir(evidence, { recursive: true });

for (const [name, executablePath] of browsers) {
  const profile = await mkdtemp(path.join(tmpdir(), 'card-shop-test-'));
  let context;
  try {
    context = await chromium.launchPersistentContext(profile, {
      executablePath,
      headless: true,
      viewport: { width: 1280, height: 800 },
      ignoreDefaultArgs: ['--disable-extensions'],
      args: ['--enable-unsafe-extension-debugging'],
    });
    const page = context.pages()[0] || await context.newPage();
    const session = await context.browser().newBrowserCDPSession();
    const loaded = await session.send('Extensions.loadUnpacked', { path: extension });
    assert.match(loaded.id, /^[a-p]{32}$/);
    if (mode === 'fixture') await verifyFixture(context, page, name, loaded.id);
    else await verifyLive(page, name);
  } finally {
    await context?.close();
    await rm(profile, { recursive:true, force:true, maxRetries:4, retryDelay:250 });
  }
}

async function verifyFixture(context, page, browserName, extensionId) {
  let scenario = 'complete', requests = 0, sharedRequests = 0;
  let releaseSecondPage;
  const secondPageGate = new Promise(resolve => { releaseSecondPage = resolve; });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await context.route(/^https:\/\/(www\.16688\.(store|com\.cn)|catfk\.com|wzyp\.cn)\//, async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.pathname.startsWith('/shopApi/')) {
      requests++;
      const body = request.postDataJSON();
      if (request.method() !== 'POST' || body.token && !['lufei','other','shared'].includes(body.token)) throw new Error('Unexpected catalog request');
      if (body.token === 'shared') {
        sharedRequests++;
        if (body.goods_type === 'card' && body.current === 2) await secondPageGate;
      }
      const response = catalogFixture(url.href, body, scenario);
      await route.fulfill({ status:response.status, headers:Object.fromEntries(response.headers), body:await response.text() });
    } else if (url.pathname.startsWith('/shop/') || request.isNavigationRequest()) {
      await route.fulfill({contentType:'text/html; charset=utf-8',body:'<!DOCTYPE html><html lang="zh-CN"><title>测试店铺</title><h1>测试店铺</h1><p>官方店铺首页只有分类。</p></html>'});
    } else await route.abort();
  });
  const open = page.getByRole('button', {name:'查看全部商品', exact:true});
  const dialog = page.getByRole('dialog', {name:'全部商品'});
  const status = dialog.getByRole('status');
  for (const [url, count] of sampleUrls.map((url,i) => [url,[33,54,54,33][i]])) {
    const before = requests;
    await page.goto(url);
    await open.waitFor({ timeout: 8000 });
    assert.equal(requests,before);
    await open.click();
    await waitText(status,new RegExp('已加载全部 '+count+' 件'));
    assert.equal(await dialog.getByRole('listitem').count(),30);
    const first = dialog.getByRole('listitem').first();
    assert.match(await first.innerText(),/末尾最低价/);
    assert.match(await first.innerText(),/0\.10/);
    const link = new URL(await first.getByRole('link').getAttribute('href'));
    assert.equal(link.origin,new URL(url).origin);
    assert.match(link.pathname,/^\/(item|goods)\//);
    await dialog.getByRole('button',{name:'下一页'}).click();
    assert.match(await dialog.getByRole('listitem').last().innerText(),/价格未知/);
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    const after = requests;
    await open.click();
    await waitText(status,/更新于/);
    assert.equal(requests,after);
    assert.ok(after>before);
    await page.keyboard.press('Escape');
  }

  const leader = await context.newPage();
  const follower = await context.newPage();
  const sharedShopUrl = 'https://catfk.com/shop/shared';
  const leaderDialog = leader.getByRole('dialog',{name:'全部商品'});
  const followerDialog = follower.getByRole('dialog',{name:'全部商品'});
  try {
    await Promise.all([leader.goto(sharedShopUrl), follower.goto(sharedShopUrl)]);
    await leader.getByRole('button',{name:'查看全部商品',exact:true}).click();
    await waitText(leaderDialog.getByRole('status'), /正在读取 50 \/ 54/);
    assert.equal(await leaderDialog.getByRole('listitem').count(),0);
    await follower.getByRole('button',{name:'查看全部商品',exact:true}).click();
    await waitText(followerDialog.getByRole('status'), /正在读取 50 \/ 54/);
    assert.equal(await followerDialog.getByRole('listitem').count(),0);
    await leaderDialog.getByRole('button',{name:'关闭商品目录'}).click();
    await leaderDialog.waitFor({state:'hidden'});
    releaseSecondPage();
    await waitText(followerDialog.getByRole('status'), /已加载全部 54 件/);
    assert.equal(sharedRequests,6,'两个标签页只应发出一轮六个目录请求');
    assert.match(await followerDialog.getByRole('listitem').first().innerText(),/末尾最低价/);
    await leader.getByRole('button',{name:'查看全部商品',exact:true}).click();
    await waitText(leaderDialog.getByRole('status'), /更新于/);
    assert.equal(sharedRequests,6);
  } finally {
    releaseSecondPage();
    await Promise.all([leader.close(), follower.close()]);
  }

  await page.goto(sampleUrls[2]);
  await page.locator('.shop').filter({hasText:'链动小铺 / lufei'}).waitFor({state:'attached'});
  await page.evaluate(() => history.pushState({}, '', '/shop/other'));
  await page.locator('.shop').filter({hasText:'链动小铺 / other'}).waitFor({state:'attached'});
  await open.click();
  await waitText(status,/正在读取/);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});

  await page.setViewportSize({width:390,height:844});
  await page.goto('https://wzyp.cn/shop/other');
  scenario = 'limited';
  await open.click();
  await waitText(status,/部分结果.*50 \/ 54 件.*429/);
  assert.equal(await dialog.getByRole('listitem').count(),30);
  assert.equal(await dialog.getByRole('button',{name:/秒后可刷新/}).isDisabled(),true);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth>innerWidth),false);
  if (evidence) await page.screenshot({path:path.join(evidence,browserName.toLowerCase()+'-mobile.png')});

  await page.setViewportSize({width:1280,height:800});
  await page.goto('https://catfk.com/shop/other');
  scenario = 'short';
  await open.click();
  await waitText(status,/部分结果.*50 \/ 54 件.*分页/);
  scenario = 'complete';
  await dialog.getByRole('button',{name:'刷新目录'}).click();
  await waitText(status,/已加载全部 54 件/);
  const received = requests;
  const search = dialog.getByRole('searchbox',{name:'搜索商品'});
  const sizes = dialog.getByRole('combobox',{name:'每页商品数'});
  const pages = dialog.getByRole('combobox',{name:'跳转页码'});
  await sizes.selectOption('10');
  assert.equal(await dialog.getByRole('listitem').count(),10);
  await pages.selectOption('3');
  assert.equal(await pages.inputValue(),'3');
  await search.fill('ＣＡＲＤ５　商品');
  assert.equal(await pages.inputValue(),'1');
  assert.equal(await dialog.getByRole('listitem').count(),2);
  await dialog.getByRole('checkbox',{name:'排除缺货'}).check();
  assert.equal(await dialog.getByRole('listitem').count(),1);
  assert.match(await dialog.getByRole('listitem').first().innerText(),/card5\b/);
  await search.fill('找不到的 商品');
  await dialog.getByText('暂无匹配商品').waitFor();
  await dialog.getByRole('button',{name:'清空搜索'}).click();
  assert.equal(await search.inputValue(),'');
  assert.equal(await dialog.getByRole('listitem').count(),10);
  assert.equal(requests,received);
  assert.equal(await dialog.getByRole('link',{name:/开发者推广/}).getAttribute('href'),'https://lufeiai.shop/');
  if (evidence) await page.screenshot({path:path.join(evidence,browserName.toLowerCase()+'-desktop.png')});

  const another = await context.newPage();
  await another.goto(sampleUrls[0]);
  const anotherEntry = another.getByRole('button',{name:'查看全部商品',exact:true});
  await anotherEntry.waitFor();
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/${manifest.action.default_popup}`);
  const toggle = popup.getByRole('switch',{name:'启用店铺工具'});
  assert.equal(await popup.getByRole('link',{name:/开发者推广/}).getAttribute('href'),'https://lufeiai.shop/');
  await toggle.uncheck();
  await waitText(popup.getByRole('status'),/已关闭/);
  await dialog.waitFor({state:'detached'});
  await anotherEntry.waitFor({state:'detached'});
  await page.reload();
  assert.equal(await open.count(),0);
  await toggle.check();
  await anotherEntry.waitFor();
  await open.waitFor();
  await open.click();
  await waitText(status,/更新于/);
  assert.equal(await sizes.inputValue(),'10');
  assert.equal(await dialog.getByRole('checkbox',{name:'排除缺货'}).isChecked(),true);
  if (evidence) await popup.locator('main').screenshot({path:path.join(evidence,browserName.toLowerCase()+'-popup.png')});
  await another.close();
  await popup.close();
  assert.deepEqual(errors,[]);
  await page.goto('https://catfk.com/merchant');
  assert.equal(await open.count(),0);
  console.log(browserName + ' 实际安装通过，验证同店跨标签页共用一次读取、加载进度、搜索、库存筛选和分页');
}

async function waitText(locator, pattern) {
  const page = locator.page();
  const deadline = Date.now()+18_000;
  while (Date.now()<deadline) {
    if (await locator.isVisible() && pattern.test(await locator.innerText())) return;
    await page.waitForTimeout(100);
  }
  assert.match(await locator.innerText(),pattern);
}

async function verifyLive(page, browserName) {
  for (const url of sampleUrls) {
    try {
      const response = await page.goto(url,{waitUntil:'commit',timeout:20000});
      if ([403,429].includes(response.status())) {
        console.log(JSON.stringify({browser:browserName,url,http:response.status(),status:'原站限制访问'}));
        continue;
      }
      const open = page.getByRole('button',{name:'查看全部商品',exact:true});
      await open.click({timeout:18000});
      const status = page.getByRole('dialog',{name:'全部商品'}).getByRole('status');
      await waitText(status,/已加载全部|暂无公开|部分结果|已读取|未能读取|限流/);
      console.log(JSON.stringify({browser:browserName,url,http:response.status(),status:await status.innerText()}));
    } catch (error) {
      console.log(JSON.stringify({browser:browserName,url,error:error.message.split('\n')[0]}));
    }
  }
}
