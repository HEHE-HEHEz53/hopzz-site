"""C 聊天站（kagae.hopzz.top/chat）"""
from __future__ import annotations

from shared import config
from shared.service import make_app

from . import helpers as ch
from .routes import bp as chat_bp

app = make_app("chat", db_path=None, static_folder="static", template_folder="templates")
app.register_blueprint(chat_bp)




if __name__ == "__main__":
    app.run(host="127.0.0.1", port=config.PORT_CHAT, debug=True)
