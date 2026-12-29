"""Async Bilibili live fans-medal collector for VirtuaReal (112 members).

Fetches:
- Streamer metadata via `https://api.live.bilibili.com/live_user/v1/Master/info?uid={ruid}`
- Lit fans-medal members via
  `https://api.live.bilibili.com/xlive/general-interface/v1/rank/getFansMembersRank?ruid={ruid}&page={p}&page_size=30&rank_type=1`

Features:
- Privacy-hardened HMAC-SHA256 hashing of raw viewer UIDs immediately in memory
  (raw viewer UIDs and usernames are never stored in SQLite).
- In-memory pagination drift deduplication (max level, max score, best_guard 1>2>3>0).
- Global async request-pacing limiter with polite jitter (0.25-0.45s+) and
  HTTP 412 / rate-limit shared cooldown to prevent tripping Bilibili WAF.
- Optional `BILI_COOKIE` header, or automatic anonymous `buvid3`/`buvid4` bootstrap
  from `api.bilibili.com/x/frontend/finger/spi`.
- Breakpoint resume (skips streamers already marked `success` for `snapshot_date`).
- Exponential backoff retries (2s -> 6s -> 18s) + end-of-run delayed retry pass.
- 80%-drop anomaly circuit breaker protecting against silent truncation / soft blocks.
"""

from __future__ import annotations

import asyncio
import os
import random
import re
import sys
import time
from pathlib import Path
from typing import Any, Iterable

import aiohttp

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from fans_db import (
    DEFAULT_DB_PATH,
    best_guard,
    get_completed_ruids,
    get_hash_salt,
    get_latest_stats_before,
    hash_uid,
    init_db,
    record_crawl_failure,
    save_streamer_snapshot,
    today_cn_str,
    upsert_streamers,
)
from vr_lexicon import VR_BILIBILI_MIDS, VR_ROSTER

MASTER_INFO_URL = "https://api.live.bilibili.com/live_user/v1/Master/info"
FANS_RANK_URL = "https://api.live.bilibili.com/xlive/general-interface/v1/rank/getFansMembersRank"
FINGER_SPI_URL = "https://api.bilibili.com/x/frontend/finger/spi"

PAGE_SIZE = 30
MAX_PAGES_SAFETY = 2500
BACKOFF_DELAYS = (2.0, 6.0, 18.0)
RATE_LIMIT_BACKOFF_DELAYS = (12.0, 30.0, 60.0)
MIN_GLOBAL_GAP_S = 0.20
JITTER_RANGE = (0.25, 0.45)
RETRY_PASS_COOLDOWN_S = 15.0
RATE_LIMIT_RETRY_PASS_COOLDOWN_S = 45.0

GROUP_META = [
    {"id": "29", "label": "29期", "color": "#db2777"},
    {"id": "28", "label": "28期", "color": "#0891b2"},
    {"id": "27", "label": "27期", "color": "#2563eb"},
    {"id": "24-26", "label": "24–26期", "color": "#059669"},
    {"id": "20-23", "label": "20–23期", "color": "#7c3aed"},
    {"id": "17-19", "label": "17–19期", "color": "#d97706"},
    {"id": "old", "label": "1–16期元老", "color": "#e11d48"},
    {"id": "link", "label": "Link / Star", "color": "#6366f1"},
]

# Bilibili codes indicating permanent absence of a live room or fans medal
_PERMANENT_EMPTY_CODES = frozenset({19002000, 19002001, 1000001})
# Bilibili codes indicating temporary rate-limiting
_RATE_LIMIT_CODES = frozenset({-412, -509, -799, -352})


class _RateLimitError(RuntimeError):
    """Raised on HTTP 412/429 or Bilibili rate-limit business codes."""


class _GlobalRateLimiter:
    """Spaces dispatches across all concurrent workers to stay safely under Bilibili QPS limits."""

    def __init__(self, jitter_range: tuple[float, float] = JITTER_RANGE) -> None:
        self._lock = asyncio.Lock()
        self._lo, self._hi = jitter_range
        self._next_allowed = 0.0
        self._extra_delay = 0.0

    async def acquire(self) -> None:
        async with self._lock:
            now = time.monotonic()
            wait = self._next_allowed - now
            if wait > 0:
                await asyncio.sleep(wait)
                now = time.monotonic()
            gap = MIN_GLOBAL_GAP_S + random.uniform(self._lo, self._hi) + self._extra_delay
            self._next_allowed = now + gap

    async def penalize(self, cooldown_s: float) -> None:
        async with self._lock:
            now = time.monotonic()
            self._next_allowed = max(self._next_allowed, now + cooldown_s)
            # Gently increase steady-state spacing after any rate-limit signal (cap +0.35s)
            self._extra_delay = min(0.35, self._extra_delay + 0.12)


def map_group_id(gen: str, branch: str) -> str:
    """Map VR_ROSTER `gen` / `branch` fields into dashboard group ids."""
    br = (branch or "").strip()
    g = (gen or "").strip()
    if br in ("Link", "Star") or g.startswith("Link") or g == "Star":
        return "link"
    m = re.match(r"^(\d+)", g)
    if m:
        num = int(m.group(1))
        if num == 29:
            return "29"
        if num == 28:
            return "28"
        if num == 27:
            return "27"
        if 24 <= num <= 26:
            return "24-26"
        if 20 <= num <= 23:
            return "20-23"
        if 17 <= num <= 19:
            return "17-19"
        if 1 <= num <= 16:
            return "old"
    return "old"


def load_vr_streamers() -> list[dict[str, Any]]:
    """Build the ordered 112-member VirtuaReal streamer list from `vr_lexicon.py`."""
    streamers: list[dict[str, Any]] = []
    seen_ruids: set[int] = set()
    for entry in VR_ROSTER:
        short_name = entry["id"]
        ruid = VR_BILIBILI_MIDS.get(short_name)
        if not ruid:
            continue
        ruid_int = int(ruid)
        if ruid_int in seen_ruids:
            continue
        seen_ruids.add(ruid_int)
        gen = entry.get("gen", "")
        branch = entry.get("branch", "VRP")
        streamers.append(
            {
                "ruid": ruid_int,
                "short_name": short_name,
                "en_name": entry.get("en", ""),
                "gen": gen,
                "branch": branch,
                "group_id": map_group_id(gen, branch),
                "status": entry.get("status", "现役"),
            }
        )
    return streamers


def _build_headers() -> dict[str, str]:
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        ),
        "Referer": "https://live.bilibili.com/",
        "Origin": "https://live.bilibili.com",
        "Accept": "application/json, text/plain, */*",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    }
    cookie = os.environ.get("BILI_COOKIE", "").strip()
    if cookie:
        headers["Cookie"] = cookie
    return headers


def _resolve_proxy(use_proxy: bool) -> str | None:
    if not use_proxy:
        return None
    for env_key in ("HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy"):
        val = os.environ.get(env_key, "").strip()
        if val:
            return val
    return None


async def _bootstrap_anonymous_cookies(
    session: aiohttp.ClientSession,
    *,
    proxy_url: str | None = None,
) -> dict[str, str]:
    """Fetch standard anonymous `buvid3`/`buvid4` cookies if `BILI_COOKIE` is unset."""
    if os.environ.get("BILI_COOKIE", "").strip():
        return {}
    try:
        async with session.get(FINGER_SPI_URL, proxy=proxy_url) as resp:
            if resp.status != 200:
                return {}
            payload = await resp.json(content_type=None)
            data = (payload or {}).get("data") or {}
            b3 = str(data.get("b_3") or "").strip()
            b4 = str(data.get("b_4") or "").strip()
            parts = []
            if b3:
                parts.append(f"buvid3={b3}")
            if b4:
                parts.append(f"buvid4={b4}")
            if parts:
                return {"Cookie": "; ".join(parts)}
    except Exception:
        pass
    return {}


async def _fetch_json_with_retry(
    session: aiohttp.ClientSession,
    url: str,
    params: dict[str, Any],
    *,
    proxy_url: str | None = None,
    extra_headers: dict[str, str] | None = None,
    rate_limiter: _GlobalRateLimiter | None = None,
    backoff_delays: tuple[float, ...] = BACKOFF_DELAYS,
) -> dict[str, Any]:
    """GET JSON with global pacing and exponential backoff retries (2s -> 6s -> 18s)."""
    last_err: Exception | None = None
    total_attempts = len(backoff_delays) + 1

    for attempt in range(total_attempts):
        if rate_limiter is not None:
            await rate_limiter.acquire()
        try:
            async with session.get(
                url, params=params, proxy=proxy_url, headers=extra_headers
            ) as resp:
                if resp.status in (412, 429):
                    raise _RateLimitError(f"HTTP {resp.status} for {url}")
                if resp.status != 200:
                    raise RuntimeError(f"HTTP {resp.status} for {url}")
                payload = await resp.json(content_type=None)
                if not isinstance(payload, dict):
                    raise RuntimeError(f"Non-JSON-object payload for {url}")
                code = payload.get("code")
                if code in _RATE_LIMIT_CODES:
                    msg = payload.get("message") or payload.get("msg") or ""
                    raise _RateLimitError(f"Bilibili rate-limit code={code} msg={msg}")
                if code != 0 and code not in _PERMANENT_EMPTY_CODES:
                    msg = payload.get("message") or payload.get("msg") or ""
                    raise RuntimeError(f"Bilibili API code={code} msg={msg}")
                return payload
        except _RateLimitError as exc:
            last_err = exc
            rl_delay = (
                RATE_LIMIT_BACKOFF_DELAYS[attempt]
                if attempt < len(RATE_LIMIT_BACKOFF_DELAYS)
                else RATE_LIMIT_BACKOFF_DELAYS[-1]
            )
            delay = rl_delay + random.uniform(0.0, 2.0)
            if rate_limiter is not None:
                await rate_limiter.penalize(delay)
            if attempt < len(backoff_delays):
                await asyncio.sleep(delay)
            else:
                break
        except Exception as exc:
            last_err = exc
            if attempt < len(backoff_delays):
                delay = backoff_delays[attempt] + random.uniform(0.0, 0.5)
                await asyncio.sleep(delay)
            else:
                break

    assert last_err is not None
    raise last_err


async def fetch_master_info(
    session: aiohttp.ClientSession,
    ruid: int,
    *,
    proxy_url: str | None = None,
    extra_headers: dict[str, str] | None = None,
    rate_limiter: _GlobalRateLimiter | None = None,
) -> dict[str, Any] | None:
    """Fetch `uname`, `room_id`, `medal_name`, and `avatar_url` via `Master/info`."""
    try:
        payload = await _fetch_json_with_retry(
            session,
            MASTER_INFO_URL,
            {"uid": int(ruid)},
            proxy_url=proxy_url,
            extra_headers=extra_headers,
            rate_limiter=rate_limiter,
            backoff_delays=(2.0, 6.0),
        )
    except Exception:
        return None

    if payload.get("code") != 0:
        return None

    data = payload.get("data") or {}
    info = data.get("info") or {}
    face = str(info.get("face") or "").strip()
    if face.startswith("http://"):
        face = "https://" + face[7:]
    medal_name = str(data.get("medal_name") or "").strip()
    if not medal_name:
        medal_name = str((data.get("fans_medal_info") or {}).get("medal_name") or "").strip()

    return {
        "ruid": int(ruid),
        "uname": str(info.get("uname") or "").strip(),
        "room_id": int(data.get("room_id") or 0),
        "medal_name": medal_name,
        "avatar_url": face,
    }


async def fetch_streamer_fans(
    session: aiohttp.ClientSession,
    ruid: int,
    salt: bytes,
    *,
    proxy_url: str | None = None,
    extra_headers: dict[str, str] | None = None,
    rate_limiter: _GlobalRateLimiter | None = None,
    jitter_range: tuple[float, float] = JITTER_RANGE,
) -> dict[str, Any]:
    """Paginate `getFansMembersRank` for a single streamer until `data.item` is empty/null.

    Deduplicates in memory by hashed `user_key` keeping max `level`, max `score`,
    and `best_guard(guard_level)`. Raw viewer UIDs and usernames are immediately discarded.
    """
    members: dict[int, dict[str, int]] = {}
    reported_total = 0
    pages_fetched = 0
    detected_medal_name = ""
    had_errors = False
    prev_page_keys: tuple[int, ...] | None = None

    for page in range(1, MAX_PAGES_SAFETY + 1):
        payload = await _fetch_json_with_retry(
            session,
            FANS_RANK_URL,
            {
                "ruid": int(ruid),
                "page": page,
                "page_size": PAGE_SIZE,
                "rank_type": 1,
            },
            proxy_url=proxy_url,
            extra_headers=extra_headers,
            rate_limiter=rate_limiter,
        )

        code = payload.get("code")
        if code in _PERMANENT_EMPTY_CODES:
            break

        data = payload.get("data") or {}
        if not isinstance(data, dict):
            had_errors = True
            break

        num = int(data.get("num") or 0)
        if num > reported_total:
            reported_total = num

        items = data.get("item")
        if not items or not isinstance(items, list):
            break

        pages_fetched += 1
        page_keys_list: list[int] = []

        for item in items:
            if not isinstance(item, dict):
                continue
            raw_uid = item.get("uid")
            if raw_uid is None:
                continue
            try:
                uid_int = int(raw_uid)
            except (TypeError, ValueError):
                continue
            if uid_int <= 0:
                continue

            # Immediately hash raw UID -> signed int64 user_key; never keep raw uid or name
            user_key = hash_uid(uid_int, salt)
            page_keys_list.append(user_key)

            uinfo_medal = item.get("uinfo_medal")
            if not isinstance(uinfo_medal, dict):
                uinfo_medal = {}

            level = int(item.get("level") or uinfo_medal.get("level") or 0)
            score = int(item.get("score") or 0)
            guard_level = best_guard(
                item.get("guard_level") or 0,
                uinfo_medal.get("guard_level") or 0,
            )

            if not detected_medal_name:
                mn = str(item.get("medal_name") or uinfo_medal.get("name") or "").strip()
                if mn:
                    detected_medal_name = mn

            prev = members.get(user_key)
            if prev is None:
                members[user_key] = {
                    "level": level,
                    "score": score,
                    "guard_level": guard_level,
                }
            else:
                if level > prev["level"]:
                    prev["level"] = level
                if score > prev["score"]:
                    prev["score"] = score
                prev["guard_level"] = best_guard(prev["guard_level"], guard_level)

        # Guard against an API quirk that repeats the exact same page indefinitely
        cur_page_keys = tuple(page_keys_list)
        if prev_page_keys is not None and cur_page_keys and cur_page_keys == prev_page_keys:
            had_errors = True
            break
        prev_page_keys = cur_page_keys

        # If no shared global limiter was passed, apply local polite jitter
        if rate_limiter is None:
            lo, hi = jitter_range
            if hi > 0:
                await asyncio.sleep(random.uniform(lo, hi))

    # Flag suspicious partial truncation if API reported a large total but returned <50%
    if reported_total >= 20 and len(members) < reported_total * 0.50:
        had_errors = True

    return {
        "members": members,
        "reported_total": reported_total,
        "pages_fetched": pages_fetched,
        "medal_name": detected_medal_name,
        "had_errors": had_errors,
    }


async def collect_daily_snapshot(
    db_path: str | os.PathLike[str] = DEFAULT_DB_PATH,
    snapshot_date: str | None = None,
    use_proxy: bool = False,
    concurrency: int = 2,
    max_streamers: int = 0,
    ruids_filter: Iterable[int | str] | None = None,
) -> dict[str, Any]:
    """Collect a full or filtered daily lit-fans snapshot into SQLite.

    Returns:
        Summary dict `{snapshot_date, total, success, failed, skipped, total_rows, elapsed_s}`
        (plus helper keys `completed` and `failed_ruids`).
    """
    t0 = time.time()
    snap_date = str(snapshot_date).strip() if snapshot_date else today_cn_str()
    eff_conc = max(1, int(concurrency or 2))
    proxy_url = _resolve_proxy(use_proxy)

    conn = init_db(db_path)
    try:
        salt = get_hash_salt(db_path)
        all_streamers = load_vr_streamers()
        upsert_streamers(conn, all_streamers)

        targets = list(all_streamers)
        if ruids_filter is not None:
            wanted = {int(x) for x in ruids_filter}
            targets = [s for s in targets if s["ruid"] in wanted]
            known_ruids = {s["ruid"] for s in targets}
            for w in sorted(wanted - known_ruids):
                extra = {
                    "ruid": w,
                    "short_name": f"UID:{w}",
                    "en_name": "",
                    "gen": "",
                    "branch": "",
                    "group_id": "old",
                    "status": "现役",
                }
                targets.append(extra)
                upsert_streamers(conn, [extra])

        if max_streamers and int(max_streamers) > 0:
            targets = targets[: int(max_streamers)]

        completed = get_completed_ruids(conn, snap_date)
        prev_stats = get_latest_stats_before(conn, snap_date)

        pending = [s for s in targets if s["ruid"] not in completed]
        skipped_count = len(targets) - len(pending)
        success_count = 0
        total_rows_written = 0

        print(
            f"[FANS] Date={snap_date} | targets={len(targets)} | pending={len(pending)} "
            f"| skipped={skipped_count} | concurrency={eff_conc} | proxy={bool(proxy_url)}",
            flush=True,
        )

        headers = _build_headers()
        timeout = aiohttp.ClientTimeout(total=25, connect=10, sock_read=15)
        connector = aiohttp.TCPConnector(limit=max(4, eff_conc * 2))
        rate_limiter = _GlobalRateLimiter(JITTER_RANGE)

        async with aiohttp.ClientSession(
            timeout=timeout,
            headers=headers,
            connector=connector,
            trust_env=False,
        ) as session:
            extra_headers = await _bootstrap_anonymous_cookies(session, proxy_url=proxy_url)

            async def process_one(
                streamer: dict[str, Any], sem: asyncio.Semaphore, pass_label: str
            ) -> tuple[bool, int, bool]:
                ruid = streamer["ruid"]
                name = streamer["short_name"]
                prev_info = prev_stats.get(ruid)
                prev_lit = prev_info["lit_count"] if prev_info else None

                async with sem:
                    st_t0 = time.time()
                    # Step 1: Sync streamer metadata via Master/info (best-effort & saved immediately)
                    meta = await fetch_master_info(
                        session,
                        ruid,
                        proxy_url=proxy_url,
                        extra_headers=extra_headers,
                        rate_limiter=rate_limiter,
                    )
                    if meta:
                        merged_early = dict(streamer)
                        merged_early.update(
                            {
                                "uname": meta.get("uname") or "",
                                "room_id": meta.get("room_id") or 0,
                                "medal_name": meta.get("medal_name") or "",
                                "avatar_url": meta.get("avatar_url") or "",
                            }
                        )
                        upsert_streamers(conn, [merged_early])

                    # Step 2: Fetch all lit fans-medal pages
                    try:
                        res = await fetch_streamer_fans(
                            session,
                            ruid,
                            salt,
                            proxy_url=proxy_url,
                            extra_headers=extra_headers,
                            rate_limiter=rate_limiter,
                        )
                    except Exception as exc:
                        is_rl = isinstance(exc, _RateLimitError)
                        record_crawl_failure(conn, snap_date, ruid, str(exc))
                        print(
                            f"[FANS][{pass_label}][FAIL] {name}({ruid}): {exc}",
                            file=sys.stderr,
                            flush=True,
                        )
                        return False, 0, is_rl

                    # Backfill medal_name from rank items if Master/info missed it
                    if res.get("medal_name") and not (meta and meta.get("medal_name")):
                        merged_mn = dict(streamer)
                        merged_mn["medal_name"] = res["medal_name"]
                        upsert_streamers(conn, [merged_mn])

                    # Step 3: Persist snapshot with 80%-drop anomaly circuit breaker
                    save_res = save_streamer_snapshot(
                        conn,
                        snap_date,
                        ruid,
                        res["members"],
                        res["reported_total"],
                        res["pages_fetched"],
                        prev_lit,
                        had_errors=bool(res["had_errors"]),
                    )
                    dt = time.time() - st_t0

                    if not save_res["saved"]:
                        print(
                            f"[FANS][{pass_label}][BREAKER] {name}({ruid}): {save_res['error']}",
                            file=sys.stderr,
                            flush=True,
                        )
                        return False, 0, False

                    lit_cnt = save_res["lit_count"]
                    guard_cnt = save_res["guard_count"]
                    warn_tag = ""
                    if prev_lit is not None and prev_lit >= 50 and lit_cnt < prev_lit * 0.20:
                        warn_tag = f" [WARN >80% drop from {prev_lit}, clean API]"
                    print(
                        f"[FANS][{pass_label}][OK] {name}({ruid}): lit={lit_cnt} "
                        f"(reported={res['reported_total']}, guards={guard_cnt}, "
                        f"pages={res['pages_fetched']}, {dt:.1f}s){warn_tag}",
                        flush=True,
                    )
                    return True, lit_cnt, False

            # Pass 1: Concurrent scan of all pending streamers (globally paced)
            failed_pass1: list[dict[str, Any]] = []
            saw_rate_limit = False
            if pending:
                sem1 = asyncio.Semaphore(eff_conc)
                results1 = await asyncio.gather(
                    *(process_one(s, sem1, "P1") for s in pending),
                    return_exceptions=True,
                )
                for streamer, res in zip(pending, results1):
                    if isinstance(res, Exception):
                        record_crawl_failure(conn, snap_date, streamer["ruid"], str(res))
                        failed_pass1.append(streamer)
                    else:
                        ok, rows_cnt, is_rl = res
                        if is_rl:
                            saw_rate_limit = True
                        if ok:
                            success_count += 1
                            total_rows_written += rows_cnt
                        else:
                            failed_pass1.append(streamer)

            # Pass 2: End-of-run delayed sequential retry for any failed streamers
            failed_final: list[dict[str, Any]] = []
            if failed_pass1:
                cooldown = (
                    RATE_LIMIT_RETRY_PASS_COOLDOWN_S
                    if saw_rate_limit
                    else RETRY_PASS_COOLDOWN_S
                )
                print(
                    f"[FANS] Waiting {cooldown:.0f}s before delayed retry pass "
                    f"for {len(failed_pass1)} failed streamer(s)...",
                    flush=True,
                )
                await asyncio.sleep(cooldown)
                sem2 = asyncio.Semaphore(1)
                for streamer in failed_pass1:
                    try:
                        ok, rows_cnt, _ = await process_one(streamer, sem2, "P2")
                    except Exception as exc:
                        record_crawl_failure(conn, snap_date, streamer["ruid"], str(exc))
                        ok, rows_cnt = False, 0
                    if ok:
                        success_count += 1
                        total_rows_written += rows_cnt
                    else:
                        failed_final.append(streamer)

        elapsed_s = round(time.time() - t0, 2)
        summary = {
            "snapshot_date": snap_date,
            "total": len(targets),
            "success": success_count,
            "failed": len(failed_final),
            "skipped": skipped_count,
            "completed": success_count + skipped_count,
            "total_rows": total_rows_written,
            "elapsed_s": elapsed_s,
            "failed_ruids": [s["ruid"] for s in failed_final],
        }
        print(
            f"[FANS] Done date={snap_date} | total={summary['total']} "
            f"| success={summary['success']} | skipped={summary['skipped']} "
            f"| failed={summary['failed']} | rows_written={summary['total_rows']} "
            f"| elapsed={elapsed_s:.1f}s",
            flush=True,
        )
        return summary
    finally:
        conn.close()


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(
        description="Collect daily Bilibili lit fans-medal snapshots for VirtuaReal."
    )
    parser.add_argument("--db", default=str(DEFAULT_DB_PATH), help="SQLite DB path")
    parser.add_argument(
        "--date", default=None, help="Snapshot date YYYY-MM-DD (default: today UTC+8)"
    )
    parser.add_argument(
        "--proxy", action="store_true", help="Use HTTPS_PROXY / HTTP_PROXY env var"
    )
    parser.add_argument(
        "--concurrency", type=int, default=2, help="Concurrent streamers (default: 2)"
    )
    parser.add_argument(
        "--max-streamers", type=int, default=0, help="Limit number of streamers (0 = all)"
    )
    parser.add_argument("--ruids", default="", help="Comma-separated ruid filter")
    args = parser.parse_args()

    ruid_list = [int(x.strip()) for x in args.ruids.split(",") if x.strip()] if args.ruids else None
    asyncio.run(
        collect_daily_snapshot(
            db_path=args.db,
            snapshot_date=args.date,
            use_proxy=args.proxy,
            concurrency=args.concurrency,
            max_streamers=args.max_streamers,
            ruids_filter=ruid_list,
        )
    )
