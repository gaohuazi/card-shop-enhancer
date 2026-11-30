import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { registerCatalogBroker } from '../catalog-broker.js';

export default defineBackground(() => {
  registerCatalogBroker(browser.runtime, browser.storage.local);
});
