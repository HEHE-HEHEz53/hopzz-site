"""B 开放平台 + API 网关（kagae.hopzz.top/api、/v1）"""
from __future__ import annotations

from flask import jsonify

from shared import config
from shared.service import make_app

from . import helpers as gw
from .routes_billing import bp as billing_bp
from .routes_internal import bp as internal_bp
from .routes_portal import bp as portal_bp
from .routes_v1 import bp as v1_bp

app = make_app(
    "gateway",
    db_path=config.GATEWAY_DB,
    static_folder="static",
    template_folder="templates",
    static_url_path="/static/gw",
)
app.register_blueprint(portal_bp)
app.register_blueprint(internal_bp)
app.register_blueprint(billing_bp)
app.register_blueprint(v1_bp)
app.teardown_appcontext(gw.close_db)


@app.get("/")
def index():
    return jsonify({"ok": True, "service": "gateway", "hint": "门户 /api，网关 /v1"})


@app.get("/v1/health")
def v1_health():
    return jsonify({"ok": True, "version": "0.1.0"})


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=config.PORT_GATEWAY, debug=True)