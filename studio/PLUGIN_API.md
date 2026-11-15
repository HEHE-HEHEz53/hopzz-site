# 插件宿主架构（v2）

工作站从「模块」升级成「插件宿主」：插件就是功能单元，项目是插件的装载环境。

## 1. 插件模型

- 任何项目都能安装任何插件，`types` 只用于「新建项目时推荐」
- 每个插件声明**能力**，宿主据此做聚合与路由

| 能力 | 含义 |
| --- | --- |
| `clips` | 提供可编排片段（音符块、段落块、镜头块…） |
| `midi` | MIDI / 音符数据 |
| `audio` | 提供可试听音频 |
| `timeline` | 时间线事件 |
| `delivery` | 成品交付（完成模块） |
| `lyrics` | 歌词 |
| `notes` | 笔记 / 素材 |

接口：`GET /api/plugins`

```json
{"ok":true,"count":17,"plugins":[{"id":"piano-roll","label":"钢琴卷帘","ui":"piano-roll",
  "capabilities":["clips","midi","audio"],"capabilityLabels":["提供可编排片段","MIDI / 音符","提供可试听音频"],
  "recommendedFor":["music"]}]}
```

## 2. 插件 ↔ 插件：消息总线

插件之间不直接调用，通过宿主转发（相当于 VST 的宿主回调）。

```
POST /api/projects/{id}/bus
{
  "from": "piano-roll",
  "to": "sections",          // "*" 表示广播
  "type": "piece.created",
  "payload": {"pieceId": "p1", "bpm": 120}
}
```

- `from` / `to` 必须是这个项目已安装的插件
- payload ≤ 256KB，最多保留 300 条
- `GET /api/projects/{id}/bus?since=<消息ID>&limit=50` 拉取

## 3. 控制台：把各插件片段聚合成时间线

`GET /api/projects/{id}/console`

```json
{"ok":true,
 "transport":{"bpm":120,"duration":30,"clips":4},
 "tracks":[{"module":"piano-roll","label":"钢琴卷帘","kind":"midi",
   "clips":[{"module":"piano-roll","id":"p1","label":"主歌","start":0,"end":8,
             "kind":"midi","meta":{"notes":8,"bpm":120}}]}]}
```

聚合规则：

| 插件 | 数据来源 | 片段 |
| --- | --- | --- |
| 钢琴卷帘 | `modulesData["piano-roll"].parts[]` | 每个 part 一个片段，按 bpm 把音符长度换成秒 |
| 段落设计 | `modulesData.sections.blocks[]` | 按 start/len |
| 时间线 | `modulesData.timeline.events[]` | 按 start/end |
| 镜头表 | `modulesData.shots.shots[]` | `mm:ss` 解析 |
| 音频上传 | `modulesData.audio.files[]` | 每条音频一个片段 |
| 完成模块 | `modulesData.finish.audio` | 成品片段（可试听） |

`POST /api/projects/{id}/console` 保存轨道顺序（`{"order":["piano-roll","sections"]}`）。

前端点击片段 → 派发 `studio:jump` → 跳到对应插件区块并高亮；音频/成品片段直接试听。

## 4. 多项目合并（AI 辅助）

`POST /api/ai/merge-projects`

```json
{"projectIds":["p-1","p-2"],"name":"合集","useAi":true}
```

- 新建一个项目，**原项目不改动**
- 模块取并集，各来源数据按 `modulesData.<插件>.<项目ID>` 归类
- 原始项目快照写入新项目 `sources/<项目ID>.json`
- 生成 `report.md`；有可用模型时追加「AI 建议」

## 5. 发布（首页作品）

发布不要求任何必填项。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/publish` | 列表 |
| POST | `/api/publish` | 新建（title/kind/summary/body/tags/links/visible 全可选） |
| PATCH | `/api/publish/{id}` | 修改 |
| DELETE | `/api/publish/{id}` | 删除 |
| POST | `/api/publish/{id}/upload` | 上传文件（multipart `files`） |
| GET | `/api/publish/{id}/raw?path=` | 预览/下载 |
| DELETE | `/api/publish/{id}/file?path=` | 删除文件 |

数据落在 `/srv/files/发布/<id>/entry.json`，主站 `/api/works` 会一并展示。

## 6. 系统面板

`GET /api/system`：服务与端口（读 `/proc/net/tcp` 判断监听）、磁盘、负载、版本。
只读，不提供启停（避免误操作把服务停掉）。

## 7. 前端接入点

| 文件 | 作用 |
| --- | --- |
| `static/workbench.js` | 工作台外壳：标签页、打开/关闭、`studio:jump` 跳转 |
| `static/console.js` | `window.StudioConsole.render(container, ctx)` |
| `static/panels.js` | `window.StudioPanels.renderPublish/renderSystem/renderMerge/renderRepo` |

事件：

- `studio:jump` — 控制台点片段，`detail = {module, id, kind, label, meta}`
- `studio:console-refresh` — 插件数据变化后刷新控制台
- `studio:open-workbench` — 打开工作台，`detail = {tab}`
