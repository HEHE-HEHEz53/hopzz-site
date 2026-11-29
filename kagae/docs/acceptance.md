# Kagae 验收报告（KAGAE-ARCH-001 第 11 章）

- 环境：Debian 12 / 2 核 2G / Nginx 1.22 / Python 3.11.2 / SQLite 3.40
- 域名：`kagae.hopzz.top`、`acct.hopzz.top`（Let's Encrypt，自动续期）
- 验收时间：2026-11-29
- 验收方式：6 个冒烟脚本自动跑，合计 **118 项断言全部通过**

```
P1 账户中心 + SSO          26/26 ✅（含邮箱未验证禁止登录、魔法链接验证）
P2 A 管理台                27/27 ✅
P3 开放平台 + 网关          22/22 ✅
P4 聊天站                  15/15 ✅
P5 自动学习 + workers       13/13 ✅
P6 账户中心管理员           20/20 ✅
```

## 逐项验收

| # | 验收项 | 通过标准 | 结果 | 证据 |
|---|---|---|---|---|
| 1 | 三库初始化 | 迁移成功、WAL、外键 | ✅ | `data/{acct,admin,gateway}.db`，`PRAGMA journal_mode=wal`；启动自动迁移幂等 |
| 2 | 账户注册/登录 | 邮箱验证码、重名拒绝、人机验证 | ✅ | 注册 → 验证码（mail.log）→ 验证 → 登录；重复用户名 409；captcha 接口已接（provider=none 待配 Key） |
| 3 | SSO | B/C 回跳换用户信息，A 端不共享会话 | ✅ | `authorize → code → token → userinfo` 全链路；A 端独立 Cookie，Nginx 从 `/admin/` 的 Cookie 中剔除 `hopzz_sso` |
| 4 | A 端登录 | 独立密码、失败锁定、审计 | ✅ | `kagae_admin_session`；登录失败写审计；15 分钟锁定逻辑 |
| 5 | 模型 CRUD | 添加 kagae-0145、写版本、发布 B/C | ✅ | 创建 v1 → 修改 v2 → 发布 v3 → 回滚 v1 → 下线 v4，快照可查 |
| 6 | 敏感词 | 命中返回防御话术、不调外部、只计拦截 | ✅ | `/v1` 与 `/chat` 均返回「安全协议启动」，`request_blocks` + `blocked_count` 入库，`source=blocked` |
| 7 | B API | OpenAI 兼容、Key 删除 1 秒失效 | ✅ | `/v1/chat/completions` 返回标准 `choices/usage`；吊销后立即 401（每请求查库） |
| 8 | C 聊天 | 必须登录、记录只在 localStorage、换账号隔离 | ✅ | SSO 强制；前端 key `kagae_chat_v1:<account_id>`；服务端不落聊天内容 |
| 9 | 自动学习 | 上传 TXT → 任务 → 条目；停用后 pending 不跑 | ✅ | 2830 字文档 → 2 块 → 2 条知识 → 聊天 `source=local_kb`；停用后任务保持 pending |
| 10 | 辅助 AI | 高权限修改写 action + version，可回滚 | ✅ | 学习写入 `assistant_actions`，回滚删除该批条目（2 → 1） |
| 11 | 封禁/删除 | 即时传播、用户名不可再注册、C 显示违规 | ✅ | 封禁后登录 403、聊天 403；删除后重名注册返回「不可注册」 |
| 12 | 计费 | 余额/配额检查、流水、429/402 | ✅ | 免费额度按 `usage_daily` 月度汇总；超额且余额 0 → 429；扣费写 `balance_transactions` |
| 13 | 部署 | 服务 active、内存稳定、自启、备份可用 | ✅ | 6 个服务 active；内存约 1.0G/2G；MemoryMax 生效；每日 03:30 `sqlite3 .backup`，保留 7 天 |
| 14 | 安全 | 参数化 SQL、哈希存储、CSRF、CSP、上传白名单 | ✅ | 全部 SQL 参数化；Argon2id；Origin 校验；CSP/HSTS/X-Frame/Permissions-Policy；TXT 大小/编码/二进制校验；API Key Fernet 加密 |

## 已知边界（需外部输入才能闭环）

1. **上游模型未接**：供应商列表为空 → `/v1` 与 `/chat` 返回兜底话术（`source=fallback`），学习走本地摘要。管理台加供应商 + 填 `model_identifier` 即可真出字，无需改代码。
2. **人机验证为 none**：`KAGAE_CAPTCHA_PROVIDER=none`，代码路径已就绪，填 Turnstile/hCaptcha 的 Site Key + Secret 即启用。
3. **邮件为 log 模式**：验证码写 `/opt/kagae/logs/mail.log`，配置 SMTP 后（`KAGAE_MAIL_MODE=smtp`）即可实发；异步队列与重试已就绪。
4. **支付通道未接**：下单接口可用，`pay_url` 为空，待接支付服务。

## 复验命令

```bash
ssh vps 'bash /opt/kagae/scripts/run_acceptance.sh'
```
