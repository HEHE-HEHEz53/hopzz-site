# StyleKit MCP

把 [StyleKit](https://www.stylekit.top/zh) 的设计风格目录接入 DSH。

## 提供的能力

- `stylekit_search_styles`：按关键词 / 分类搜索风格
- `stylekit_list_assets`：浏览公开素材目录
- `stylekit_get_asset`：取单个素材
- `stylekit_get_style`：取风格 profile 与 design tokens
- `stylekit_lint_code`：检查代码是否符合某风格的规则

## 实现

本地 stdio MCP 服务，包 `stylekit-mcp@0.6.0`（从 npmmirror 安装到
`D:\DSH\work\tools\stylekit-mcp`，避免启动时联网拉包）。

工具名形如 `mcp__stylekit__stylekit_get_style`。