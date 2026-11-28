# StyleKit 接入说明

把 [StyleKit](https://www.stylekit.top/zh/developers) 的设计风格目录接进 DSH，让我可以直接查风格、取 tokens、校验代码是否符合某个风格。

## 装了什么

| 组件 | 位置 | 说明 |
|---|---|---|
| `stylekit-mcp@0.6.0` | `tools/stylekit-mcp/node_modules/` | 本地安装（不走运行时 npx） |
| DSH MCP bundle | `dsh-bundles/stylekit-mcp/` | stdio 传输，serverName = `stylekit` |
| 已装 profile | `desktop` | `@local/stylekit-mcp` v1.0.0，已启用 |

## 工具

| 工具 | 用途 |
|---|---|
| `mcp__stylekit__stylekit_search_styles` | 按关键词 / 分类搜风格 |
| `mcp__stylekit__stylekit_get_style` | 取风格资料，可带 `tokens` / `recipe` / `brief` |
| `mcp__stylekit__stylekit_list_assets` | 浏览公开素材（动画、模板、配色…） |
| `mcp__stylekit__stylekit_get_asset` | 取单个素材 |
| `mcp__stylekit__stylekit_lint_code` | 校验代码是否符合风格规则 |

另有 MCP 资源接口（`list_mcp_resources` / `read_mcp_resource`），当前服务返回空列表。

## 为什么本地装

这台机器直连 `registry.npmjs.org` 超时，`registry.npmmirror.com` 正常。所以：

```powershell
npm install --registry=https://registry.npmmirror.com stylekit-mcp@0.6.0
```

MCP bundle 直接指向 `dist/index.js` 的绝对路径，启动时不联网、不重新拉包。

## 验证方式

```powershell
cd D:\DSH\work\tools\stylekit-mcp
node probe-mcp.js node_modules\stylekit-mcp\dist\index.js
```

期望：`initialize` 返回 `stylekit-mcp-server 0.6.0`，`tools/list` 返回 5 个工具。

## 用法

- 「用玻璃拟态做一个登录页」→ 我先跑 `stylekit_get_style({slug:"glassmorphism", include:["tokens"]})`
- 「这段代码符合新拟物吗」→ `stylekit_lint_code({slug:"neumorphism", code})`
- 想看有哪些风格 → `stylekit_search_styles({query:"..."})`

## 卸载

```powershell
# 在 DSH 里
plugin_manager: set_bundle { target: "@local/stylekit-mcp", enabled: false }
# 或从 profile 移除
plugin_manager: remove_bundle { target: "@local/stylekit-mcp" }
```
