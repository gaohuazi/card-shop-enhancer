export const sampleUrls = [
  'https://www.16688.store/shop/LUFEI',
  'https://catfk.com/shop/lufei',
  'https://wzyp.cn/shop/lufei',
  'https://www.16688.com.cn/shop/LUFEI',
];

export function catalogFixture(url, body, mode = 'complete') {
  const { origin, pathname } = new URL(url);
  if (pathname === '/shopApi/shop/detail') {
    return Response.json({ code: 1, data: { shop_no: 'S601497', shop_alias: body.shop_no } });
  }
  if (pathname === '/shopApi/goods/list') {
    if (body.shop_no !== 'S601497' || body.goods_category_no || body.keywords) throw new Error('错误的 16688 查询范围');
    const list = Array.from({ length: 33 }, (_, i) => ({
      goods_no: 'G' + (i + 1),
      name: i === 32 ? '末尾最低价' : '店铺商品 ' + (i + 1),
      price: i === 32 ? '0.10' : i === 30 ? '' : i + 10,
      stock_available_quantity: i === 0 ? 0 : 2,
    }));
    return Response.json({ code: 1, data: { list, ...(mode === 'no-total' ? {} : {total:mode === 'short' ? 43 : list.length}) } });
  }
  const shop = { token: body.token, link: origin + '/shop/' + body.token,
    goods_count: 54, card_count: 51, article_count: 1, resource_count: 1, equity_count: 1 };
  if (pathname === '/shopApi/Shop/info') return Response.json({ code: 1, data: shop });
  if (pathname !== '/shopApi/Shop/goodsList' || body.keywords || body.category_id !== 0 || body.pageSize !== 50) {
    throw new Error('错误的平台查询范围');
  }
  if (body.current === 2 && mode === 'limited') return new Response('', { status: 429, headers: {'Retry-After': '32'} });
  const type = body.goods_type, total = shop[type + '_count'];
  const count = Math.min(total - (body.current - 1) * 50, 50);
  const list = Array.from({ length: count }, (_, i) => {
    const id = type + (body.current === 2 && mode === 'duplicate' ? 0 : (body.current - 1) * 50 + i);
    return {
      goods_type: type, goods_key: id, link: origin + '/item/' + id, user: shop,
      name: type === 'equity' ? '末尾最低价' : '店铺商品 ' + id,
      price: type === 'equity' ? '0.10' : type === 'resource' ? null : i + 15,
      extend: { stock_count: i === 0 ? 0 : 15, show_stock_type: 0 },
    };
  });
  return Response.json({ code: 1, data: { list: body.current === 2 && mode === 'short' ? [] : list, total } });
}
