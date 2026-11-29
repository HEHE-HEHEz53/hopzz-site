"""worker_ops：异步邮件队列 + 定期清理（request_meta / search_cache / 过期会话）。"""
from __future__ import annotations

import json
import os
import time
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

from shared import config, db, mailer

QUEUE_DIR = config.LOG_DIR / "mail_queue"
SENT_DIR = config.LOG_DIR / "mail_sent"
FAILED_DIR = config.LOG_DIR / "mail_failed"
BACKOFF = [60, 300, 900]
CLEAN_INTERVAL = 3600


def log(*args) -> None:
    print("[worker_ops]", *args, flush=True)


def ensure_dirs() -> None:
    for folder in (QUEUE_DIR, SENT_DIR, FAILED_DIR):
        folder.mkdir(parents=True, exist_ok=True)


def process_mail() -> int:
    handled = 0
    now = time.time()
    for path in sorted(QUEUE_DIR.glob("*.json")):
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            path.unlink(missing_ok=True)
            continue
        if float(payload.get("next_at", 0)) > now:
            continue
        attempts = int(payload.get("attempts", 0))
        ok = False
        try:
            ok = mailer.deliver(payload["to"], payload["purpose"], payload.get("code", ""), payload.get("link", ""))
        except Exception as err:
            log("mail deliver error:", str(err)[:160])
        if ok:
            path.rename(SENT_DIR / path.name)
            handled += 1
            continue
        attempts += 1
        if attempts > len(BACKOFF):
            path.rename(FAILED_DIR / path.name)
            log("mail failed permanently:", payload.get("to"))
            continue
        payload["attempts"] = attempts
        payload["next_at"] = time.time() + BACKOFF[attempts - 1]
        path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    return handled


def _clean_gateway() -> None:
    """删除 30 天前的 request_meta。连接必须 finally 关闭，否则写锁会一直占着。"""
    conn = None
    try:
        conn = db.connect(config.GATEWAY_DB)
        cutoff = (datetime.now(timezone.utc) - timedelta(days=30)).strftime("%Y-%m-%d %H:%M:%S")
        removed = conn.execute("DELETE FROM request_meta WHERE created_at < ?", (cutoff,)).rowcount
        conn.commit()
        if removed:
            log(f"cleaned gateway request_meta: {removed}")
    except Exception as err:
        log("cleanup gateway error:", str(err)[:160])
    finally:
        if conn is not None:
            try:
                conn.rollback()
            except Exception:
                pass
            conn.close()


def _clean_admin() -> None:
    conn = None
    try:
        conn = db.connect(config.ADMIN_DB)
        conn.execute("DELETE FROM search_cache WHERE expires_at < datetime('now')")
        conn.commit()
    except Exception as err:
        log("cleanup admin error:", str(err)[:160])
    finally:
        if conn is not None:
            try:
                conn.rollback()
            except Exception:
                pass
            conn.close()


def _clean_acct() -> None:
    conn = None
    try:
        conn = db.connect(config.ACCT_DB)
        expired = conn.execute(
            "UPDATE sessions SET revoked_at = datetime('now')"
            " WHERE revoked_at IS NULL AND expires_at < datetime('now')"
        ).rowcount
        conn.execute(
            "DELETE FROM email_verifications WHERE created_at < datetime('now', '-2 days')"
        )
        conn.commit()
        if expired:
            log(f"revoked expired sessions: {expired}")
    except Exception as err:
        log("cleanup acct error:", str(err)[:160])
    finally:
        if conn is not None:
            try:
                conn.rollback()
            except Exception:
                pass
            conn.close()


def cleanup() -> None:
    _clean_gateway()
    _clean_admin()
    _clean_acct()


def enqueue(to: str, purpose: str, code: str = "", link: str = "") -> Path:
    ensure_dirs()
    name = f"{int(time.time())}-{uuid.uuid4().hex[:8]}.json"
    path = QUEUE_DIR / name
    path.write_text(json.dumps({"to": to, "purpose": purpose, "code": code, "link": link,
                                "attempts": 0, "next_at": 0}, ensure_ascii=False), encoding="utf-8")
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass
    return path


def loop() -> None:
    log("started")
    ensure_dirs()
    last_clean = time.time()  # 启动时先不清理，避免与业务写请求抢锁
    while True:
        try:
            handled = process_mail()
            if handled:
                log(f"mails sent: {handled}")
            if time.time() - last_clean > CLEAN_INTERVAL:
                cleanup()
                last_clean = time.time()
        except Exception as err:
            log("loop error:", str(err)[:200])
        time.sleep(3)


if __name__ == "__main__":
    loop()
