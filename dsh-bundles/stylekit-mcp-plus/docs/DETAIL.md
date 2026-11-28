# StyleKit MCP+

给 DSH 接上 StyleKit 设计风格库：搜风格、取 tokens、生成 CSS、lint 代码。

## 工具

| 工具 | 作用 |
| --- | --- |
| `stylekit_search_styles` | 搜风格（关键词 / 类别 / 分页） |
| `stylekit_get_style` | 取风格 + tokens / recipe / brief |
| `stylekit_list_assets` | 列出风格资产 |
| `stylekit_get_asset` | 取单个风格 |
| `stylekit_lint_code` | 检查代码是否违反风格规则 |
| `stylekit_css` | 生成 CSS 变量（亮/暗） |
| `stylekit_save_css` | 生成并写入工作区文件 |
| `stylekit_compare` | 多风格横向对比 |
| `stylekit_status` | 自检与诊断 |

## 特点

- 零外部依赖、自带实现，冷启动 < 50ms
- 5 分钟缓存，15 秒超时，错误信息明确
- `serverName` 为 `stylekit`，工具前缀 `mcp__stylekit__`

详见 README.md。