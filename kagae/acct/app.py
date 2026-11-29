"""HOPZZ 账户中心（acct.hopzz.top）"""
from __future__ import annotations

from flask import redirect

from shared import config
from shared.service import make_app

from . import helpers as hp
from .routes_auth import bp as auth_bp
from .routes_internal import bp as internal_bp
from .routes_sso import bp as sso_bp

app = make_app("acct", db_path=config.ACCT_DB, static_folder="static", template_folder="templates")
app.register_blueprint(auth_bp)
app.register_blueprint(sso_bp)
app.register_blueprint(internal_bp)
app.teardown_appcontext(hp.close_db)


@app.get("/")
def index():
    return redirect("/login")


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=config.PORT_ACCT, debug=True)