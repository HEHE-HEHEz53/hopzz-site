"""SQLite 连接与迁移。

约定：
- 每个服务独立连接，不用共享连接对象。
- 打开即设置 WAL / foreign_keys / busy_timeout。
- 写操作用 BEGIN IMMEDIATE 短事务，避免长事务持有写锁。
"""
from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator, Iterable

MIGRATIONS_DIR = Path(__file__).resolve().parent.parent / "migrations"


def connect(path: Path | str) -> sqlite3.Connection:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=10, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    conn.execute("PRAGMA busy_timeout=5000")
    return conn


@contextmanager
def transaction(conn: sqlite3.Connection) -> Iterator[sqlite3.Connection]:
    """写事务：BEGIN IMMEDIATE 抢写锁，异常回滚。"""
    conn.execute("BEGIN IMMEDIATE")
    try:
        yield conn
    except Exception:
        conn.rollback()
        raise
    else:
        conn.commit()


def fetch_all(conn: sqlite3.Connection, sql: str, params: Iterable = ()) -> list[sqlite3.Row]:
    return list(conn.execute(sql, tuple(params)))


def fetch_one(conn: sqlite3.Connection, sql: str, params: Iterable = ()) -> sqlite3.Row | None:
    return conn.execute(sql, tuple(params)).fetchone()


def execute(conn: sqlite3.Connection, sql: str, params: Iterable = ()) -> sqlite3.Cursor:
    with transaction(conn):
        return conn.execute(sql, tuple(params))


def migrate(db_path: Path | str, name: str) -> None:
    """按文件名顺序执行 migrations/<name>/*.sql；已执行的记录在 _migrations 表。"""
    conn = connect(db_path)
    try:
        conn.execute(
            "CREATE TABLE IF NOT EXISTS _migrations ("
            "name TEXT PRIMARY KEY, applied_at DATETIME NOT NULL DEFAULT (datetime('now')))"
        )
        conn.commit()
        applied = {row["name"] for row in conn.execute("SELECT name FROM _migrations")}
        folder = MIGRATIONS_DIR / name
        if not folder.exists():
            return
        for sql_file in sorted(folder.glob("*.sql")):
            if sql_file.name in applied:
                continue
            sql = sql_file.read_text(encoding="utf-8")
            with transaction(conn):
                conn.executescript(sql)
                conn.execute("INSERT INTO _migrations(name) VALUES (?)", (sql_file.name,))
    finally:
        conn.close()


def ensure_all() -> None:
    """初始化三库（服务启动时调用，幂等）。"""
    from . import config

    migrate(config.ACCT_DB, "acct")
    migrate(config.ADMIN_DB, "admin")
    migrate(config.GATEWAY_DB, "gateway")
