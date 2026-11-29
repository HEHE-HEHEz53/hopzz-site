# Kagae（花芽江）

游荡在数据流中的机械生命体。本仓库是 [KAGAE-ARCH-001] 的实现，部署在 `kagae.hopzz.top` / `acct.hopzz.top`。

## 结构

```
shared/      公共库：配置、数据库、安全、审计、验证码、邮件
migrations/  三库迁移：acct / admin / gateway
acct/        HOPZZ 账户中心（:8001）
admin/       A 管理台（:8002，独立密码，不走 SSO）
gateway/     B 开放平台 + API 网关（:8003）
chat/        C 聊天站（:8004，需 SSO）
worker/      后台任务（学习 / 邮件 / 搜索 / 用量）
nginx/       站点配置
systemd/     服务单元
```

## 部署

```bash
bash deploy.sh            # 同步代码、建 venv、初始化三库、起服务
```

首次部署会自动生成 `.env`（含 SECRET_KEY / FIELD_KEY）并申请证书。

## 服务

| 服务 | 端口 | 说明 |
| --- | --- | --- |
| kagae-acct | 8001 | acct.hopzz.top |
| kagae-admin | 8002 | kagae.hopzz.top/admin |
| kagae-gateway | 8003 | kagae.hopzz.top/api、/v1 |
| kagae-chat | 8004 | kagae.hopzz.top/chat |

## 数据

`/opt/kagae/data/{acct,admin,gateway}.db`，WAL 模式，每日备份到 `/opt/kagae/backups`。