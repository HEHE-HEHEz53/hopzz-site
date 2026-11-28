# 工作室 studio.hopzz.top：编辑杂志风（Editorial）

来源：StyleKit `editorial`（MCP 取得，live catalogue）

## Tokens

```css
:root {
  --ed-paper: #f9f8f6;        /* 暖米纸 */
  --ed-ink: #1c1c1c;          /* 柔和黑 */
  --ed-muted: #6b7280;
  --ed-accent: #816d70;       /* 陈玫，仅用于引文标记与选中态，面积 ≤ 一屏 2% */
  --ed-line: rgba(28, 28, 28, 0.12);
  --ed-line-strong: rgba(28, 28, 28, 0.24);
}
```

## 规则

- 背景 `#f9f8f6`；文字 `#1c1c1c`，层次用透明度：60% 次要 / 40% 辅助 / 10% 分隔线
- **标题衬线**（`Georgia, "Songti SC", "Noto Serif SC", serif`），`tracking-tight`；正文无衬线
- **禁止阴影**（`box-shadow: none`），**禁止圆角**（`border-radius: 0`）
- 分隔用 1px 细线；卡片用 1px 边框或仅底边
- 标签：`text-xs uppercase letter-spacing: .2em`
- 按钮：方角、细边或纯文字 + hover 下划线；主按钮反白（黑底米字）
- 输入：底线式（只留底边），focus 时底边变实黑
- 留白要大：区块间距 32–64px，卡片内边距 24–32px
- 唯一彩色：陈玫 `#816d70`，只用于当前选中项/引文，禁止其它装饰色
- 动效克制：`transition: color .2s ease, opacity .2s ease`；hover 可 italic / 下划线滑入

## 禁止

- `shadow-*` 任何阴影、任何圆角（含 rounded-full）、渐变、背景图案、粗边框、纯黑 #0a0a0a / 冷白 #fafafa 主色、标题用无衬线、`font-black`

## 焦点

`outline: 2px solid #1c1c1c; outline-offset: 3px`
