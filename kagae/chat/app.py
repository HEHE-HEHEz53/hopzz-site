"""C 聊天站（kagae.hopzz.top/chat）"""
from __future__ import annotations

from shared import config
from shared.service import make_app

app = make_app("chat", db_path=None, static_folder="static", template_folder="templates")


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=config.PORT_CHAT, debug=True)