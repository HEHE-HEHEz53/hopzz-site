# 统一视觉规范：新拟物派（Neumorphism）

来源：StyleKit `neumorphism`（通过 MCP `stylekit_get_style` 取得，live catalogue）
本文件是 hopzz 各站点的唯一视觉基准，所有页面按这份执行。

## 光源

光固定在左上：**左上白色高光，右下冷灰暗影**。禁止反向。

## Tokens

```css
:root {
  --neu-base: #e0e5ec;          /* 页面和所有元素的共同底色 */
  --neu-shadow: #b8bcc2;        /* 右下暗影，只用于阴影 */
  --neu-highlight: #ffffff;     /* 左上高光，只作为阴影出现，不当填充色 */
  --neu-blurple: #6d5dfc;       /* 主行动 / 选中 */
  --neu-coral: #ff6b6b;         /* 警示 / 删除 */
  --neu-mint: #4ecdc4;          /* 成功 */
  --neu-text: #3d4451;
  --neu-text-muted: #6b7280;
  --neu-text-faint: #8b93a1;

  --neu-raised: 8px 8px 16px var(--neu-shadow), -8px -8px 16px var(--neu-highlight);
  --neu-raised-sm: 4px 4px 8px var(--neu-shadow), -4px -4px 8px var(--neu-highlight);
  --neu-recessed: inset 8px 8px 16px var(--neu-shadow), inset -8px -8px 16px var(--neu-highlight);
  --neu-recessed-sm: inset 4px 4px 8px var(--neu-shadow), inset -4px -4px 8px var(--neu-highlight);

  --r-card: 24px;
  --r-btn: 16px;
  --r-pill: 999px;
}
```

## 组件规则

| 组件 | 规则 |
|---|---|
| 卡片 | 凸起 8/8/16，圆角 24，无边框，无换色 |
| 按钮 | 默认凸起；hover 阴影**缩小**到 4/4/8；active 翻成 inset；**禁止 translate** |
| 输入框 | 凹陷 8/8/16；focus 只把阴影染成 blurple 30%，不位移 |
| 开关 | 轨道凹陷，旋钮凸起；开启时旋钮填 blurple |
| 选中态 | 凹陷（inset），不靠换底色 |

## 禁止

- 纯黑 / 纯白背景（用 `#e0e5ec`、`#f0f0f3`）
- 渐变背景（`linear-gradient` 大面积背景）
- 粗边框（≥2px）、锐利 1px 硬边框做主分割
- 按钮用 `translate` 位移
- hover 时阴影变大
- 深色底上做新拟物（深色主题直接关掉，统一浅色）

## 过渡

`transition: box-shadow 0.2s ease-in-out, color 0.2s ease-in-out;`（200–300ms）

## 无障碍

- 焦点必须可见：`outline: 2px solid var(--neu-blurple); outline-offset: 3px;`
- 文字对比：正文 `#3d4451` 在 `#e0e5ec` 上约 9:1，弱文字 `#6b7280` 约 4.6:1（AA）
- 尊重 `prefers-reduced-motion`
