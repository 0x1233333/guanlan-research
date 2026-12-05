# 内容绘图工具

实现位于 `prototype/vela-content-tools.js` 和 `prototype/vela-content-tools.css`，使用 Vela 公开绘图注册接口。内容写入原生绘图的 `props`，随 `drawings.toJSON()` / `fromJSON()` 保存恢复，并支持原生对象树选择、隐藏、锁定、删除及撤销。

| 工具 | 内容与编辑 |
| --- | --- |
| 固定文字 `anchoredtext` | 多行文字、字号；以屏幕比例保存位置和大小。 |
| 固定笔记 `anchorednote` | 独立标题与多行正文、字号；以屏幕比例保存位置和大小。 |
| 表格 `table` | 真实单元格编辑，1–20 行、1–12 列；增大保留已有内容，缩小删除末尾单元格。 |
| 图片 `image` | 从本机选择 PNG、JPEG、WebP 或 GIF；图片在卡片内保持比例显示。 |
| X 帖子 `xpost` | 输入完整的 X / Twitter 帖子 URL，通过本机 `/api/embed/x-post` 获取官方 oEmbed；只显示其实际正文、作者、来源链接和获取时间。 |

工具单击放置后打开编辑器；卡片的“编辑”按钮、正文双击或原生“编辑内容”动作可再次编辑。程序复制、恢复或图表联动副本不会自动打开编辑器。

五项工具均可拖动标题栏移动、拖动右下角缩放。分隔按钮支持方向键，Shift 加速；Escape 或指针取消会还原本次拖动，鼠标释放才提交保存。所有内容卡采用屏幕比例坐标，平移和缩放行情不会改变其屏幕位置；改变图表区域大小时按比例调整。

## 本机图片与帖子来源

图片输入上限为 2 MB、2000 万像素；在浏览器内缩小至最长边不超过 1280 像素、编码后不超过约 512 KB，并以 data URL 保存进绘图记录。GIF 等动画保存为静态帧。不接受 SVG 或远程图片 URL。选择、解码、缩放和存储都在本机完成，不会上传图片。工作区保存受浏览器本地存储容量限制，宿主负责提示存储失败。

载入 X 帖子时只把帖子 URL 发给本机代理，由代理查询官方 oEmbed。前端提取纯文本，不执行返回的 HTML 或第三方脚本。接口失败时显示原因，用户可自行粘贴实际正文并勾选“手动引用（未核验）”；这类记录不伪造作者或获取时间，也不会被标为官方加载内容。修改已加载正文后，必须改为手动引用才能保存。

## 宿主接入与边界

先调用 `registerContentTools()`，再创建图表或读取 `CONTENT_TOOL_CATALOG`。图表 ready 后调用：

```js
const content = installContentTools(nativeChart, cellElement, {
  onChange: saveWorkspace,
  embedEndpoint: '/api/embed/x-post',
});
// 销毁图表前：
content.destroy();
```

当前 adapter 挂载到 `.vela-cell`，避免覆盖原生侧栏和对象树。CSS 需要加载；本机图片解码使用临时 blob URL，页面 CSP 的 `img-src` 需要允许 `blob:` 和 `data:`。

富内容由 DOM 层显示，Vela 原生 canvas 截图/导出不包含该层。普通整页浏览器截图可以包含它；没有声称已实现内容卡的原生 canvas 导出。

## 验证

`node --test tests/vela-content-tools.test.mjs`：19 项测试通过，覆盖五类原生 JSON 保存恢复、固定位置、表格增减行列、图片输入约束、帖子 URL/来源校验、实际控制器编辑与撤销、锁定隐藏、拖动取消与缩放，以及程序复制不抢焦点。控制器交互测试使用 DOM fixture；不把它等同于真实账户或全部浏览器流程验收。
