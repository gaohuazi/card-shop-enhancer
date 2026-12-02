import { resolve } from 'node:path';
import { defineConfig } from 'wxt';

const icons = { 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png', 128: 'icons/128.png' };

export default defineConfig({
  hooks: {
    'build:publicAssets'(wxt, files) {
      files.push({ absoluteSrc: resolve(wxt.config.root, 'LICENSE'), relativeDest: 'LICENSE' });
    },
  },
  manifest: {
    name: '卡网店铺商品浏览助手',
    description: '在 16688、云猫和链动小铺的店铺页集中查看公开商品，按售价从低到高排序，支持多关键词搜索、排除缺货和自定义分页。',
    icons,
    action: { default_icon: icons, default_title: '卡网店铺商品浏览助手' },
    permissions: ['storage'],
    minimum_chrome_version: '120',
  },
  manifestVersion: 3,
});
