import { readShop } from './catalog.js';
import { catalogPortName } from './catalog-channel.js';

export function createCatalogClient(shop, runtime) {
  let port, pending, assignment;

  function send(channel, message) {
    try {
      channel.postMessage(message);
      return true;
    } catch {
      return false;
    }
  }

  function settle(callback) {
    const waiter = pending;
    if (!waiter) return;
    pending = null;
    waiter.signal.removeEventListener('abort', waiter.abort);
    callback(waiter);
  }

  function stopReading() {
    assignment?.controller.abort();
    assignment = null;
  }

  function connect() {
    const channel = runtime.connect({ name: catalogPortName });
    channel.onMessage.addListener(message => {
      if (channel !== port) return;
      if (message.type === 'start') {
        stopReading();
        const id = message.id;
        const controller = new AbortController();
        assignment = { id, controller };
        const signal = controller.signal;
        void readShop(shop, {
          signal,
          onProgress: progress => send(channel, { ...progress, type: 'progress', id }),
        }).then(result => {
          if (!signal.aborted) send(channel, { type: 'result', id, result });
        }).catch(() => {
          if (!signal.aborted) send(channel, { type: 'result', id, result: {
            complete: false, items: [], expected: null, error: '目录暂时无法读取，请刷新再试。',
          } });
        }).finally(() => {
          if (assignment?.id === id) assignment = null;
        });
      } else if (message.type === 'stop' && assignment?.id === message.id) {
        stopReading();
      } else if (message.type === 'progress') {
        pending?.onProgress?.(message);
      } else if (message.type === 'result') {
        settle(waiter => waiter.resolve(message.result));
      }
    });
    channel.onDisconnect.addListener(() => {
      if (channel !== port) return;
      port = null;
      stopReading();
      settle(waiter => waiter.reject(new Error('目录连接已断开，请刷新再试。')));
    });
    return channel;
  }

  return {
    load({ signal, onProgress }) {
      signal.throwIfAborted();
      port ||= connect();
      const channel = port;
      return new Promise((resolve, reject) => {
        function abort() {
          send(channel, { type: 'unsubscribe' });
          settle(waiter => waiter.reject(signal.reason));
        }
        pending = { signal, onProgress, resolve, reject, abort };
        signal.addEventListener('abort', abort, { once: true });
        if (!send(channel, { type: 'subscribe' })) {
          settle(waiter => waiter.reject(new Error('目录连接不可用，请刷新再试。')));
        }
      });
    },
    dispose() {
      const channel = port;
      port = null;
      stopReading();
      settle(waiter => waiter.reject(new DOMException('目录已关闭', 'AbortError')));
      channel?.disconnect();
    },
  };
}
