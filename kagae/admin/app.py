"""A 管理台（kagae.hopzz.top/admin）"""
from __future__ import annotations

from flask import redirect

from shared import config
from shared.service import make_app

app = make_app("admin", db_path=config.ADMIN_DB, static_folder="static", template_folder="templates")


@app.get("/")
def index():
    return redirect("/admin/")


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=config.PORT_ADMIN, debug=True)