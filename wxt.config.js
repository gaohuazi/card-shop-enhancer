import { defineConfig } from 'wxt';

const icons = { 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png', 128: 'icons/128.png' };

export default defineConfig({
  manifest: {
    name: '路飞店铺商品排序',
    description: '查看 16688、云猫、链动小铺公开店铺商品，支持价格排序、多词搜索和库存筛选。',
    icons,
    action: { default_icon: icons, default_title: '路飞店铺商品排序' },
    permissions: ['storage'],
    minimum_chrome_version: '120',
  },
  manifestVersion: 3,
});
