import { defineConfig } from 'wxt';

const icons = { 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png', 128: 'icons/128.png' };

export default defineConfig({
  manifest: {
    name: '卡网商品增强',
    description: '支持 16688、云猫、链动小铺公开店铺全量查看、售价排序、多关键词搜索、缺货筛选和自定义分页。',
    icons,
    action: { default_icon: icons, default_title: '卡网商品增强' },
    permissions: ['storage'],
    minimum_chrome_version: '120',
  },
  manifestVersion: 3,
});
