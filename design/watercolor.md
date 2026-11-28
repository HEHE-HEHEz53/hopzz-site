# 主站 hopzz.top：水彩画风（Watercolor Style）

来源：StyleKit `watercolor-style`（MCP 取得，live catalogue）

## Tokens

```css
:root {
  --wc-paper: #faf8f5;        /* 暖纸底 */
  --wc-paper-2: #f0ebe3;
  --wc-ink: #3a3a3a;
  --wc-blue: #4a6fa5;         /* 主色 */
  --wc-rose: #b4788c;
  --wc-sage: #78a082;
  --wc-gold: #c9a84c;
  --wc-sand: #e8a87c;
  --wc-mint: #85cdca;
  --wc-muted: #8a8a8a;

  --wc-shadow-sm: 0 2px 10px rgba(74, 111, 165, 0.10);
  --wc-shadow-md: 0 4px 20px rgba(74, 111, 165, 0.12);
  --wc-shadow-lg: 0 8px 30px rgba(74, 111, 165, 0.15);
}
```

## 规则

- 背景 `#faf8f5`，可用柔和水彩渐变（蓝/玫/鼠尾草/金，透明度 10–25%）
- 卡片：`rounded-2xl md:rounded-3xl`、1px `rgba(74,111,165,.2)` 细边、柔和扩散阴影
- 标题用**衬线**、`font-light`、宽字距；正文无衬线 light
- 按钮：圆角、柔和阴影、hover 轻微放大 `scale(1.02)`、active `scale(0.98)`
- 输入：圆角、半透明白 `rgba(255,255,255,.6)`、细边
- 保留水彩鲸鱼娘 hero 图，不加滤镜

## 禁止

- 直角、粗黑边、硬阴影（`2px 2px 0`）、纯黑背景/文字、`font-black`/`font-bold`、高饱和刺眼色

## 交互

`transition: all .4s ease-out`；焦点 `outline: 2px solid #4a6fa5; outline-offset: 3px`
