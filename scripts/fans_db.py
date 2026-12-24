"""SQLite storage layer and privacy-hardened hashing helpers for VR Fans Constellation.

Privacy invariant:
- Raw Bilibili viewer UIDs and viewer usernames are NEVER persisted to SQLite.
- Every viewer UID is converted before storage into a deterministic signed 64-bit
  integer `user_key` via HMAC-SHA256(salt, str(uid))[:8].
"""

from __future__ import annotations

import datetime
import hashlib
import hmac
import os
import secrets
import sqlite3
from pathlib import Path
from typing import Any, Iterable, Mapping

REPO_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = REPO_DIR / "cache" / "fans_raw.sqlite"
DEFAULT_SALT_PATH = REPO_DIR / "cache" / ".fans_salt"
TZ_CN = datetime.timezone(datetime.timedelta(hours=8))

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS streamers (
    ruid        INTEGER PRIMARY KEY,
    short_name  TEXT NOT NULL,
    en_name     TEXT NOT NULL DEFAULT '',
    uname       TEXT NOT NULL DEFAULT '',
    room_id     INTEGER NOT NULL DEFAULT 0,
    medal_name  TEXT NOT NULL DEFAULT '',
    gen         TEXT NOT NULL DEFAULT '',
    branch      TEXT NOT NULL DEFAULT '',
    group_id    TEXT NOT NULL DEFAULT 'old',
    status      TEXT NOT NULL DEFAULT '现役',
    avatar_url  TEXT NOT NULL DEFAULT '',
    avatar_hash TEXT NOT NULL DEFAULT '',
    updated_at  TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS crawl_runs (
    snapshot_date  TEXT NOT NULL,
    ruid           INTEGER NOT NULL,
    status         TEXT NOT NULL,
    reported_total INTEGER NOT NULL DEFAULT 0,
    fetched_unique INTEGER NOT NULL DEFAULT 0,
    pages_fetched  INTEGER NOT NULL DEFAULT 0,
    error_msg      TEXT NOT NULL DEFAULT '',
    finished_at    TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (snapshot_date, ruid)
);

CREATE TABLE IF NOT EXISTS daily_medal_snapshots (
    snapshot_date TEXT NOT NULL,
    ruid          INTEGER NOT NULL,
    user_key      INTEGER NOT NULL,
    level         INTEGER NOT NULL,
    score         INTEGER NOT NULL DEFAULT 0,
    guard_level   INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (snapshot_date, ruid, user_key)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS daily_streamer_stats (
    snapshot_date TEXT NOT NULL,
    ruid          INTEGER NOT NULL,
    lit_count     INTEGER NOT NULL DEFAULT 0,
    guard_count   INTEGER NOT NULL DEFAULT 0,
    lv1_10        INTEGER NOT NULL DEFAULT 0,
    lv11_20       INTEGER NOT NULL DEFAULT 0,
    lv21_30       INTEGER NOT NULL DEFAULT 0,
    lv31_40       INTEGER NOT NULL DEFAULT 0,
    lv41_plus     INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (snapshot_date, ruid)
);
"""

# Guard level precedence: 1 (总督) > 2 (提督) > 3 (舰长) > 0 (非大航海)
_GUARD_RANK = {1: 3, 2: 2, 3: 1}


def now_cn_iso() -> str:
    return datetime.datetime.now(TZ_CN).strftime("%Y-%m-%dT%H:%M:%S+08:00")


def today_cn_str() -> str:
    return datetime.datetime.now(TZ_CN).strftime("%Y-%m-%d")


def guard_rank(level: Any) -> int:
    """Return numeric rank for Bilibili guard_level: 1(总督)=3 > 2(提督)=2 > 3(舰长)=1 > 0=0."""
    try:
        lv = int(level or 0)
    except (TypeError, ValueError):
        return 0
    return _GUARD_RANK.get(lv, 0)


def best_guard(a: Any, b: Any) -> int:
    """Return the higher-precedence guard_level between `a` and `b` (1 > 2 > 3 > 0)."""
    try:
        ia = int(a or 0)
    except (TypeError, ValueError):
        ia = 0
    try:
        ib = int(b or 0)
    except (TypeError, ValueError):
        ib = 0
    ia = ia if ia in _GUARD_RANK else 0
    ib = ib if ib in _GUARD_RANK else 0
    return ia if _GUARD_RANK.get(ia, 0) >= _GUARD_RANK.get(ib, 0) else ib


def init_db(db_path: str | os.PathLike[str] = DEFAULT_DB_PATH) -> sqlite3.Connection:
    """Initialize the SQLite database with required schema and return an open connection."""
    db_str = str(db_path)
    if db_str != ":memory:" and not db_str.startswith("file:"):
        Path(db_str).parent.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(db_str, timeout=30.0)
    conn.row_factory = sqlite3.Row
    # DELETE journal mode keeps the SQLite file self-contained with no lingering -wal sidecars
    # (critical when CI gzips cache/fans_raw.sqlite across runs).
    conn.execute("PRAGMA journal_mode = DELETE;")
    conn.execute("PRAGMA synchronous = NORMAL;")
    conn.execute("PRAGMA temp_store = MEMORY;")
    conn.executescript(SCHEMA_SQL)
    conn.commit()
    return conn


def get_hash_salt(db_path: str | os.PathLike[str] | None = None) -> bytes:
    """Resolve HMAC salt from env `FANS_HASH_SALT` or persistent local `cache/.fans_salt`."""
    env_salt = os.environ.get("FANS_HASH_SALT", "").strip()
    if env_salt:
        return env_salt.encode("utf-8")

    if db_path is not None and str(db_path) != ":memory:" and not str(db_path).startswith("file:"):
        salt_path = Path(db_path).resolve().parent / ".fans_salt"
    else:
        salt_path = DEFAULT_SALT_PATH

    if salt_path.exists():
        stored = salt_path.read_text(encoding="utf-8").strip()
        if stored:
            return stored.encode("utf-8")

    salt_path.parent.mkdir(parents=True, exist_ok=True)
    secret = secrets.token_hex(32)
    salt_path.write_text(secret + "\n", encoding="utf-8")
    try:
        os.chmod(salt_path, 0o600)
    except OSError:
        pass
    return secret.encode("utf-8")


def hash_uid(uid: int | str, salt: bytes | str) -> int:
    """Hash a raw Bilibili viewer UID into a signed 64-bit integer via HMAC-SHA256[:8]."""
    key = salt.encode("utf-8") if isinstance(salt, str) else bytes(salt)
    if not key:
        raise ValueError("HMAC salt must be non-empty")
    try:
        uid_norm = str(int(uid))
    except (TypeError, ValueError):
        uid_norm = str(uid).strip()
    digest8 = hmac.new(key, uid_norm.encode("utf-8"), hashlib.sha256).digest()[:8]
    return int.from_bytes(digest8, byteorder="big", signed=True)


def upsert_streamers(conn: sqlite3.Connection, rows: Iterable[Mapping[str, Any]]) -> int:
    """Upsert streamer metadata rows while preserving non-empty API-fetched fields."""
    ts = now_cn_iso()
    params = []
    for r in rows:
        ruid = int(r["ruid"])
        short_name = str(r.get("short_name") or r.get("name") or f"UID:{ruid}").strip()
        en_name = str(r.get("en_name") or r.get("en") or "").strip()
        uname = str(r.get("uname") or "").strip()
        room_id = int(r.get("room_id") or 0)
        medal_name = str(r.get("medal_name") or "").strip()
        gen = str(r.get("gen") or "").strip()
        branch = str(r.get("branch") or r.get("br") or "").strip()
        group_id = str(r.get("group_id") or r.get("group") or "old").strip()
        status = str(r.get("status") or r.get("st") or "现役").strip()
        avatar_url = str(r.get("avatar_url") or "").strip()
        avatar_hash = str(r.get("avatar_hash") or "").strip()
        updated_at = str(r.get("updated_at") or ts).strip()
        params.append(
            (
                ruid,
                short_name,
                en_name,
                uname,
                room_id,
                medal_name,
                gen,
                branch,
                group_id,
                status,
                avatar_url,
                avatar_hash,
                updated_at,
            )
        )

    if not params:
        return 0

    sql = """
    INSERT INTO streamers (
        ruid, short_name, en_name, uname, room_id, medal_name,
        gen, branch, group_id, status, avatar_url, avatar_hash, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(ruid) DO UPDATE SET
        short_name  = CASE WHEN excluded.short_name != '' THEN excluded.short_name ELSE streamers.short_name END,
        en_name     = CASE WHEN excluded.en_name != '' THEN excluded.en_name ELSE streamers.en_name END,
        uname       = CASE WHEN excluded.uname != '' THEN excluded.uname ELSE streamers.uname END,
        room_id     = CASE WHEN excluded.room_id > 0 THEN excluded.room_id ELSE streamers.room_id END,
        medal_name  = CASE WHEN excluded.medal_name != '' THEN excluded.medal_name ELSE streamers.medal_name END,
        gen         = CASE WHEN excluded.gen != '' THEN excluded.gen ELSE streamers.gen END,
        branch      = CASE WHEN excluded.branch != '' THEN excluded.branch ELSE streamers.branch END,
        group_id    = CASE WHEN excluded.group_id != '' THEN excluded.group_id ELSE streamers.group_id END,
        status      = CASE WHEN excluded.status != '' THEN excluded.status ELSE streamers.status END,
        avatar_url  = CASE WHEN excluded.avatar_url != '' THEN excluded.avatar_url ELSE streamers.avatar_url END,
        avatar_hash = CASE WHEN excluded.avatar_hash != '' THEN excluded.avatar_hash ELSE streamers.avatar_hash END,
        updated_at  = excluded.updated_at
    """
    with conn:
        conn.executemany(sql, params)
    return len(params)


def get_completed_ruids(conn: sqlite3.Connection, snapshot_date: str) -> set[int]:
    """Return the set of `ruid`s already marked `success` for `snapshot_date`."""
    cur = conn.execute(
        "SELECT ruid FROM crawl_runs WHERE snapshot_date = ? AND status = 'success'",
        (str(snapshot_date),),
    )
    return {int(row[0]) for row in cur.fetchall()}


def get_latest_stats_before(conn: sqlite3.Connection, snapshot_date: str) -> dict[int, dict[str, Any]]:
    """Return latest `daily_streamer_stats` row strictly before `snapshot_date` keyed by `ruid`."""
    cur = conn.execute(
        """
        SELECT s.ruid, s.snapshot_date, s.lit_count, s.guard_count,
               s.lv1_10, s.lv11_20, s.lv21_30, s.lv31_40, s.lv41_plus
        FROM daily_streamer_stats s
        INNER JOIN (
            SELECT ruid, MAX(snapshot_date) AS max_date
            FROM daily_streamer_stats
            WHERE snapshot_date < ?
            GROUP BY ruid
        ) latest
          ON s.ruid = latest.ruid AND s.snapshot_date = latest.max_date
        """,
        (str(snapshot_date),),
    )
    out: dict[int, dict[str, Any]] = {}
    for row in cur.fetchall():
        ruid = int(row["ruid"])
        out[ruid] = {
            "ruid": ruid,
            "snapshot_date": str(row["snapshot_date"]),
            "lit_count": int(row["lit_count"]),
            "guard_count": int(row["guard_count"]),
            "lv1_10": int(row["lv1_10"]),
            "lv11_20": int(row["lv11_20"]),
            "lv21_30": int(row["lv21_30"]),
            "lv31_40": int(row["lv31_40"]),
            "lv41_plus": int(row["lv41_plus"]),
        }
    return out


def record_crawl_failure(
    conn: sqlite3.Connection,
    snapshot_date: str,
    ruid: int,
    err_msg: str,
    *,
    reported_total: int = 0,
    fetched_unique: int = 0,
    pages_fetched: int = 0,
) -> None:
    """Record a failed crawl attempt in `crawl_runs` without overwriting an existing success."""
    ts = now_cn_iso()
    clean_err = str(err_msg or "unknown error").strip()[:500]
    with conn:
        conn.execute(
            """
            INSERT INTO crawl_runs (
                snapshot_date, ruid, status, reported_total,
                fetched_unique, pages_fetched, error_msg, finished_at
            ) VALUES (?, ?, 'failed', ?, ?, ?, ?, ?)
            ON CONFLICT(snapshot_date, ruid) DO UPDATE SET
                status         = 'failed',
                reported_total = excluded.reported_total,
                fetched_unique = excluded.fetched_unique,
                pages_fetched  = excluded.pages_fetched,
                error_msg      = excluded.error_msg,
                finished_at    = excluded.finished_at
            WHERE crawl_runs.status != 'success'
            """,
            (
                str(snapshot_date),
                int(ruid),
                int(reported_total or 0),
                int(fetched_unique or 0),
                int(pages_fetched or 0),
                clean_err,
                ts,
            ),
        )


def _unpack_member_entry(entry: Any) -> tuple[int, int, int]:
    """Normalize a member entry from dict or 3-tuple into `(level, score, guard_level)`."""
    if isinstance(entry, Mapping):
        lv = int(entry.get("level") or 0)
        sc = int(entry.get("score") or 0)
        gl = best_guard(entry.get("guard_level") or 0, 0)
        return lv, sc, gl
    lv, sc, gl = entry
    return int(lv or 0), int(sc or 0), best_guard(gl or 0, 0)


def save_streamer_snapshot(
    conn: sqlite3.Connection,
    snapshot_date: str,
    ruid: int,
    members_dict: Mapping[int | str, Any],
    reported_total: int,
    pages_fetched: int,
    prev_lit_count: int | None = None,
    *,
    had_errors: bool = False,
    salt: bytes | str | None = None,
) -> dict[str, Any]:
    """Atomically persist one streamer's daily medal snapshot, summary stats, and crawl run.

    Args:
        conn: Open SQLite connection from `init_db`.
        snapshot_date: Date string `YYYY-MM-DD`.
        ruid: Streamer Bilibili UID.
        members_dict: Mapping of `user_key` (signed int64) -> `{"level", "score", "guard_level"}`
            or `(level, score, guard_level)`. If `salt` is provided, keys are treated as raw
            UIDs and hashed via `hash_uid(k, salt)` before storage.
        reported_total: `data.num` reported by Bilibili API.
        pages_fetched: Number of pages fetched.
        prev_lit_count: Previous snapshot's `lit_count` (from `get_latest_stats_before`) for
            80%-drop anomaly circuit-breaker protection.
        had_errors: True if any partial error / suspicious response occurred during fetching.
        salt: Optional HMAC salt. Pass only if keys of `members_dict` are raw UIDs.

    Returns:
        dict with keys `saved` (bool), `circuit_broken` (bool), `lit_count` (int),
        `guard_count` (int), `level_dist` (list[int]), `error` (str).
    """
    snap_date = str(snapshot_date)
    ruid_int = int(ruid)
    rep_total = int(reported_total or 0)
    pages_cnt = int(pages_fetched or 0)

    # Normalize (and optionally hash) member entries, deduplicating by user_key
    normalized: dict[int, tuple[int, int, int]] = {}
    for raw_k, entry in members_dict.items():
        ukey = hash_uid(raw_k, salt) if salt is not None else int(raw_k)
        lv, sc, gl = _unpack_member_entry(entry)
        prev = normalized.get(ukey)
        if prev is None:
            normalized[ukey] = (lv, sc, gl)
        else:
            normalized[ukey] = (
                lv if lv > prev[0] else prev[0],
                sc if sc > prev[1] else prev[1],
                best_guard(prev[2], gl),
            )

    lit_count = len(normalized)

    # 80%-drop anomaly circuit breaker:
    # If previous snapshot had >= 50 lit fans and today dropped >80% alongside errors
    # (or an anomalous 0-row wipeout / >50% truncation vs reported_total), refuse to write!
    severe_drop = (
        prev_lit_count is not None
        and int(prev_lit_count) >= 50
        and lit_count < int(prev_lit_count) * 0.20
    )
    anomalous_truncation = (
        lit_count == 0
        or (rep_total >= 20 and lit_count < rep_total * 0.50)
    )
    if severe_drop and (had_errors or anomalous_truncation):
        err = (
            f"circuit_breaker: >80% drop ({lit_count} vs prev {prev_lit_count}, "
            f"reported_total={rep_total}, pages={pages_cnt}, had_errors={had_errors})"
        )
        record_crawl_failure(
            conn,
            snap_date,
            ruid_int,
            err,
            reported_total=rep_total,
            fetched_unique=lit_count,
            pages_fetched=pages_cnt,
        )
        return {
            "saved": False,
            "circuit_broken": True,
            "lit_count": lit_count,
            "guard_count": 0,
            "level_dist": [0, 0, 0, 0, 0],
            "error": err,
        }

    guard_count = 0
    lv1_10 = 0
    lv11_20 = 0
    lv21_30 = 0
    lv31_40 = 0
    lv41_plus = 0

    snapshot_rows = []
    for ukey, (lv, sc, gl) in normalized.items():
        if gl in (1, 2, 3):
            guard_count += 1
        if lv <= 10:
            lv1_10 += 1
        elif lv <= 20:
            lv11_20 += 1
        elif lv <= 30:
            lv21_30 += 1
        elif lv <= 40:
            lv31_40 += 1
        else:
            lv41_plus += 1
        snapshot_rows.append((snap_date, ruid_int, ukey, lv, sc, gl))

    ts = now_cn_iso()
    with conn:
        conn.execute(
            "DELETE FROM daily_medal_snapshots WHERE snapshot_date = ? AND ruid = ?",
            (snap_date, ruid_int),
        )
        if snapshot_rows:
            conn.executemany(
                """
                INSERT INTO daily_medal_snapshots (
                    snapshot_date, ruid, user_key, level, score, guard_level
                ) VALUES (?, ?, ?, ?, ?, ?)
                """,
                snapshot_rows,
            )
        conn.execute(
            """
            INSERT INTO daily_streamer_stats (
                snapshot_date, ruid, lit_count, guard_count,
                lv1_10, lv11_20, lv21_30, lv31_40, lv41_plus
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(snapshot_date, ruid) DO UPDATE SET
                lit_count   = excluded.lit_count,
                guard_count = excluded.guard_count,
                lv1_10      = excluded.lv1_10,
                lv11_20     = excluded.lv11_20,
                lv21_30     = excluded.lv21_30,
                lv31_40     = excluded.lv31_40,
                lv41_plus   = excluded.lv41_plus
            """,
            (
                snap_date,
                ruid_int,
                lit_count,
                guard_count,
                lv1_10,
                lv11_20,
                lv21_30,
                lv31_40,
                lv41_plus,
            ),
        )
        conn.execute(
            """
            INSERT INTO crawl_runs (
                snapshot_date, ruid, status, reported_total,
                fetched_unique, pages_fetched, error_msg, finished_at
            ) VALUES (?, ?, 'success', ?, ?, ?, '', ?)
            ON CONFLICT(snapshot_date, ruid) DO UPDATE SET
                status         = 'success',
                reported_total = excluded.reported_total,
                fetched_unique = excluded.fetched_unique,
                pages_fetched  = excluded.pages_fetched,
                error_msg      = '',
                finished_at    = excluded.finished_at
            """,
            (snap_date, ruid_int, rep_total, lit_count, pages_cnt, ts),
        )

    return {
        "saved": True,
        "circuit_broken": False,
        "lit_count": lit_count,
        "guard_count": guard_count,
        "level_dist": [lv1_10, lv11_20, lv21_30, lv31_40, lv41_plus],
        "error": "",
    }
