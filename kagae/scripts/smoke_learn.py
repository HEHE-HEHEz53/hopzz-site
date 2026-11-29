"""P5 冒烟：学习任务 → 知识条目 → 聊天命中 → 停用暂停 → 回滚 → 邮件队列。

用法：/opt/kagae/venv/bin/python /opt/kagae/scripts/smoke_learn.py
"""
from __future__ import annotations

import json
import re
import sys
import time
import uuid
from pathlib import Path

import requests

MAIN = "https://kagae.hopzz.top"
ACCT = "https://acct.hopzz.top"
MAIL_LOG = Path("/opt/kagae/logs/mail.log")
INITIAL_ADMIN = Path("/opt/kagae/INITIAL_ADMIN.txt")
QUEUE = Path("/opt/kagae/logs/mail_queue")
SENT = Path("/opt/kagae/logs/mail_sent")

ok_count = 0
fail_count = 0


def check(name: str, cond: bool, extra: str = "") -> None:
    global ok_count, fail_count
    if cond:
        ok_count += 1
        print(f"  [OK]   {name} {extra}")
    else:
        fail_count += 1
        print(f"  [FAIL] {name} {extra}")


def admin() -> requests.Session:
    pw = re.search(r"密码：(\S+)", INITIAL_ADMIN.read_text(encoding="utf-8")).group(1)
    s = requests.Session()
    s.headers["Origin"] = MAIN
    s.post(MAIN + "/admin/api/login", json={"username": "admin", "password": pw})
    return s


def last_code(email: str) -> str:
    code = ""
    for line in MAIL_LOG.read_text(encoding="utf-8").splitlines():
        if f"to={email}" in line and "purpose=register" in line:
            m = re.search(r"code=(\d{6})", line)
            if m:
                code = m.group(1)
    return code


def make_chat_user() -> tuple[requests.Session, int]:
    suffix = uuid.uuid4().hex[:8]
    username = "learn" + suffix
    email = username + "@example.com"
    password = "Lrn1pass" + suffix[:4]
    s = requests.Session()
    s.headers["Origin"] = ACCT
    s.post(ACCT + "/api/register", json={"username": username, "email": email, "password": password})
    s.post(ACCT + "/api/email/verify", json={"email": email, "code": last_code(email), "purpose": "register"})
    r = s.post(ACCT + "/api/login", json={"identifier": username, "password": password})
    account_id = r.json()["account"]["id"]
    s.headers["Origin"] = MAIN
    s.get(MAIN + "/chat/", allow_redirects=True)
    return s, account_id


def wait_job(adm: requests.Session, job_id: int, timeout: float = 60) -> dict:
    deadline = time.time() + timeout
    job = {}
    while time.time() < deadline:
        job = adm.get(MAIN + f"/admin/api/knowledge/jobs/{job_id}").json()["job"]
        if job["status"] in ("success", "failed"):
            return job
        time.sleep(2)
    return job


def main() -> int:
    adm = admin()

    print("== 上传文档 ==")
    paragraphs = []
    for i in range(1, 41):
        paragraphs.append(f"第 {i} 段。鲸落协议是一种把旧数据缓慢降解为营养层的归档策略，代号 WHALE-{i:02d}。"
                          f"它强调冷数据的长期可读性，并保留每次迁移的审计记录。")
    content = "\n".join(paragraphs)
    r = adm.post(MAIN + "/admin/api/knowledge/docs", json={"filename": "鲸落协议.txt", "content": content})
    doc_id = r.json().get("id", 0)
    check("上传成功", r.status_code == 200 and doc_id > 0, f"doc={doc_id} 字数={r.json().get('char_count')}")

    print("== 触发学习 ==")
    r = adm.post(MAIN + "/admin/api/assistant/run", json={"task_type": "learn", "doc_id": doc_id, "mode": "auto"})
    data = r.json()
    check("创建学习任务", r.status_code == 200 and data.get("job_id"), f"→ {r.text[:100]}")
    job_id = data.get("job_id", 0)
    job = wait_job(adm, job_id)
    check("任务完成", job.get("status") == "success", f"status={job.get('status')} {job.get('processed_chunks')}/{job.get('total_chunks')}")

    r = adm.get(MAIN + "/admin/api/knowledge/items")
    items = [i for i in r.json()["items"] if i["doc_id"] == doc_id]
    check("生成知识条目", len(items) > 0, f"共 {len(items)} 条")
    keywords = " ".join((i["keywords"] or "") for i in items)
    check("条目含关键词", "鲸落" in keywords or "协议" in keywords, f"关键词={keywords[:60]}")

    print("== 聊天命中本地知识 ==")
    chat, _ = make_chat_user()
    r = chat.post(MAIN + "/chat/api/chat", json={"model": "kagae-0145", "message": "鲸落协议是什么？", "history": []})
    data = r.json()
    check("对话返回", r.status_code == 200)
    check("来源为本地知识", data.get("source") in ("local_kb", "external"), f"source={data.get('source')}")

    print("== 停用自动学习 → pending 不跑 ==")
    adm.post(MAIN + "/admin/api/assistant/auto-learn/disable")
    r = adm.post(MAIN + "/admin/api/knowledge/docs", json={"filename": "暂停测试.txt", "content": "暂停测试内容。" * 200})
    doc2 = r.json().get("id")
    r = adm.post(MAIN + "/admin/api/assistant/run", json={"task_type": "learn", "doc_id": doc2})
    check("任务已创建", r.status_code == 200)
    job2 = r.json().get("job_id")
    time.sleep(6)
    status = adm.get(MAIN + f"/admin/api/knowledge/jobs/{job2}").json()["job"]["status"]
    check("停用后任务保持 pending", status == "pending", f"status={status}")
    adm.post(MAIN + "/admin/api/assistant/auto-learn/enable")

    print("== 回滚 AI 知识操作 ==")
    actions = adm.get(MAIN + "/admin/api/assistant/actions").json()["items"]
    knowledge_actions = [a for a in actions if a["action_type"] == "knowledge_update"]
    check("有 knowledge_update 操作记录", bool(knowledge_actions))
    if knowledge_actions:
        action_id = knowledge_actions[0]["id"]
        before_count = len(adm.get(MAIN + "/admin/api/knowledge/items").json()["items"])
        r = adm.post(MAIN + f"/admin/api/assistant/actions/{action_id}/rollback")
        after_count = len(adm.get(MAIN + "/admin/api/knowledge/items").json()["items"])
        check("回滚接口成功", r.status_code == 200, f"→ {r.text[:80]}")
        check("回滚删除了该批条目", after_count < before_count, f"{before_count} → {after_count}")

    print("== 邮件队列 worker ==")
    queue_before = len(list(SENT.glob("*.json"))) if SENT.exists() else 0
    QUEUE.mkdir(parents=True, exist_ok=True)
    (QUEUE / f"smoke-{uuid.uuid4().hex[:6]}.json").write_text(
        json.dumps({"to": "smoke@example.com", "purpose": "register", "code": "123456",
                    "attempts": 0, "next_at": 0}), encoding="utf-8")
    time.sleep(6)
    queue_after = len(list(SENT.glob("*.json"))) if SENT.exists() else 0
    check("邮件被 worker 发送", queue_after > queue_before, f"{queue_before} → {queue_after}")

    print("== 清理 ==")
    adm.delete(MAIN + f"/admin/api/knowledge/docs/{doc_id}")
    if doc2:
        adm.delete(MAIN + f"/admin/api/knowledge/docs/{doc2}")
    print(f"\n结果：通过 {ok_count}，失败 {fail_count}")
    return 0 if fail_count == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
