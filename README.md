# 卡网店铺商品浏览助手

一个 Chrome / Edge 扩展。在 **16688、云猫、链动小铺**的公开店铺页，把当前店铺的商品集中到一个列表里，方便找低价商品、搜关键词和筛掉缺货商品。

## 主要功能

1. **集中查看店铺商品**：点击店铺页右下角的「查看全部商品」，在一个面板里浏览当前店铺的公开目录。即使原站没有「查看全部」按钮，也能打开。
2. **按价格从低到高看**：先汇总已读商品，再按公开售价排序和分页。即使最低价商品原本在最后一页，也会排到前面。没有公开价格的商品排在最后。
3. **用多个关键词找商品**：例如输入 `gemini pro 成品`。用空格隔开关键词，每个词都要匹配商品名称或编号，顺序不限。
4. **隐藏已缺货的商品**：勾选「排除缺货」即可。列表显示售价和库存状态，点击商品名可打开原站商品页。
5. **自选每页条数和跳页**：支持每页 10、20、30、50 或 100 件，可直接跳到指定页码。搜索和筛选覆盖整个已读取的目录。
6. **重开快速浏览，随时手动刷新**：核验完整的目录在本地缓存 5 分钟。点「刷新目录」可重新读取。遇到限流、缺页或无法核对总数时，面板会显示已读商品和原因。
7. **一键开启或关闭**：点击浏览器工具栏里的扩展图标，切换「启用店铺工具」。关闭后，已打开的店铺页也会收起入口和面板。

## 安装与使用

1. 从 [GitHub Releases](https://github.com/gaohuazi/card-shop-enhancer/releases/latest) 下载附件中的扩展 ZIP 并解压。
2. 在 Chrome 打开 `chrome://extensions`，或在 Edge 打开 `edge://extensions`。开启「开发者模式」，点击「加载已解压的扩展程序」，选中含 `manifest.json` 的目录。
3. 打开或刷新下方任一测试店铺，点击右下角的「查看全部商品」。

Release 同时提供签名 CRX。有关直接安装和更新，请参见 [中文安装说明](INSTALL.zh-CN.md)。

## 支持平台与测试店铺

| 平台 | 测试地址 | 示例商品数 |
| --- | --- | ---: |
| 16688 | [路飞AI店](https://www.16688.store/shop/LUFEI) · [同店备用入口](https://www.16688.com.cn/shop/LUFEI) | 315 |
| 云猫 | [路飞AI店](https://catfk.com/shop/lufei) | 153 |
| 链动小铺 | [路飞AI店](https://wzyp.cn/shop/lufei) | 468 |

示例数量会随店铺上下架变化，以当次读取为准。

## 数据与权限

扩展仅读取当前店铺的公开商品目录。搜索、筛选、设置与缓存均在本机浏览器中处理。使用扩展无需提供账号凭据。面板和工具栏弹窗内设有「开发者推广」链接，点击后打开 [开发者低价商品汇总商城](https://lufeiai.shop/)。

## 开发与测试

使用 Node.js 22.12 或以上版本。

```sh
npm ci
npm test
npm run zip
```

解压版位于 `.output/chrome-mv3`，ZIP 位于 `.output`。已安装 Playwright 时，可运行 `node test/browser.mjs` 在独立浏览器配置下模拟三平台店铺，或运行 `node test/browser.mjs --live` 只读检查真实店铺。可用 `CHROME_PATH` 和 `EDGE_PATH` 指定浏览器。仅安装了 Playwright Core 时，将 `PLAYWRIGHT_MODULE` 指向其入口。

站内列表交互参考 [ListLens](https://github.com/andrea6687/ListLens)，分页思路参考 [Pagetual](https://hoothin.github.io/UserScripts/Pagetual/)。
