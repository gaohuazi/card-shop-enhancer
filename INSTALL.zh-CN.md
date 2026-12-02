# 卡网店铺商品浏览助手安装说明

支持桌面版 Chrome 和 Microsoft Edge 120 或更新版本。

## 推荐方式

1. 在 [GitHub Release](https://github.com/gaohuazi/card-shop-enhancer/releases/latest) 的 **Assets** 下载 `card-shop-enhancer-v*.zip`，解压到一个固定目录。
2. Chrome 打开 `chrome://extensions`，Edge 打开 `edge://extensions`。
3. 开启「开发者模式」，点击「加载已解压的扩展程序」。
4. 选中直接包含 `manifest.json` 的目录，确认扩展名称和版本。
5. 刷新支持的公开店铺页面，点击右下角「查看全部商品」。工具栏图标可开启或关闭扩展。

Release 中提供 `SHA256SUMS.txt`，用于核对安装包下载是否完整。GitHub 自动生成的 `Source code (zip)` 是源码包，安装时请选择带版本号的扩展 ZIP。

## CRX 安装

如果你的浏览器环境允许安装本地 CRX，可以将下载的 `card-shop-enhancer-v*.crx` 拖到扩展管理页，并按浏览器提示确认。普通 Windows 和 macOS 上的 Chrome 会限制商店外 CRX 安装，Edge 的支持也取决于管理策略。遇到拦截时，请使用上面的 ZIP 安装方式。

## 更新

已通过「加载已解压的扩展程序」安装的用户，将新版 ZIP 解压到原安装目录，再在扩展管理页点击「重新加载」，然后刷新店铺页。首次安装建议固定保存目录，便于以后覆盖更新。
