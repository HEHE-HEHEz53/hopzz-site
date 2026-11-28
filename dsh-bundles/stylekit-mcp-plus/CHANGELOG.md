# 更新记录

## 1.2.0（2026-11-28）

### 新增

- **自带实现，去掉对 `stylekit-mcp` 上游包的依赖**：不再需要 5.5MB 的 vendored dist 和 20MB 的 node_modules，只用 Node 内置 `fetch`，冷启动 < 50ms。
- `stylekit_css`：按风格生成可直接粘贴的 CSS 变量（`/r/<slug>.json` 的亮/暗两套 color tokens）。
- `stylekit_save_css`：生成并写入工作区文件（默认 `design/stylekit/<slug>.css`），返回绝对路径。
- `stylekit_compare`：2~4 个风格横向对比（类别、主色、辅色、强调色、关键词）。
- `stylekit_status`：自检站点连通性、目录条数、缓存条数与年龄、工具清单。

### 改进

- 目录与风格数据统一缓存 5 分钟，单次请求超时 15 秒，失败信息包含具体 HTTP 状态。
- `stylekit_lint_code` 改为自实现：解析 `class=` / `className=` / `cn()` / 模板字符串，先剥离 `dark:` `md:` `hover:` 等变体前缀再匹配 `tokens.forbidden`，并支持 `checkRequired` 报告缺失必需类。
- 通知类 JSON-RPC 消息不再回包；`ping` 直接回应。
- `failOnStartupError` 打开：插件起不来时能直接看到错误，而不是静默不可用。

## 1.1.0

- 在官方包外套一层，新增 css / save_css / compare / status，保留上游 5 个工具。

## 1.0.0

- 初始版本：仅启动官方 `stylekit-mcp@0.6.0`（stdio）。