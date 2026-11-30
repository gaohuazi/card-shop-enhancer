import { identifyShop, saveCatalogCache } from './catalog.js';
import { catalogCooldownKey, catalogPortName } from './catalog-channel.js';

export function registerCatalogBroker(runtime, storage) {
  const jobs = new Map();
  let sequence = 0;

  function send(port, message) {
    try {
      port.postMessage(message);
      return true;
    } catch {
      return false;
    }
  }

  function start(job) {
    job.progress = null;
    for (const port of job.subscribers) {
      const id = ++sequence;
      if (send(port, { type: 'start', id })) {
        job.leader = port;
        job.id = id;
        return;
      }
      job.subscribers.delete(port);
    }
    jobs.delete(job.shop.cacheKey);
  }

  async function finish(job, result) {
    job.finishing = true;
    try {
      if (result.complete) await saveCatalogCache(storage, job.shop, result.items);
      if (result.retryAt > Date.now()) await storage.set({ [catalogCooldownKey(job.shop)]: result.retryAt });
    } catch { /* A storage failure does not hide the current catalogue. */ }
    jobs.delete(job.shop.cacheKey);
    for (const port of job.subscribers) send(port, { type: 'result', result });
  }

  runtime.onConnect.addListener(port => {
    if (port.name !== catalogPortName) return;
    const sender = port.sender;
    const shop = sender?.id === runtime.id && sender.frameId === 0 && sender.url ? identifyShop(sender.url) : null;
    if (!shop) {
      port.disconnect();
      return;
    }
    const key = shop.cacheKey;

    function unsubscribe(disconnected = false) {
      const job = jobs.get(key);
      if (!job) return;
      job.subscribers.delete(port);
      if (job.finishing) return;
      if (!job.subscribers.size) {
        jobs.delete(key);
        if (!disconnected || job.leader !== port) send(job.leader, { type: 'stop', id: job.id });
      } else if (disconnected && port === job.leader) {
        for (const survivor of job.subscribers) send(survivor, { type: 'progress', count: 0, expected: null });
        start(job);
      }
    }

    port.onDisconnect.addListener(() => unsubscribe(true));
    port.onMessage.addListener(message => {
      let job = jobs.get(key);
      if (message?.type === 'subscribe') {
        if (!job) {
          job = { shop, subscribers: new Set() };
          jobs.set(key, job);
        }
        job.subscribers.add(port);
        if (!job.leader) start(job);
        else if (job.progress) send(port, job.progress);
        return;
      }
      if (message?.type === 'unsubscribe') {
        unsubscribe();
        return;
      }
      if (!job || job.finishing || port !== job.leader || message?.id !== job.id) return;
      if (message.type === 'progress') {
        job.progress = { type: 'progress', count: message.count, expected: message.expected };
        for (const watcher of job.subscribers) send(watcher, job.progress);
      } else if (message.type === 'result') {
        void finish(job, message.result);
      }
    });
  });
}
