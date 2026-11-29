"""调用 OpenAI 兼容上游模型（worker / assistant 共用）。"""
from __future__ import annotations

import json
import re
from typing import Any

import requests

from . import config


class ModelError(RuntimeError):
    pass


def chat(provider: dict, model_name: str, messages: list[dict[str, Any]],
         temperature: float = 0.3, max_tokens: int = 800,
         top_p: float | None = None, logit_bias: dict | None = None) -> str:
    """provider = {base_url, api_key, timeout_seconds}"""
    if not provider or not provider.get("base_url") or not provider.get("api_key"):
        raise ModelError("没有可用的供应商配置")
    url = provider["base_url"].rstrip("/") + "/chat/completions"
    timeout = min(int(provider.get("timeout_seconds") or 30), config.EXTERNAL_TIMEOUT_SECONDS, 60)
    payload = {
        "model": model_name,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
    }
    if top_p is not None:
        payload["top_p"] = top_p
    if logit_bias:
        payload["logit_bias"] = logit_bias
    try:
        resp = requests.post(
            url,
            json=payload,
            headers={"Authorization": "Bearer " + provider["api_key"], "Content-Type": "application/json"},
            timeout=timeout,
        )
    except Exception as err:
        raise ModelError("请求上游失败：" + str(err)[:160])
    if resp.status_code >= 400:
        raise ModelError("上游 HTTP " + str(resp.status_code) + ": " + resp.text[:160])
    try:
        data = resp.json()
        return (data["choices"][0]["message"]["content"] or "").strip()
    except Exception as err:
        raise ModelError("解析上游响应失败：" + str(err)[:120])


def extract_json(text: str) -> Any:
    """从模型输出里抠出 JSON（兼容 ```json 包裹）。"""
    raw = text.strip()
    raw = re.sub(r"^```(?:json)?\s*", "", raw)
    raw = re.sub(r"\s*```$", "", raw)
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        pass
    start = raw.find("[")
    end = raw.rfind("]")
    if start >= 0 and end > start:
        try:
            return json.loads(raw[start:end + 1])
        except json.JSONDecodeError:
            return None
    return None
