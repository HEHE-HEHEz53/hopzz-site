# StyleKit 接入（@local/stylekit-mcp-plus 1.2.0）

把 [StyleKit](https://www.stylekit.top) 的设计风格目录接进 DSH。

## 现状

| 项 | 内容 |
| --- | --- |
| 插件 | `@local/stylekit-mcp-plus` v1.2.0（自带实现、零依赖） |
| 位置 | `dsh-bundles/stylekit-mcp-plus/` |
| 安装包 | `dsh-bundles/stylekit-mcp-plus/local-stylekit-mcp-plus-1.2.0.tgz`（10KB） |
| MCP serverName | `stylekit`（工具前缀 `mcp__stylekit__`） |

## 9 个工具

| 工具 | 作用 |
| --- | --- |
| `stylekit_search_styles` | 按关键词/类别搜风格（151 个） |
| `stylekit_get_style` | 取风格 + `tokens` / `recipe` / `brief` |
| `stylekit_list_assets` | 列风格资产 |
| `stylekit_get_asset` | 取单个风格 |
| `stylekit_lint_code` | 检查代码是否违反 `tokens.forbidden` / 缺少必需类 |
| `stylekit_css` | 生成 CSS 变量（亮/暗两套） |
| `stylekit_save_css` | 生成并写入工作区文件 |
| `stylekit_compare` | 2~4 个风格横向对比 |
| `stylekit_status` | 自检：站点连通 / 目录条数 / 缓存 / 工具清单 |

## 相比 1.0（官方包外壳）的改动

- 去掉上游 `stylekit-mcp@0.6.0`（原本要 5.5MB dist + 20MB node_modules），改为直接用 HTTP 接口
- 冷启动 < 50ms，5 分钟缓存，15 秒超时
- 新增 4 个工具（CSS 生成/落盘、风格对比、自检）
- lint 改为自实现，规则直接来自风格 JSON 的 `tokens.forbidden` / `tokens.required`

## 安装 / 升级

```powershell
# 在 DSH 里
plugin_manager: install_bundle { target: "D:\DSH\work\dsh-bundles\stylekit-mcp-plus" }
```

或者用打好的包：

```powershell
plugin_manager: install_bundle { target: "D:\DSH\work\dsh-bundles\stylekit-mcp-plus\local-stylekit-mcp-plus-1.2.0.tgz" }
```

## 验证

```powershell
node art/studio-probe/probe-stylekit-tools.js dsh-bundles/stylekit-mcp-plus/server.mjs
```

期望：`tools/list → 9 个`，CSS / lint / compare / status 都有真实返回。

## 数据源

- `GET /api/styles` → 风格目录（151 个）
- `GET /api/styles/<slug>` → 风格详情（tokens / recipes / aiRules / 无障碍）
- `GET /r/<slug>.json` → shadcn 主题变量（CSS 生成用）
- 环境变量 `STYLEKIT_BASE` 可指向自建镜像
## 插件安装地址（DSH → 插件 → 添加插件）

DSH 只接受 npm 包名 / GitHub 仓库 / tarball 地址，**直接填 git 仓库地址会被拒绝**。用下面这个 tarball：

```
https://git.hopzz.top/dl/local-stylekit-mcp-plus-1.2.0.tgz
```

备用镜像：

```
https://hopzz.top/dl/plugins/local-stylekit-mcp-plus-1.2.0.tgz
```

插件索引（后面做市场用）：

```
https://git.hopzz.top/dl/index.json
```
