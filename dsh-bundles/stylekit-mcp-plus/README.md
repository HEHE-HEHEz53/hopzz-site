# StyleKit MCP+

把 [StyleKit](https://www.stylekit.top) 的设计风格目录接进 DSH：查风格、取 tokens、生成 CSS、检查代码是否符合风格。

**自带实现、零依赖**（只用 Node 内置 `fetch`），冷启动 < 50ms，不启动子进程、不依赖上游 npm 包。

## 工具（9 个）

| 工具 | 作用 | 相比官方包 |
| --- | --- | --- |
| `stylekit_search_styles` | 搜风格，支持关键词 / 类别 / 分页 | 保留 |
| `stylekit_get_style` | 取风格资料，可带 `tokens` / `recipe` / `brief` | 保留 |
| `stylekit_list_assets` | 列资产（本插件支持 `kind="style"`） | 保留（资产范围收窄） |
| `stylekit_get_asset` | 取单个风格 | 保留 |
| `stylekit_lint_code` | 检查代码是否违反该风格的 forbidden / required | 保留（自实现，规则来自 `tokens.forbidden`） |
| **`stylekit_css`** | **生成可直接粘贴的 CSS 变量**（亮/暗两套） | 新增 |
| **`stylekit_save_css`** | **生成并写进工作区文件**，返回绝对路径 | 新增 |
| **`stylekit_compare`** | **2~4 个风格横向对比**（配色 / 类别 / 关键词） | 新增 |
| **`stylekit_status`** | **自检**：站点连通、目录条数、缓存状态、工具清单 | 新增 |

## 用法

```
「有哪些水彩类风格」            → stylekit_search_styles({ query: 'watercolor' })
「新拟物的 tokens 给我」        → stylekit_get_style({ slug: 'neumorphism', include: ['tokens'] })
「生成浮世绘的 CSS 变量」        → stylekit_css({ slug: 'ukiyo-e-digital' })
「落成文件到 design/」          → stylekit_save_css({ slug: 'editorial', path: 'design/editorial.css' })
「这三个风格帮我选一个」         → stylekit_compare({ slugs: ['watercolor-style','editorial','ukiyo-e-digital'] })
「这段代码符合新拟物吗」         → stylekit_lint_code({ slug: 'neumorphism', code })
```

## 实现说明

- 数据源：`GET /api/styles`（151 个风格）、`GET /api/styles/<slug>`（含 tokens / recipes / aiRules）、`GET /r/<slug>.json`（shadcn 主题变量）
- 缓存：全部响应缓存 5 分钟；单次请求超时 15 秒
- lint：解析 `class=` / `className=` / `cn()` / 模板字符串里的类名，先去掉 `dark:` `md:` `hover:` 等变体前缀再匹配 `tokens.forbidden.classes` 与 `tokens.forbidden.patterns`；`checkRequired` 会报告缺失的必需类
- 范围：只镜像 `style` 目录；`template` / `animation` 等资产 HTTP 接口未暴露，调用会返回明确说明而不是假装成功

## 配置

| 环境变量 | 默认 | 说明 |
| --- | --- | --- |
| `STYLEKIT_BASE` | `https://www.stylekit.top` | 站点地址（自建镜像时改这里） |

## 打包

```powershell
cd dsh-bundles/stylekit-mcp-plus
npm pack
```

产出 `local-stylekit-mcp-plus-1.2.0.tgz`，可放进仓库分发；安装时用
`plugin_manager.install_bundle` 指向解包目录（或 tgz）即可。

## 与原 `@local/stylekit-mcp` 的关系

替换关系：`serverName` 仍然是 `stylekit`，工具名前缀不变（`mcp__stylekit__*`），旧工具照常可用。
## 安装地址

DSH → 插件 → 添加插件，粘贴：

```
https://git.hopzz.top/dl/local-stylekit-mcp-plus-1.2.0.tgz
```

（git 仓库地址不是插件包，DSH 会提示 "a URL must point at a git repository or a tarball"。）
