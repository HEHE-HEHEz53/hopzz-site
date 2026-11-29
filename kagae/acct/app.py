"""HOPZZ 账户中心（acct.hopzz.top）"""
from __future__ import annotations

from flask import redirect

from shared import config
from shared.service import make_app

app = make_app("acct", db_path=config.ACCT_DB, static_folder="static", template_folder="templates")


@app.get("/")
def index():
    return redirect("/login")


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=config.PORT_ACCT, debug=True)