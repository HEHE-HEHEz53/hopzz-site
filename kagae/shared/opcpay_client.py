"""一人付（opcpay）服务端客户端 —— 只用 Python 标准库 + requests。

契约与 npm 包 opcpay 0.3.5 一致：
  GET  /capabilities
  GET  /product
  POST /access            {user_id, amount}
  POST /purchase          {user_id, idempotency_key, sku_id?, callback_url?}
  POST /purchase/query    {user_id, idempotency_key}
  POST /consumption       {user_id, idempotency_key}
  POST /consume           {user_id, idempotency_key, amount, reason}
  POST /transactions/query {user_id, idempotency_key}
API Key 只从环境变量读取，绝不落日志。
"""
from __future__ import annotations

import logging
import time

import requests

from . import config

log = logging.getLogger("opcpay")

BASE = config.OPCPAY_BASE


class OpcpayError(RuntimeError):
    def __init__(self, message: str, status: int = 0, code: str = "", retryable: bool = False):
        super().__init__(message)
        self.status = status
        self.code = code
        self.retryable = retryable


def _key() -> str:
    key = config.OPCPAY_API_KEY
    if not key:
        raise OpcpayError("opcpay_api_key 未配置", code="NO_KEY")
    return key


def _request(path: str, payload: dict | None = None, method: str | None = None) -> dict:
    url = BASE + path
    method = method or ("POST" if payload is not None else "GET")
    try:
        resp = requests.request(
            method,
            url,
            json=payload,
            headers={"Authorization": "Bearer " + _key(), "Content-Type": "application/json"},
            timeout=15,
        )
    except Exception as err:
        raise OpcpayError("请求一人付失败：" + str(err)[:160], retryable=True)
    try:
        data = resp.json()
    except ValueError:
        raise OpcpayError("一人付返回了非 JSON 响应", resp.status_code, "INVALID_RESPONSE", resp.status_code >= 500)
    if not isinstance(data, dict):
        raise OpcpayError("一人付返回格式不对", resp.status_code, "INVALID_RESPONSE")
    if not resp.ok:
        raise OpcpayError(
            str(data.get("error") or "一人付请求失败"),
            resp.status_code,
            str(data.get("error_code") or ""),
            bool(data.get("retryable")) or resp.status_code == 429 or resp.status_code >= 500,
        )
    return data


# ---------------------------------------------------------------- 只读能力

_caps_cache = {"at": 0.0, "value": None}
_product_cache = {"at": 0.0, "value": None}


def capabilities(force: bool = False) -> dict:
    if not force and _caps_cache["value"] and time.time() - _caps_cache["at"] < 300:
        return _caps_cache["value"]
    data = _request("/capabilities")
    _caps_cache["value"] = data
    _caps_cache["at"] = time.time()
    return data


def product(force: bool = False) -> dict:
    if not force and _product_cache["value"] and time.time() - _product_cache["at"] < 300:
        return _product_cache["value"]
    data = _request("/product")
    _product_cache["value"] = data
    _product_cache["at"] = time.time()
    return data


# ---------------------------------------------------------------- 权益

def access(user_id: str, amount: int = 1) -> dict:
    return _request("/access", {"user_id": str(user_id), "amount": int(amount)})


def available_points(user_id: str) -> int:
    """从 access 结果里取剩余可用额度；拿不到就返回 0（不猜）。"""
    try:
        data = access(user_id, 1)
    except OpcpayError:
        return 0
    for key in ("remaining", "quota_remaining", "available", "balance"):
        value = data.get(key)
        if isinstance(value, (int, float)):
            return int(value)
    entitlement = data.get("entitlement") or {}
    if isinstance(entitlement, dict):
        for key in ("remaining", "quota_remaining", "available"):
            value = entitlement.get(key)
            if isinstance(value, (int, float)):
                return int(value)
    remaining = data.get("remaining_points")
    if isinstance(remaining, (int, float)):
        return int(remaining)
    return 0


# ---------------------------------------------------------------- 购买

def purchase(user_id: str, idempotency_key: str, sku_id: str, callback_url: str = "") -> dict:
    payload = {
        "user_id": str(user_id),
        "idempotency_key": str(idempotency_key),
        "sku_id": sku_id,
    }
    if callback_url:
        payload["callback_url"] = callback_url
    return _request("/purchase", payload)


def purchase_query(user_id: str, idempotency_key: str) -> dict:
    return _request("/purchase/query", {"user_id": str(user_id), "idempotency_key": str(idempotency_key)})


def transaction_query(user_id: str, idempotency_key: str) -> dict:
    return _request("/transactions/query", {"user_id": str(user_id), "idempotency_key": str(idempotency_key)})


# ---------------------------------------------------------------- 核销

def consume(user_id: str, idempotency_key: str, amount: int, reason: str) -> dict:
    return _request("/consume", {
        "user_id": str(user_id),
        "idempotency_key": str(idempotency_key),
        "amount": int(amount),
        "reason": str(reason)[:200],
    })


def consumption(user_id: str, idempotency_key: str) -> dict:
    return _request("/consumption", {"user_id": str(user_id), "idempotency_key": str(idempotency_key)})


def consume_confirmed(result: dict) -> bool:
    return bool(
        result.get("status") == "SUCCEEDED"
        and result.get("confirmed") is True
    )
