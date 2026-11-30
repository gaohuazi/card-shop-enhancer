import { browser } from 'wxt/browser';
import { enabledKey } from '../../preferences.js';
import './style.css';

const storage = browser.storage.local;
const toggle = document.querySelector('#enabled');
const status = document.querySelector('.status');

function showEnabled(value) {
  toggle.checked = value;
  status.textContent = value ? '已开启 · 店铺页显示商品工具入口' : '已关闭 · 店铺页隐藏入口并停止读取';
}

try {
  const saved = await storage.get(enabledKey);
  showEnabled(saved[enabledKey] !== false);
  toggle.disabled = false;
} catch {
  status.textContent = '设置暂时不可读取，请重新打开。';
}

toggle.addEventListener('change', async () => {
  const value = toggle.checked;
  toggle.disabled = true;
  try {
    await storage.set({ [enabledKey]: value });
    showEnabled(value);
  } catch {
    showEnabled(!value);
    status.textContent = '设置保存失败，请重试。';
  } finally {
    toggle.disabled = false;
  }
});
