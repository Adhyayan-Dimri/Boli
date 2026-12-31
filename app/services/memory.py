"""SQLite-backed conversation memory, user accounts, and persistent chat sessions."""

import hashlib
import json
import sqlite3
from pathlib import Path
from typing import Any, Optional


class MemoryStore:
    """Lightweight SQLite store requiring zero external database server."""

    def __init__(self, db_path: Path) -> None:
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS messages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id TEXT NOT NULL,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    dialect TEXT NOT NULL DEFAULT 'hindi',
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
                """
            )
            conn.execute(
                """
                CREATE INDEX IF NOT EXISTS idx_messages_user_id
                ON messages(user_id, id DESC)
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS user_preferences (
                    user_id TEXT PRIMARY KEY,
                    preferred_dialect TEXT,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS accounts (
                    account_id TEXT PRIMARY KEY,
                    identifier TEXT UNIQUE NOT NULL,
                    display_name TEXT NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS chat_sessions (
                    session_id TEXT PRIMARY KEY,
                    account_id TEXT NOT NULL,
                    title TEXT NOT NULL DEFAULT 'New Chat',
                    dialect TEXT NOT NULL DEFAULT 'hindi',
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
                """
            )
            conn.execute(
                """
                CREATE INDEX IF NOT EXISTS idx_chat_sessions_account
                ON chat_sessions(account_id, updated_at DESC)
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS session_messages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id TEXT NOT NULL,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    dialect_label TEXT NOT NULL DEFAULT '',
                    is_voice INTEGER NOT NULL DEFAULT 0,
                    sources_json TEXT NOT NULL DEFAULT '[]',
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
                """
            )
            conn.execute(
                """
                CREATE INDEX IF NOT EXISTS idx_session_messages_sid
                ON session_messages(session_id, id ASC)
                """
            )

    def add_turn(self, user_id: str, role: str, content: str, dialect: str) -> None:
        with self._connect() as conn:
            conn.execute(
                "INSERT INTO messages (user_id, role, content, dialect) VALUES (?, ?, ?, ?)",
                (user_id, role, content, dialect),
            )

    def get_history(self, user_id: str, max_turns: int = 8) -> list[dict[str, str]]:
        limit = max(1, max_turns) * 2
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT role, content FROM messages
                WHERE user_id = ?
                ORDER BY id DESC
                LIMIT ?
                """,
                (user_id, limit),
            ).fetchall()
        return [{"role": r["role"], "content": r["content"]} for r in reversed(rows)]

    def get_last_dialect(self, user_id: str) -> Optional[str]:
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT dialect FROM messages
                WHERE user_id = ?
                ORDER BY id DESC
                LIMIT 1
                """,
                (user_id,),
            ).fetchone()
        return row["dialect"] if row else None

    def clear_history(self, user_id: str) -> None:
        with self._connect() as conn:
            conn.execute("DELETE FROM messages WHERE user_id = ?", (user_id,))

    def get_preferred_dialect(self, user_id: str) -> Optional[str]:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT preferred_dialect FROM user_preferences WHERE user_id = ?",
                (user_id,),
            ).fetchone()
        return row["preferred_dialect"] if row else None

    def set_preferred_dialect(self, user_id: str, dialect: Optional[str]) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO user_preferences (user_id, preferred_dialect)
                VALUES (?, ?)
                ON CONFLICT(user_id) DO UPDATE SET
                    preferred_dialect = excluded.preferred_dialect,
                    updated_at = CURRENT_TIMESTAMP
                """,
                (user_id, dialect),
            )

    # --- Accounts & Persistent Chat Sessions ---

    def login_or_create_account(
        self,
        identifier: str,
        display_name: Optional[str] = None,
    ) -> dict[str, str]:
        normalized = identifier.strip().lower()
        account_id = "acct-" + hashlib.sha256(normalized.encode("utf-8")).hexdigest()[:16]
        clean_name = (display_name or identifier).strip()[:60] or "User"

        with self._connect() as conn:
            existing = conn.execute(
                "SELECT account_id, identifier, display_name FROM accounts WHERE identifier = ?",
                (normalized,),
            ).fetchone()
            if existing:
                if display_name and display_name.strip():
                    conn.execute(
                        "UPDATE accounts SET display_name = ? WHERE account_id = ?",
                        (clean_name, existing["account_id"]),
                    )
                    return {
                        "account_id": existing["account_id"],
                        "identifier": existing["identifier"],
                        "display_name": clean_name,
                    }
                return dict(existing)

            conn.execute(
                "INSERT INTO accounts (account_id, identifier, display_name) VALUES (?, ?, ?)",
                (account_id, normalized, clean_name),
            )
        return {
            "account_id": account_id,
            "identifier": normalized,
            "display_name": clean_name,
        }

    def save_session_exchange(
        self,
        account_id: str,
        session_id: str,
        user_text: str,
        assistant_text: str,
        dialect: str,
        dialect_label: str,
        is_voice: bool,
        sources: list[dict[str, str]],
    ) -> None:
        title = user_text.strip()
        if len(title) > 44:
            title = f"{title[:44]}…"

        with self._connect() as conn:
            existing = conn.execute(
                "SELECT session_id FROM chat_sessions WHERE session_id = ?",
                (session_id,),
            ).fetchone()
            if existing:
                conn.execute(
                    """
                    UPDATE chat_sessions
                    SET dialect = ?, updated_at = CURRENT_TIMESTAMP
                    WHERE session_id = ? AND account_id = ?
                    """,
                    (dialect, session_id, account_id),
                )
            else:
                conn.execute(
                    """
                    INSERT INTO chat_sessions (session_id, account_id, title, dialect)
                    VALUES (?, ?, ?, ?)
                    """,
                    (session_id, account_id, title or "New Chat", dialect),
                )

            conn.execute(
                """
                INSERT INTO session_messages (session_id, role, content, dialect_label, is_voice, sources_json)
                VALUES (?, 'user', ?, '', ?, '[]')
                """,
                (session_id, user_text, 1 if is_voice else 0),
            )
            conn.execute(
                """
                INSERT INTO session_messages (session_id, role, content, dialect_label, is_voice, sources_json)
                VALUES (?, 'assistant', ?, ?, 0, ?)
                """,
                (session_id, assistant_text, dialect_label, json.dumps(sources, ensure_ascii=False)),
            )

    def list_sessions(self, account_id: str) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT session_id, title, dialect, updated_at
                FROM chat_sessions
                WHERE account_id = ?
                ORDER BY updated_at DESC, rowid DESC
                LIMIT 40
                """,
                (account_id,),
            ).fetchall()
        return [dict(r) for r in rows]

    def get_session_messages(
        self,
        session_id: str,
        account_id: str,
    ) -> Optional[dict[str, Any]]:
        with self._connect() as conn:
            sess = conn.execute(
                """
                SELECT session_id, title, dialect
                FROM chat_sessions
                WHERE session_id = ? AND account_id = ?
                """,
                (session_id, account_id),
            ).fetchone()
            if not sess:
                return None
            rows = conn.execute(
                """
                SELECT role, content, dialect_label, is_voice, sources_json
                FROM session_messages
                WHERE session_id = ?
                ORDER BY id ASC
                """,
                (session_id,),
            ).fetchall()

        messages = []
        for r in rows:
            messages.append(
                {
                    "role": r["role"],
                    "text": r["content"],
                    "dialectLabel": r["dialect_label"],
                    "isVoice": bool(r["is_voice"]),
                    "sources": json.loads(r["sources_json"] or "[]"),
                }
            )
        return {
            "session_id": sess["session_id"],
            "title": sess["title"],
            "dialect": sess["dialect"],
            "messages": messages,
        }

    def delete_session(self, session_id: str, account_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute(
                "DELETE FROM chat_sessions WHERE session_id = ? AND account_id = ?",
                (session_id, account_id),
            )
            if cur.rowcount == 0:
                return False
            conn.execute("DELETE FROM session_messages WHERE session_id = ?", (session_id,))
            conn.execute("DELETE FROM messages WHERE user_id = ?", (session_id,))
        return True
