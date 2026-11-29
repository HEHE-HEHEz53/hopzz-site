"""A 管理台（kagae.hopzz.top/admin）"""
from __future__ import annotations

from flask import redirect

from shared import config
from shared.service import make_app

from . import helpers as hp
from .routes_admin import bp as admin_bp
from .routes_internal import bp as internal_bp

app = make_app(
    "admin",
    db_path=config.ADMIN_DB,
    static_folder="static",
    template_folder="templates",
    static_url_path="/admin/static",
)
app.register_blueprint(admin_bp)
app.register_blueprint(internal_bp)
app.teardown_appcontext(hp.close_db)

with app.app_context():
    generated = hp.bootstrap_admin()
    if generated:
        print("[admin] 已生成初始管理员，密码写入 /opt/kagae/INITIAL_ADMIN.txt", flush=True)


@app.get("/")
def index():
    return redirect("/admin/")


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=config.PORT_ADMIN, debug=True)