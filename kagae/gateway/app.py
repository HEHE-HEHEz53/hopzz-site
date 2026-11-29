"""B 开放平台 + API 网关（kagae.hopzz.top/api、/v1）"""
from __future__ import annotations

from flask import jsonify

from shared import config
from shared.service import make_app

app = make_app("gateway", db_path=config.GATEWAY_DB, static_folder="static", template_folder="templates")


@app.get("/v1/health")
def v1_health():
    return jsonify({"ok": True, "version": "0.1.0"})


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=config.PORT_GATEWAY, debug=True)