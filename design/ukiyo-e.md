# 播放器 music.hopzz.top：浮世绘数字风（Ukiyo-e Digital）

来源：StyleKit `ukiyo-e-digital`（MCP 取得，live catalogue）
日文歌 → 靛蓝、朱红、金箔，木版画硬边

## Tokens

```css
:root {
  --ue-paper: #f5f0e1;      /* 和纸 */
  --ue-indigo: #1a3055;     /* 主色：靛蓝 */
  --ue-vermilion: #d4553a;  /* 朱红：行动/强调 */
  --ue-gold: #c9a227;       /* 金叶 */
  --ue-blue: #2a5a8c;
  --ue-moss: #747800;

  --ue-border: 2px solid var(--ue-indigo);
  --ue-shadow-sm: 2px 2px 0 var(--ue-indigo);
  --ue-shadow-md: 4px 4px 0 var(--ue-indigo);
  --ue-shadow-lg: 6px 6px 0 var(--ue-indigo);
}
```

## 规则

- 背景 `#f5f0e1`（和纸）；主文字 `#1a3055`
- **硬边偏移阴影**（0 模糊）模拟木版，`2/4/6px` 三档
- **2px 靛蓝实边**；圆角只用 `2–4px`（`rounded-sm` 级别）
- 封面：方角、2px 靛蓝边、6px 硬阴影，像一幅版画
- 按钮：朱红底 + 靛蓝边 + 硬阴影；hover 时硬阴影偏移增大 + 轻微上移（允许 translate，这是木版错位）；active 取消阴影并压回原位（印章按压）
- 进度条：凹陷槽用靛蓝细边，已完成部分朱红或金
- 标题：粗体 + 宽字距；可用衬线/明朝体做标题
- 装饰：可用极简波浪纹（CSS 渐变条纹或 SVG）分隔，但不要柔和光晕
- 动效：短促硬切 `duration 75–120ms, ease-linear`（木版印刷的节奏）

## 禁止

- 渐变阴影 / 柔和模糊 / 玻璃拟态 / backdrop-blur / 透明度图层
- 大圆角与圆形按钮（`rounded-full`、`rounded-xl` 以上）
- 霓虹色、高饱和现代色
- 弹簧回弹、丝滑缓动

## 焦点

`outline: 2px solid var(--ue-vermilion); outline-offset: 3px`
