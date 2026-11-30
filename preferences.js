export const enabledKey = 'shop-catalog:enabled';
export const pageSizeKey = 'shop-catalog:page-size';
export const hideOutOfStockKey = 'shop-catalog:hide-out-of-stock';
export const pageSizes = [10, 20, 30, 50, 100];
export const normalizePageSize = value => pageSizes.includes(Number(value)) ? Number(value) : 30;
