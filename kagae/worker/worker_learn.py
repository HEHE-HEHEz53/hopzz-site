"""worker_learn：轮询学习任务，分块 → 抽取知识条目 → 写库。

- 每次取任务前检查 assistant.enabled && auto_learn_enabled（≤3 秒）
- 运行中在块边界暂停（job.status=paused，可恢复）
- 有供应商 Key 时调用外部模型抽取 QA，没有就用本地摘要兜底
- auto_apply=1 时写 assistant_actions（可回滚），=0 时写 drafts
"""
from __future__ import annotations

import json
import re
import sys
import time
from collections import Counter

from shared import config, db, model_client, security

CHUNK_SIZE = 2000
CHUNK_OVERLAP = 200
POLL_SECONDS = 3
MAX_RETRY = 2

STOPWORDS = set("的 了 是 在 和 与 也 就 都 而 及 或 一个 我们 你们 他们 这 那 有 没有 不 很 更 最 可以 因为 所以 但是 "
                "如果 然后 还是 已经 一些 什么 怎么 如何 以及 通过 进行 需要 时候 自己 他们 它们".split())


def log(*args) -> None:
    print("[worker_learn]", *args, flush=True)


def chunk_text(text: str) -> list[str]:
    chunks = []
    step = max(1, CHUNK_SIZE - CHUNK_OVERLAP)
    for start in range(0, len(text), step):
        piece = text[start:start + CHUNK_SIZE]
        if piece.strip():
            chunks.append(piece)
        if start + CHUNK_SIZE >= len(text):
            break
    return chunks or [text[:CHUNK_SIZE]]


def local_extract(chunk: str, filename: str) -> list[dict]:
    sentences = [s.strip() for s in re.split(r"(?<=[。！？!?；;.\n])", chunk) if s.strip()]
    summary = "".join(sentences[:3])[:240]
    words = re.findall(r"[\u4e00-\u9fa5]{2,4}|[A-Za-z]{3,}", chunk)
    common = [w for w, _ in Counter(w for w in words if w not in STOPWORDS).most_common(6)]
    return [{
        "item_type": "summary",
        "question": "",
        "answer": "",
        "summary": summary or chunk[:200],
        "keywords": ",".join(common),
        "source_text": chunk[:500],
    }]


def model_extract(provider: dict, model_name: str, chunk: str, filename: str) -> list[dict]:
    prompt = (
        "你是知识库整理助手。把下面这段文本整理成最多 5 条可检索的问答条目。\n"
        "只输出 JSON 数组，不要解释，格式：\n"
        '[{"question":"...","answer":"...","keywords":"词1,词2"}]\n'
        "如果这段是纯叙述性内容，question 可以写成『关于《" + filename + "》的要点是什么』。\n\n"
        "文本：\n" + chunk
    )
    text = model_client.chat(provider, model_name, [{"role": "user", "content": prompt}],
                             temperature=0.2, max_tokens=900)
    data = model_client.extract_json(text)
    if not isinstance(data, list):
        return []
    items = []
    for row in data[:5]:
        if not isinstance(row, dict):
            continue
        answer = str(row.get("answer") or row.get("summary") or "").strip()
        if not answer:
            continue
        items.append({
            "item_type": "qa",
            "question": str(row.get("question") or "").strip()[:500],
            "answer": answer,
            "summary": "",
            "keywords": str(row.get("keywords") or "").strip()[:200],
            "source_text": chunk[:500],
        })
    return items


def load_assistant(conn) -> dict:
    row = db.fetch_one(conn, "SELECT * FROM assistant_configs LIMIT 1")
    return dict(row) if row else {}


def provider_for(conn, model_row: dict | None):
    if not model_row or not model_row.get("provider_config_id"):
        return None
    row = db.fetch_one(conn, "SELECT * FROM provider_configs WHERE id = ? AND enabled = 1",
                       (model_row["provider_config_id"],))
    if not row:
        return None
    return {
        "base_url": row["base_url"],
        "api_key": security.decrypt_field(row["api_key_encrypted"]),
        "timeout_seconds": row["timeout_seconds"],
    }


PLACEHOLDER_HOSTS = ("example.com", "example.org", "localhost", "127.0.0.1")


def pick_model(conn):
    """挑一个真正可用的模型：有供应商、非占位地址、有上游模型名；否则 None 走本地抽取。"""
    rows = db.fetch_all(conn, "SELECT * FROM models ORDER BY id")
    for row in rows:
        if not row["provider_config_id"] or not row["model_identifier"]:
            continue
        provider_row = db.fetch_one(conn, "SELECT base_url FROM provider_configs WHERE id = ? AND enabled = 1",
                                    (row["provider_config_id"],))
        if not provider_row:
            continue
        host = (provider_row["base_url"] or "").lower()
        if any(bad in host for bad in PLACEHOLDER_HOSTS):
            continue
        return dict(row)
    return None


def write_action(conn, config_id, action_type, target_type, target_id, before, after, applied) -> int:
    cur = conn.execute(
        "INSERT INTO assistant_actions(assistant_config_id, action_type, target_type, target_id,"
        " before_json, after_json, applied) VALUES (?,?,?,?,?,?,?)",
        (config_id, action_type, target_type, str(target_id),
         json.dumps(before, ensure_ascii=False), json.dumps(after, ensure_ascii=False), applied),
    )
    return cur.lastrowid


def process_job(conn, job: dict) -> str:
    """返回最终状态：success / paused / failed。"""
    assistant = load_assistant(conn)
    if not assistant.get("enabled"):
        return "pending"
    if not assistant.get("auto_learn_enabled"):
        return "pending"

    job_id = job["id"]
    doc = db.fetch_one(conn, "SELECT * FROM knowledge_docs WHERE id = ?", (job["doc_id"],))
    if not doc:
        conn.execute("UPDATE learning_jobs SET status='failed', error_message='文档已被删除', finished_at=datetime('now')"
                     " WHERE id=?", (job_id,))
        conn.commit()
        return "failed"

    chunks = chunk_text(doc["content"])
    total = len(chunks)
    conn.execute("UPDATE learning_jobs SET status='running', total_chunks=?, started_at=COALESCE(started_at, datetime('now'))"
                 " WHERE id=?", (total, job_id))
    conn.execute("UPDATE knowledge_docs SET status='learning', updated_at=datetime('now') WHERE id=?", (doc["id"],))
    conn.commit()

    model_row = pick_model(conn)
    provider = provider_for(conn, model_row)
    use_model = bool(provider and model_row and model_row.get("model_identifier"))
    assistant_mode = assistant.get("auto_apply", 1)

    processed = int(job["processed_chunks"] or 0)
    failures = 0
    created = 0

    while processed < total:
        # 块边界检查开关
        fresh = load_assistant(conn)
        if not fresh.get("enabled") or not fresh.get("auto_learn_enabled"):
            conn.execute("UPDATE learning_jobs SET status='paused', processed_chunks=? WHERE id=?", (processed, job_id))
            conn.commit()
            log(f"job {job_id} paused at {processed}/{total}")
            return "paused"

        chunk = chunks[processed]
        items = []
        if use_model:
            for attempt in range(MAX_RETRY + 1):
                try:
                    items = model_extract(provider, model_row["model_identifier"], chunk, doc["filename"])
                    break
                except Exception as err:
                    failures += 1
                    log(f"chunk {processed} model attempt {attempt + 1} failed: {str(err)[:160]}")
                    if attempt < MAX_RETRY:
                        time.sleep(2)
            if not items:
                log(f"chunk {processed} fallback to local extraction")
        if not items:
            items = local_extract(chunk, doc["filename"])

        before = {"doc_id": doc["id"], "items": processed}
        ids = []
        with db.transaction(conn):
            for item in items:
                cur = conn.execute(
                    "INSERT INTO knowledge_items(doc_id, model_id, item_type, question, answer, summary, keywords,"
                    " source_text, enabled) VALUES (?,?,?,?,?,?,?,?,1)",
                    (doc["id"], model_row["id"] if model_row else None, item["item_type"], item["question"],
                     item["answer"], item["summary"], item["keywords"], item["source_text"]),
                )
                ids.append(cur.lastrowid)
            conn.execute("UPDATE learning_jobs SET processed_chunks=? WHERE id=?", (processed + 1, job_id))
        processed += 1
        created += len(ids)

        # 自动应用 → 写可回滚的操作记录；关闭时写草稿
        if assistant_mode:
            write_action(conn, assistant["id"], "knowledge_update", "doc", doc["id"], before,
                         {"created_items": ids}, 1)
        else:
            conn.execute(
                "INSERT INTO drafts(source, model_id, title, content, meta_json) VALUES ('assistant',?,?,?,?)",
                (model_row["id"] if model_row else None, doc["filename"],
                 json.dumps(items, ensure_ascii=False)[:4000], json.dumps({"doc_id": doc["id"], "chunk": processed})),
            )
        conn.commit()

    with db.transaction(conn):
        conn.execute("UPDATE learning_jobs SET status='success', processed_chunks=?, finished_at=datetime('now')"
                     " WHERE id=?", (total, job_id))
        conn.execute("UPDATE knowledge_docs SET status='ready', updated_at=datetime('now') WHERE id=?", (doc["id"],))
    log(f"job {job_id} success: {created} items from {total} chunks (model={use_model})")
    return "success"


def loop() -> None:
    log("started")
    while True:
        try:
            conn = db.connect(config.ADMIN_DB)
            try:
                assistant = load_assistant(conn)
                if not assistant.get("enabled") or not assistant.get("auto_learn_enabled"):
                    time.sleep(POLL_SECONDS)
                    continue
                job = db.fetch_one(conn, "SELECT * FROM learning_jobs WHERE status IN ('pending','paused')"
                                         " ORDER BY id LIMIT 1")
                if not job:
                    time.sleep(POLL_SECONDS)
                    continue
                process_job(conn, dict(job))
            finally:
                conn.close()
        except Exception as err:
            log("loop error:", str(err)[:300])
            time.sleep(5)


if __name__ == "__main__":
    sys.exit(loop())
