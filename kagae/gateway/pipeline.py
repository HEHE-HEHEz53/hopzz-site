"""对话管道：敏感词 → 本地知识 → 外部模型 → 兜底 → 记录用量/计费。"""
from __future__ import annotations

import json
import math
import re
import time
import unicodedata

import requests

from shared import config, db

from . import helpers as hp

WORD_ZERO_WIDTH = dict.fromkeys(map(ord, "\u200b\u200c\u200d\ufeff\u2060"), None)


def normalize(text: str) -> str:
    value = unicodedata.normalize("NFKC", text or "").translate(WORD_ZERO_WIDTH)
    return re.sub(r"\s+", "", value).lower()


def hit_sensitive(text: str, words: list[str]) -> str:
    haystack = normalize(text)
    for word in words:
        needle = normalize(word)
        if needle and needle in haystack:
            return word
    return ""


def estimate_tokens(text: str) -> int:
    return max(1, math.ceil(len(text or "") / 4))


STOP_GRAMS = {"什么", "怎么", "如何", "是什", "为什", "可以", "帮我", "一下", "哪些", "这个", "那个"}


def _bigrams(text: str) -> list[str]:
    grams = []
    for i in range(len(text) - 1):
        gram = text[i:i + 2]
        if gram in STOP_GRAMS:
            continue
        grams.append(gram)
    return grams


def local_knowledge_reply(question: str, items: list[dict]) -> str:
    """本地知识匹配：问题包含 / 关键词命中 / 二元组覆盖率，分数 ≥0.6 才采用。"""
    q = normalize(question)
    q_grams = _bigrams(q)
    best = ("", 0.0)
    for item in items:
        question_text = normalize(item.get("question") or "")
        keywords = normalize(item.get("keywords") or "")
        answer = str(item.get("answer") or "")
        summary = str(item.get("summary") or "")
        haystack = normalize(question_text + keywords + answer + summary)
        if not haystack:
            continue

        score = 0.0
        if question_text and (question_text in q or q in question_text):
            score = 0.9
        elif q and q in haystack:
            score = 0.85
        elif q_grams:
            hits = sum(1 for gram in q_grams if gram in haystack)
            score = min(0.95, hits / len(q_grams) * 1.6)
        if score > best[1]:
            best = (answer or summary, score)
    return best[0] if best[1] >= 0.6 else ""


def call_external(model: dict, provider: dict, messages: list[dict], system_prompt: str) -> tuple[str, int, int, float]:
    """调用 OpenAI 兼容上游，返回 (text, input_tokens, output_tokens, latency_ms)。"""
    started = time.time()
    base = provider["base_url"].rstrip("/")
    url = base + "/chat/completions"
    payload = {
        "model": model["model_identifier"] or model["name"],
        "messages": ([{"role": "system", "content": system_prompt}] if system_prompt else []) + messages,
        "temperature": model["temperature"],
        "top_p": model["top_p"],
        "max_tokens": model["max_tokens"],
    }
    try:
        bias = json.loads(model.get("logit_bias") or "{}")
        if isinstance(bias, dict) and bias:
            payload["logit_bias"] = {str(k): int(v) for k, v in bias.items()
                                     if str(k).lstrip("-").isdigit() and -100 <= int(v) <= 100}
    except (ValueError, TypeError):
        pass
    resp = requests.post(
        url,
        json=payload,
        headers={"Authorization": "Bearer " + provider["api_key"], "Content-Type": "application/json"},
        timeout=min(int(provider.get("timeout_seconds") or 30), config.EXTERNAL_TIMEOUT_SECONDS),
    )
    latency = (time.time() - started) * 1000
    if resp.status_code >= 400:
        raise RuntimeError("上游 HTTP " + str(resp.status_code) + ": " + resp.text[:200])
    data = resp.json()
    text = ""
    choices = data.get("choices") or []
    if choices:
        message = choices[0].get("message") or {}
        text = message.get("content") or ""
    usage = data.get("usage") or {}
    input_tokens = int(usage.get("prompt_tokens") or estimate_tokens("".join(m.get("content", "") for m in messages)))
    output_tokens = int(usage.get("completion_tokens") or estimate_tokens(text))
    return text, input_tokens, output_tokens, latency


def record_request(*, request_id: str, developer_id: int | None, account_id: int | None, key_id: int | None,
                   model_name: str, source: str, status: str, input_tokens: int = 0, output_tokens: int = 0,
                   latency_ms: int = 0) -> None:
    c = hp.conn()
    db.execute(
        c,
        "INSERT OR REPLACE INTO request_meta(request_id, developer_id, account_id, api_key_id, model_name,"
        " source, status, input_tokens, output_tokens, latency_ms, ip_hash) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        (request_id, developer_id, account_id, key_id, model_name, source, status,
         input_tokens, output_tokens, latency_ms, hp.client_ip_hash()),
    )
    today = hp.now().strftime("%Y-%m-%d")
    db.execute(
        c,
        "INSERT INTO usage_daily(developer_id, api_key_id, model_name, date, request_count, input_tokens,"
        " output_tokens, error_count, blocked_count) VALUES (?,?,?,?,1,?,?,?,?)"
        " ON CONFLICT(developer_id, api_key_id, model_name, date) DO UPDATE SET"
        " request_count = request_count + 1,"
        " input_tokens = input_tokens + excluded.input_tokens,"
        " output_tokens = output_tokens + excluded.output_tokens,"
        " error_count = error_count + excluded.error_count,"
        " blocked_count = blocked_count + excluded.blocked_count",
        (developer_id or 0, key_id, model_name, today, input_tokens, output_tokens,
         1 if status == "error" else 0, 1 if status == "blocked" else 0),
    )


def monthly_tokens(developer_id: int) -> int:
    month = hp.now().strftime("%Y-%m")
    row = db.fetch_one(
        hp.conn(),
        "SELECT COALESCE(SUM(input_tokens + output_tokens), 0) AS n FROM usage_daily"
        " WHERE developer_id = ? AND date LIKE ?",
        (developer_id, month + "%"),
    )
    return int(row["n"] if row else 0)


def balance_of(developer_id: int) -> int:
    row = db.fetch_one(hp.conn(), "SELECT balance_cents FROM balances WHERE developer_id = ?", (developer_id,))
    return int(row["balance_cents"] if row else 0)


def charge(developer_id: int, cents: int) -> int:
    """扣费，返回扣后余额。"""
    c = hp.conn()
    current = balance_of(developer_id)
    after = current - cents
    db.execute(c, "UPDATE balances SET balance_cents = ?, updated_at = ? WHERE developer_id = ?",
               (after, hp.fmt(hp.now()), developer_id))
    db.execute(c,
               "INSERT INTO balance_transactions(developer_id, type, amount_cents, balance_after, ref_type)"
               " VALUES (?,?,?,?,?)",
               (developer_id, "charge", -cents, after, "usage"))
    return after


def price_cents(model: dict, input_tokens: int, output_tokens: int) -> int:
    in_price = int(model.get("b_price_input_per_1k") or 0)
    out_price = int(model.get("b_price_output_per_1k") or 0)
    return math.ceil(input_tokens / 1000 * in_price + output_tokens / 1000 * out_price)
