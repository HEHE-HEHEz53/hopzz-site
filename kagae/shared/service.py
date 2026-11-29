"""服务工厂：统一初始化数据库、安全头、健康检查与静态资源。"""
from __future__ import annotations

from pathlib import Path

from flask import Flask, jsonify, send_from_directory

from . import config, db

VERSION = "0.1.0"


def make_app(
    service: str,
    *,
    db_path: Path | str | None,
    static_folder: str | None = None,
    template_folder: str | None = None,
    static_url_path: str = "/static",
) -> Flask:
    app = Flask(
        service,
        static_folder=static_folder,
        template_folder=template_folder,
        static_url_path=static_url_path,
    )
    app.config["SERVICE"] = service
    app.config["DB_PATH"] = str(db_path)
    app.config["SECRET_KEY"] = config.SECRET_KEY
    app.config["MAX_CONTENT_LENGTH"] = 4 * 1024 * 1024
    app.config["JSON_AS_ASCII"] = False

    # 启动即建库（幂等）；chat 无自己库，跳过
    if db_path is not None:
        db.migrate(db_path, _migration_name(service))

    @app.after_request
    def _headers(resp):
        resp.headers.setdefault("X-Content-Type-Options", "nosniff")
        resp.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        resp.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        return resp

    @app.get("/health")
    def health():
        if db_path is None:
            return jsonify({"ok": True, "service": service, "version": VERSION, "db": "none"})
        try:
            conn = db.connect(db_path)
            conn.execute("SELECT 1").fetchone()
            conn.close()
            db_ok = True
        except Exception:
            db_ok = False
        return jsonify({"ok": True, "service": service, "version": VERSION, "db": db_ok})

    @app.get("/favicon.ico")
    def favicon():
        folder = Path(app.root_path) / "static"
        if (folder / "favicon.ico").exists():
            return send_from_directory(folder, "favicon.ico")
        return ("", 204)

    return app


def _migration_name(service: str) -> str:
    return {"acct": "acct", "admin": "admin", "gateway": "gateway", "chat": "chat"}.get(service, service)
