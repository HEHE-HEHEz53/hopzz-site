# Kagae 运维手册

## 服务总览

| 服务 | 端口 | 作用 | 内存上限 |
|---|---|---|---|
| kagae-acct | 8001 | 账户中心 `acct.hopzz.top` | 200M |
| kagae-admin | 8002 | A 管理台 `/admin` | 200M |
| kagae-gateway | 8003 | 开放平台 `/api` + 网关 `/v1` | 260M |
| kagae-chat | 8004 | 聊天站 `/chat` | 140M |
| kagae-worker-learn | — | 学习任务轮询 | 250M |
| kagae-worker-ops | — | 邮件队列 + 定期清理 | 150M |

常用命令：

```bash
systemctl status kagae-acct kagae-admin kagae-gateway kagae-chat kagae-worker-learn kagae-worker-ops
systemctl restart kagae-gateway
journalctl -u kagae-gateway -f
```

## 部署 / 更新

本地：`kagae/scripts/deploy-local.ps1`（打包 → scp → 远端 `deploy.sh`）
远端：`bash /opt/kagae/deploy.sh`（解包、venv、迁移、重启、nginx、备份）

部署会保留 `/opt/kagae/.env`、`data/`、`logs/`、`backups/`。

## 日常操作

| 操作 | 方式 |
|---|---|
| 启停辅助 AI | 管理台辅助 AI 页，或 `POST /admin/api/assistant/{enable,disable}` |
| 启停自动学习 | `POST /admin/api/assistant/auto-learn/{enable,disable}` |
| 回滚模型版本 | 管理台模型页 → 版本 → 回滚 |
| 回滚 AI 知识修改 | 管理台辅助 AI 页 / `POST /admin/api/assistant/actions/<id>/rollback` |
| 下线模型 | `POST /admin/api/models/<id>/disable` |
| 吊销 API Key | 门户 Key 页，或 `DELETE /api/keys/<id>`（立即生效） |
| 封禁账户 | acct 管理台 `/admin` → 账户 → 封禁 |
| 删账户 | acct 管理台 → 删除（用户名永久保留） |

## 备份与恢复

备份：每日 03:30 cron 执行 `/usr/local/bin/kagae-backup`
（`sqlite3 .backup` 三库 → `/opt/kagae/backups/<时间戳>/`，保留 7 天）

```bash
ls /opt/kagae/backups/
/usr/local/bin/kagae-backup          # 手动立即备份
```

恢复单库：

```bash
systemctl stop kagae-acct kagae-admin kagae-gateway kagae-worker-learn kagae-worker-ops
cp /opt/kagae/backups/<时间戳>/acct.db /opt/kagae/data/acct.db
rm -f /opt/kagae/data/acct.db-wal /opt/kagae/data/acct.db-shm
chown www-data:www-data /opt/kagae/data/acct.db
systemctl start kagae-acct kagae-admin kagae-gateway kagae-chat kagae-worker-learn kagae-worker-ops
```

## 日志

- 服务日志：journald（`SystemMaxUse=200M`，保留 14 天）
- 邮件/队列日志：`/opt/kagae/logs/*.log`，logrotate 每日轮转保留 7 份
- 验证码（log 模式）：`/opt/kagae/logs/mail.log`

## 常见问题

| 现象 | 处理 |
|---|---|
| 网关 500 `database is locked` | 检查是否有进程长期占用写锁（`lsof /opt/kagae/data/*.db`）；worker 清理代码已加 `finally: close` |
| 聊天/门户无限跳登录 | 检查 acct 会话是否过期（14 天）；清 Cookie 重登 |
| 学习任务一直 pending | 管理台看辅助 AI 总开关与自动学习开关是否关闭；worker 日志 `journalctl -u kagae-worker-learn` |
| 敏感词改了不生效 | 网关缓存 TTL 2 秒；管理台保存会 bump 版本号 |
| 证书过期 | certbot 已配置自动续期：`certbot renew --dry-run` |

## 安全要点

- 三库分离，每服务独立连接，WAL + busy_timeout
- A 管理台不接收 `hopzz_sso`（Nginx `map` 剔除）；独立 Cookie + 独立密码
- 所有状态变更接口校验 Origin；Cookie HttpOnly + Secure + SameSite=Lax
- API Key / 供应商 Key 使用 Fernet 加密存储，接口只返回掩码
- 登录/注册/发信在 Nginx（本机回环豁免）与应用层双重限流
