import argparse
import asyncio
import base64
import csv
import datetime
import gzip
import io
import json
import math
import os
import statistics
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_DIR = SCRIPT_DIR.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from vr_lexicon import VR_BILIBILI_MIDS, compile_external, compile_roster

TZ_CN = datetime.timezone(datetime.timedelta(hours=8))
SCHEMA_VERSION = 2
CACHE_PATH = REPO_DIR / "cache" / "thread_store.json.gz"
DATA_JSON_PATH = REPO_DIR / "data.json"
USERS_ALL_JSON_PATH = REPO_DIR / "users_all.json"
AVATARS_JSON_PATH = REPO_DIR / "avatars.json"
STREAMER_AVATARS_JSON_PATH = REPO_DIR / "streamer_avatars.json"
CSV_PATH = REPO_DIR / "vr_dhi_rankings.csv"
USERS_CSV_PATH = REPO_DIR / "vr_uai_users.csv"


def match_entities(text, compiled):
    if not text:
        return {}
    res = {}
    for entry in compiled:
        cnt = 0
        for pat, _ in entry["compiled"]:
            ms = pat.findall(text)
            if ms:
                cnt += len(ms)
        if cnt > 0:
            res[entry["id"]] = cnt
    return res


def update_user_registry(users_reg, uid, uname, ulvl=0, portrait=""):
    if not uid:
        return
    k = str(uid)
    clean_name = (uname or "").strip()
    ulvl = int(ulvl or 0)
    clean_p = (portrait or "").strip()
    prev = users_reg.get(k)
    if prev is None:
        users_reg[k] = [clean_name or f"UID:{uid}", ulvl, clean_p] if clean_p else [clean_name or f"UID:{uid}", ulvl]
    else:
        if clean_name and (not prev[0] or prev[0].startswith("UID:") or len(clean_name) > 0):
            prev[0] = clean_name
        if ulvl > prev[1]:
            prev[1] = ulvl
        if clean_p:
            if len(prev) >= 3:
                prev[2] = clean_p
            else:
                prev.append(clean_p)


def extract_thread_record(t_meta, posts, roster, ext_roster, users_reg):
    """Extract compact entity-matched & user-activity record (schema v2) for a single thread."""
    aid = int(t_meta.get("aid") or 0)
    update_user_registry(users_reg, aid, t_meta.get("aname", ""), t_meta.get("alvl", 0), t_meta.get("ap", ""))

    f1_text = ""
    for p in posts:
        if p["floor"] == 1:
            f1_text = p["text"]
            if p.get("uid"):
                update_user_registry(users_reg, int(p["uid"]), p.get("uname", ""), p.get("ulvl", 0), p.get("up", ""))
            break
    op_text = (t_meta["title"] + "\n" + (f1_text or t_meta.get("text", ""))).strip()
    op_hits = match_entities(op_text, roster)
    ext_op = list(match_entities(op_text, ext_roster).keys())

    floors_cnt = 0
    lzl_cnt = 0
    # per-user stats inside this thread: uid -> [floor_cnt, lzl_cnt, agree_sum, set_of_day_epochs]
    u_map = {}
    events = []      # [uid, ts, agree, is_lzl(0/1), hits_dict]
    ext_events = []  # [eid, uid, ts]

    def record_u(uid, is_lzl, agree, ts):
        if not uid:
            return
        day_ep = int(ts // 86400) * 86400 if ts > 0 else 0
        rec = u_map.get(uid)
        if rec is None:
            rec = [0, 0, 0, set()]
            u_map[uid] = rec
        if is_lzl:
            rec[1] += 1
        else:
            rec[0] += 1
            rec[2] += int(agree or 0)
        if day_ep:
            rec[3].add(day_ep)

    for p in posts:
        if p["floor"] == 1:
            for c in p.get("comments", []):
                lzl_cnt += 1
                uid = int(c.get("uid") or 0)
                cts = int(c.get("t") or t_meta["ct"])
                update_user_registry(users_reg, uid, c.get("uname", ""), 0, c.get("up", ""))
                record_u(uid, True, 0, cts)
                ch = match_entities(c.get("text", ""), roster)
                if ch:
                    events.append([uid, cts, 0, 1, ch])
                for eid in match_entities(c.get("text", ""), ext_roster):
                    ext_events.append([eid, uid, cts])
            continue

        floors_cnt += 1
        uid = int(p.get("uid") or 0)
        pts = int(p.get("t") or t_meta["ct"])
        ag = int(p.get("agree") or 0)
        update_user_registry(users_reg, uid, p.get("uname", ""), p.get("ulvl", 0), p.get("up", ""))
        record_u(uid, False, ag, pts)
        ph = match_entities(p.get("text", ""), roster)
        if ph:
            events.append([uid, pts, ag, 0, ph])
        for eid in match_entities(p.get("text", ""), ext_roster):
            ext_events.append([eid, uid, pts])

        for c in p.get("comments", []):
            lzl_cnt += 1
            cuid = int(c.get("uid") or 0)
            cts = int(c.get("t") or pts)
            update_user_registry(users_reg, cuid, c.get("uname", ""), 0, c.get("up", ""))
            record_u(cuid, True, 0, cts)
            ch = match_entities(c.get("text", ""), roster)
            if ch:
                events.append([cuid, cts, 0, 1, ch])
            for eid in match_entities(c.get("text", ""), ext_roster):
                ext_events.append([eid, cuid, cts])

    # Compact list: [uid, floor_cnt, lzl_cnt, agree_sum, sorted_day_epochs]
    reply_stats = [
        [uid, v[0], v[1], v[2], sorted(v[3])]
        for uid, v in u_map.items()
    ]

    return {
        "tid": int(t_meta["tid"]),
        "title": t_meta["title"],
        "ct": int(t_meta["ct"]),
        "lt": int(t_meta["lt"]),
        "rep": int(t_meta["rep"]),
        "view": int(t_meta["view"]),
        "ag": int(t_meta["ag"]),
        "aid": aid,
        "top": bool(t_meta["top"]),
        "fetched_rep": int(t_meta["rep"]) if posts else 0,
        "fetched_lt": int(t_meta["lt"]) if posts else 0,
        "has_posts": bool(posts),
        "op_hits": op_hits,
        "ext_op": ext_op,
        "floors": floors_cnt,
        "lzl": lzl_cnt,
        "reply_stats": reply_stats,
        "events": events,
        "ext_events": ext_events,
    }


def serialize_tieba_thread(t):
    return {
        "tid": int(t.tid),
        "title": t.title or "",
        "text": t.text or "",
        "ct": int(t.create_time or 0),
        "lt": int(t.last_time or 0),
        "rep": int(t.reply_num or 0),
        "view": int(t.view_num or 0),
        "ag": int(t.agree or 0),
        "aid": int(t.user.user_id or 0) if t.user else 0,
        "aname": (t.user.nick_name or t.user.user_name or "") if t.user else "",
        "alvl": int(t.user.level or 0) if t.user else 0,
        "ap": (getattr(t.user, "portrait", "") or "") if t.user else "",
        "top": bool(t.is_top),
    }


def serialize_tieba_post(p):
    return {
        "pid": int(p.pid or 0),
        "floor": int(p.floor or 0),
        "uid": int(p.user.user_id or 0) if p.user else 0,
        "uname": (p.user.nick_name or p.user.user_name or "") if p.user else "",
        "ulvl": int(p.user.level or 0) if p.user else 0,
        "up": (getattr(p.user, "portrait", "") or "") if p.user else "",
        "t": int(p.create_time or 0),
        "agree": int(p.agree or 0),
        "rnum": int(p.reply_num or 0),
        "text": p.text or "",
        "comments": [
            {
                "cid": int(c.pid or 0),
                "uid": int(c.user.user_id or 0) if c.user else 0,
                "uname": (c.user.nick_name or c.user.user_name or "") if c.user else "",
                "up": (getattr(c.user, "portrait", "") or "") if c.user else "",
                "t": int(c.create_time or 0),
                "text": c.text or "",
            }
            for c in (p.comments or [])
        ],
    }


async def fetch_one_thread_posts(client, sem, tid):
    p1 = None
    for attempt in range(4):
        async with sem:
            p1 = await client.get_posts(tid, pn=1, rn=30, with_comments=True, comment_rn=10)
        if not p1.err:
            break
        await asyncio.sleep(0.6 * (attempt + 1))

    if p1 is None or p1.err:
        return None, str(p1.err if p1 else "None")

    all_posts = [serialize_tieba_post(p) for p in p1.objs]
    total_page = int(p1.page.total_page or 1)
    max_pn = min(total_page, 50)

    if max_pn > 1:
        async def get_page(pn):
            for attempt in range(3):
                async with sem:
                    res = await client.get_posts(tid, pn=pn, rn=30, with_comments=True, comment_rn=10)
                if not res.err:
                    return res
                await asyncio.sleep(0.5 * (attempt + 1))
            return res

        extra_pages = await asyncio.gather(*(get_page(pn) for pn in range(2, max_pn + 1)))
        seen_pids = {p["pid"] for p in all_posts}
        for ep in extra_pages:
            if ep and not ep.err:
                for p in ep.objs:
                    sp = serialize_tieba_post(p)
                    if sp["pid"] not in seen_pids:
                        seen_pids.add(sp["pid"])
                        all_posts.append(sp)

    lzl_targets = [p for p in all_posts if p["rnum"] > len(p["comments"]) and p["rnum"] > 10]
    if lzl_targets:
        lzl_targets.sort(key=lambda x: x["rnum"], reverse=True)
        for p in lzl_targets[:20]:
            max_cpn = min((p["rnum"] + 9) // 10, 8)
            existing_cids = {c["cid"] for c in p["comments"]}
            for cpn in range(2, max_cpn + 1):
                async with sem:
                    cres = await client.get_comments(tid, p["pid"], pn=cpn)
                if cres.err or not cres.objs:
                    break
                for c in cres.objs:
                    cid = int(c.pid or 0)
                    if cid not in existing_cids:
                        existing_cids.add(cid)
                        p["comments"].append({
                            "cid": cid,
                            "uid": int(c.user.user_id or 0) if c.user else 0,
                            "uname": (c.user.nick_name or c.user.user_name or "") if c.user else "",
                            "t": int(c.create_time or 0),
                            "text": c.text or "",
                        })

    return all_posts, None


async def sync_tieba(store, roster, ext_roster, *, full=False, use_proxy=False, concurrency=16):
    import aiotieba

    now_ts = int(time.time())
    cutoff_30d = now_ts - 30 * 86400
    last_sync_ts = int(store.get("last_sync_ts") or 0)
    threads_dict = store.setdefault("threads", {})
    users_reg = store.setdefault("users", {})

    schema_ok = int(store.get("schema_version") or 0) == SCHEMA_VERSION
    is_incremental = (not full) and schema_ok and (len(threads_dict) >= 500) and (last_sync_ts > now_ts - 25 * 86400)
    if not is_incremental and not schema_ok and len(threads_dict) > 0:
        print(f"[SYNC] Cache schema mismatch (got {store.get('schema_version')}, need {SCHEMA_VERSION}); running full rebuild.", flush=True)
        threads_dict.clear()
        users_reg.clear()

    mode_label = "INCREMENTAL" if is_incremental else "FULL_BOOTSTRAP"
    print(f"[SYNC] Mode={mode_label} | existing_cached={len(threads_dict)} | users_reg={len(users_reg)} | proxy={use_proxy}", flush=True)

    tc = aiotieba.TimeoutConfig(http_acquire_conn=20, http_read=15, http_connect=10)
    sem = asyncio.Semaphore(concurrency)

    async with aiotieba.Client(proxy=use_proxy, timeout=tc) as client:
        print("[SYNC] Running connectivity smoke test on vr信...", flush=True)
        probe = await client.get_threads("vr信", pn=1, rn=30, sort=aiotieba.ThreadSortType.REPLY)
        if probe.err or not probe.objs:
            raise RuntimeError(f"Smoke test failed on get_threads('vr信'): err={probe.err}, objs={len(probe.objs)}")
        print(f"[SYNC] Smoke test get_threads OK: got {len(probe.objs)} threads (forum={probe.forum.fname}, fid={probe.forum.fid})", flush=True)

        sample_t = next((t for t in probe.objs if not t.is_top and t.reply_num > 0), None)
        if sample_t:
            p_probe = await client.get_posts(sample_t.tid, pn=1, rn=30, with_comments=True, comment_rn=4)
            if p_probe.err or not p_probe.objs:
                raise RuntimeError(f"Smoke test failed on get_posts({sample_t.tid}): err={p_probe.err}")
            print(f"[SYNC] Smoke test get_posts OK: tid={sample_t.tid}, floors={len(p_probe.objs)}", flush=True)

        seen_metas = {}

        if is_incremental:
            sync_floor = last_sync_ts - 3600
            for pn in range(1, 35):
                ts = None
                for attempt in range(3):
                    ts = await client.get_threads("vr信", pn=pn, rn=100, sort=aiotieba.ThreadSortType.REPLY)
                    if not ts.err and ts.objs:
                        break
                    await asyncio.sleep(1.0 * (attempt + 1))
                if not ts or ts.err or not ts.objs:
                    break
                non_top = [t for t in ts.objs if not t.is_top and t.last_time]
                for t in ts.objs:
                    if not t.is_top:
                        m = serialize_tieba_thread(t)
                        seen_metas[m["tid"]] = m
                max_lt = max((t.last_time for t in non_top), default=0)
                min_lt = min((t.last_time for t in non_top), default=0)
                print(f"[SYNC] REPLY pn={pn:2d}: objs={len(ts.objs)} lt=[{min_lt}..{max_lt}] target>={sync_floor}", flush=True)
                if max_lt < sync_floor:
                    break
                await asyncio.sleep(0.15)

            for pn in range(1, 4):
                ts = await client.get_threads("vr信", pn=pn, rn=100, sort=aiotieba.ThreadSortType.CREATE)
                if not ts.err and ts.objs:
                    for t in ts.objs:
                        if not t.is_top:
                            m = serialize_tieba_thread(t)
                            seen_metas.setdefault(m["tid"], m)
                await asyncio.sleep(0.15)
        else:
            consecutive_old = 0
            for pn in range(1, 100):
                ts = None
                for attempt in range(3):
                    ts = await client.get_threads("vr信", pn=pn, rn=100, sort=aiotieba.ThreadSortType.CREATE)
                    if not ts.err and ts.objs:
                        break
                    await asyncio.sleep(1.0 * (attempt + 1))
                if not ts or ts.err or not ts.objs:
                    break
                in_win = 0
                for t in ts.objs:
                    if t.is_top:
                        continue
                    m = serialize_tieba_thread(t)
                    if m["ct"] >= cutoff_30d or m["lt"] >= cutoff_30d:
                        seen_metas[m["tid"]] = m
                    if m["ct"] >= cutoff_30d:
                        in_win += 1
                if pn % 5 == 0 or pn <= 2 or in_win == 0:
                    print(f"[SYNC] CREATE pn={pn:2d}: objs={len(ts.objs)} in_win={in_win} total={len(seen_metas)}", flush=True)
                if in_win == 0:
                    consecutive_old += 1
                    if consecutive_old >= 2:
                        break
                else:
                    consecutive_old = 0
                await asyncio.sleep(0.15)

            for pn in range(1, 12):
                ts = await client.get_threads("vr信", pn=pn, rn=100, sort=aiotieba.ThreadSortType.REPLY)
                if not ts.err and ts.objs:
                    for t in ts.objs:
                        if not t.is_top and t.last_time >= cutoff_30d:
                            m = serialize_tieba_thread(t)
                            seen_metas.setdefault(m["tid"], m)
                await asyncio.sleep(0.15)

        to_fetch = []
        zero_rep_updated = 0
        for tid, m in seen_metas.items():
            key = str(tid)
            old = threads_dict.get(key)
            update_user_registry(users_reg, m["aid"], m.get("aname", ""), m.get("alvl", 0))
            if m["rep"] == 0:
                threads_dict[key] = extract_thread_record(m, [], roster, ext_roster, users_reg)
                zero_rep_updated += 1
                continue
            needs_fetch = (
                old is None
                or (not old.get("has_posts"))
                or (m["rep"] > int(old.get("fetched_rep") or 0))
                or (m["lt"] > int(old.get("fetched_lt") or 0))
            )
            if needs_fetch:
                to_fetch.append(m)
            else:
                old["view"] = max(int(old.get("view") or 0), m["view"])
                old["ag"] = max(int(old.get("ag") or 0), m["ag"])
                old["lt"] = max(int(old.get("lt") or 0), m["lt"])

        to_fetch.sort(key=lambda x: x["rep"], reverse=True)
        print(f"[SYNC] Threads seen={len(seen_metas)} | zero_reply_updated={zero_rep_updated} | to_fetch_posts={len(to_fetch)}", flush=True)

        fetched_ok = 0
        fetched_err = 0
        t0 = time.time()
        chunk_size = 80
        for i in range(0, len(to_fetch), chunk_size):
            chunk = to_fetch[i : i + chunk_size]
            results = await asyncio.gather(*(fetch_one_thread_posts(client, sem, m["tid"]) for m in chunk))
            for m, (posts, err) in zip(chunk, results):
                if err or posts is None:
                    fetched_err += 1
                else:
                    threads_dict[str(m["tid"])] = extract_thread_record(m, posts, roster, ext_roster, users_reg)
                    fetched_ok += 1
            if to_fetch:
                dt = time.time() - t0
                print(f"[SYNC] Posts progress: {i + len(chunk)}/{len(to_fetch)} (ok={fetched_ok}, err={fetched_err}, {dt:.1f}s)", flush=True)

    # Prune threads older than 32 days & drop orphan users
    prune_cutoff = now_ts - 32 * 86400
    before_prune = len(threads_dict)
    active_uid_keys = set()
    for key in list(threads_dict.keys()):
        rec = threads_dict[key]
        if rec["ct"] < prune_cutoff and rec["lt"] < prune_cutoff:
            del threads_dict[key]
        else:
            if rec["aid"]:
                active_uid_keys.add(str(rec["aid"]))
            for rs in rec.get("reply_stats", []):
                active_uid_keys.add(str(rs[0]))
    for uk in list(users_reg.keys()):
        if uk not in active_uid_keys:
            del users_reg[uk]
    print(f"[SYNC] Pruned {before_prune - len(threads_dict)} expired threads. Active cache={len(threads_dict)}, users={len(users_reg)}", flush=True)

    store["schema_version"] = SCHEMA_VERSION
    store["last_sync_ts"] = now_ts
    return store


def seed_store_from_local_raw(raw_dir, roster, ext_roster, end_ts=None):
    raw_dir = Path(raw_dir)
    threads_raw = [json.loads(l) for l in open(raw_dir / "threads_raw.jsonl", encoding="utf-8")]
    posts_by_tid = {}
    with open(raw_dir / "posts_full.jsonl", encoding="utf-8") as f:
        for line in f:
            d = json.loads(line)
            if not d.get("err"):
                posts_by_tid[int(d["tid"])] = d["posts"]

    threads_dict = {}
    users_reg = {}
    max_ts = 0
    for t in threads_raw:
        if t.get("is_top"):
            continue
        m = {
            "tid": int(t["tid"]),
            "title": t.get("title") or "",
            "text": t.get("text") or "",
            "ct": int(t.get("create_time") or 0),
            "lt": int(t.get("last_time") or 0),
            "rep": int(t.get("reply_num") or 0),
            "view": int(t.get("view_num") or 0),
            "ag": int(t.get("agree") or 0),
            "aid": int(t.get("author_id") or 0),
            "aname": t.get("author_name") or "",
            "alvl": int(t.get("author_level") or 0),
            "ap": t.get("author_portrait") or "",
            "top": False,
        }
        max_ts = max(max_ts, m["ct"], m["lt"])
        posts = posts_by_tid.get(m["tid"], [])
        threads_dict[str(m["tid"])] = extract_thread_record(m, posts, roster, ext_roster, users_reg)

    sync_ts = int(end_ts) if end_ts else max_ts
    print(f"[SEED] Built v2 store with {len(threads_dict)} threads, {len(users_reg)} users, last_sync_ts={sync_ts}", flush=True)
    return {"schema_version": SCHEMA_VERSION, "last_sync_ts": sync_ts, "threads": threads_dict, "users": users_reg}


def spearman_corr(xs, ys):
    n = len(xs)
    if n < 2:
        return 0.0
    def to_ranks(arr):
        order = sorted(range(n), key=lambda i: arr[i])
        ranks = [0.0] * n
        i = 0
        while i < n:
            j = i
            while j + 1 < n and arr[order[j + 1]] == arr[order[i]]:
                j += 1
            avg_r = (i + j) / 2.0 + 1.0
            for k in range(i, j + 1):
                ranks[order[k]] = avg_r
            i = j + 1
        return ranks
    rx, ry = to_ranks(xs), to_ranks(ys)
    mx, my = sum(rx) / n, sum(ry) / n
    num = sum((a - mx) * (b - my) for a, b in zip(rx, ry))
    den = math.sqrt(sum((a - mx) ** 2 for a in rx) * sum((b - my) ** 2 for b in ry))
    return num / den if den > 0 else 0.0


def entropy_weights(matrix):
    keys = list(matrix[0].keys())
    n = len(matrix)
    norm = {k: [] for k in keys}
    for k in keys:
        vals = [row[k] for row in matrix]
        lo, hi = min(vals), max(vals)
        span = hi - lo if hi > lo else 1.0
        norm[k] = [(v - lo) / span for v in vals]
    d_j = {}
    for k in keys:
        s = sum(norm[k])
        if s == 0:
            d_j[k] = 0.0
            continue
        e = 0.0
        for v in norm[k]:
            p = v / s
            if p > 0:
                e -= p * math.log(p)
        e /= math.log(n)
        d_j[k] = max(0.0, 1.0 - e)
    tot = sum(d_j.values()) or 1.0
    return {k: d_j[k] / tot for k in keys}


def compute_dashboard_outputs(store, roster, ext_roster, end_ts=None):
    end_ts = int(end_ts or store["last_sync_ts"])
    start_ts = end_ts - 30 * 86400
    recent7_ts = end_ts - 7 * 86400
    prev7_ts = end_ts - 14 * 86400

    end_dt = datetime.datetime.fromtimestamp(end_ts, TZ_CN)
    start_dt = datetime.datetime.fromtimestamp(start_ts, TZ_CN)

    def rolling_day_bin(ts):
        if ts < start_ts:
            return 0
        b = int((ts - start_ts) // 86400)
        return min(max(b, 0), 29)

    def bin_to_label(b):
        return (start_dt + datetime.timedelta(days=b + 1)).strftime("%m-%d")

    users_reg = store.get("users", {})
    meta_by_id = {e["id"]: {k: e[k] for k in ("id", "en", "branch", "gen", "status")} for e in roster}
    all_records = list(store["threads"].values())
    month_threads = [r for r in all_records if start_ts <= r["ct"] <= end_ts and not r.get("top")]
    older_active = [r for r in all_records if r["ct"] < start_ts and r["lt"] >= start_ts and not r.get("top") and r.get("has_posts")]

    # Streamer accumulators
    stats = {
        e["id"]: {
            "raw_op_threads": 0,
            "solo_threads": 0,
            "primary_threads_frac": 0.0,
            "author_thread_counts": Counter(),
            "raw_reply_mentions": 0,
            "organic_reply_mentions": 0.0,
            "implicit_topic_replies": 0.0,
            "unique_users_all": set(),
            "unique_users_explicit": set(),
            "unique_authors": set(),
            "topic_replies_sum": 0.0,
            "topic_views_sum": 0.0,
            "topic_agree_sum": 0.0,
            "eng_score_raw": 0.0,
            "daily_bins": Counter(),
            "recent7_activity": 0.0,
            "prev7_activity": 0.0,
            "top_threads": [],
            "co_mentions": Counter(),
            "mega_poll_mentions": 0,
        }
        for e in roster
    }
    ext_stats = {e["id"]: {"threads": 0, "replies": 0, "uids": set()} for e in ext_roster}

    # User activity & streamer affinity accumulators
    # uid -> dict
    user_stats = defaultdict(lambda: {
        "threads": 0,
        "floors": 0,
        "lzl": 0,
        "capped_replies": 0.0,      # per-thread capped replies (anti single-thread spam)
        "unique_tids": set(),
        "thread_replies_recv": 0,
        "thread_views_recv": 0,
        "agree_recv": 0,
        "impact_raw": 0.0,
        "daily_bins": Counter(),    # bin 0..29 -> weighted user activity
        "recent7": 0.0,
        "prev7": 0.0,
        "top_threads": [],          # (rep, view, tid, title, day_str)
        # Per-streamer affinity: sid -> [op_w, explicit_mentions, implicit_replies, total_affinity_score, set_of_days]
        "affinity": defaultdict(lambda: [0.0, 0, 0.0, 0.0, set()]),
    })

    total_floors_scanned = 0
    total_lzl_scanned = 0
    all_uids = set()
    mega_poll_count = 0
    daily_forum_threads = Counter()
    daily_forum_replies = Counter()

    for rec in month_threads:
        tid = rec["tid"]
        b_t = rolling_day_bin(rec["ct"])
        t_is_recent7 = rec["ct"] >= recent7_ts
        t_is_prev7 = prev7_ts <= rec["ct"] < recent7_ts
        t_day_str = datetime.datetime.fromtimestamp(rec["ct"], TZ_CN).strftime("%m-%d")

        daily_forum_threads[b_t] += 1
        daily_forum_replies[b_t] += rec["rep"]
        total_floors_scanned += rec["floors"]
        total_lzl_scanned += rec["lzl"]

        aid = rec["aid"]
        if aid:
            all_uids.add(aid)
            ust = user_stats[aid]
            ust["threads"] += 1
            ust["unique_tids"].add(tid)
            ust["thread_replies_recv"] += rec["rep"]
            ust["thread_views_recv"] += rec["view"]
            ust["agree_recv"] += rec["ag"]
            t_imp = math.log1p(rec["rep"]) + 0.50 * math.log1p(rec["ag"]) + 0.25 * math.log1p(rec["view"] / 10.0)
            ust["impact_raw"] += t_imp
            ust["daily_bins"][b_t] += 2.5
            if t_is_recent7:
                ust["recent7"] += 2.5
            elif t_is_prev7:
                ust["prev7"] += 2.5
            ust["top_threads"].append((rec["rep"], rec["view"], tid, rec["title"], t_day_str))

        # Reply-level user stats from reply_stats
        reply_uids_set = set()
        for u_entry in rec.get("reply_stats", []):
            uid, f_cnt, l_cnt, ag_sum, day_epochs = u_entry
            if not uid:
                continue
            all_uids.add(uid)
            reply_uids_set.add(uid)
            ust = user_stats[uid]
            ust["floors"] += f_cnt
            ust["lzl"] += l_cnt
            # Per-thread cap of 10 effective replies so 1 mega-water thread doesn't ruin UAI
            eff_r = min(10.0, f_cnt + 0.7 * l_cnt)
            ust["capped_replies"] += eff_r
            ust["unique_tids"].add(tid)
            ust["agree_recv"] += ag_sum
            if ag_sum > 0:
                ust["impact_raw"] += 0.45 * math.log1p(ag_sum)
            if day_epochs:
                per_day_w = eff_r / len(day_epochs)
                for dep in day_epochs:
                    bp = rolling_day_bin(dep + 43200) if dep >= start_ts - 86400 else b_t
                    ust["daily_bins"][bp] += per_day_w
                    if dep + 43200 >= recent7_ts:
                        ust["recent7"] += per_day_w
                    elif prev7_ts <= dep + 43200 < recent7_ts:
                        ust["prev7"] += per_day_w
            else:
                ust["daily_bins"][b_t] += eff_r

        op_hits = rec["op_hits"]
        for eid in rec["ext_op"]:
            if eid in ext_stats:
                ext_stats[eid]["threads"] += 1
                if aid:
                    ext_stats[eid]["uids"].add(aid)
        for eid, uid, _ in rec["ext_events"]:
            if eid in ext_stats:
                ext_stats[eid]["replies"] += 1
                if uid:
                    ext_stats[eid]["uids"].add(uid)

        thread_explicit_streamers = set(op_hits.keys())
        for _, _, _, _, r_hits in rec["events"]:
            thread_explicit_streamers.update(r_hits.keys())

        is_mega_poll = (
            (len(op_hits) == 0 and len(thread_explicit_streamers) >= 10)
            or (len(op_hits) >= 8)
            or ("香草榜" in rec["title"] and rec["rep"] >= 100)
        )
        if is_mega_poll:
            mega_poll_count += 1

        k_op = len(op_hits)
        primary_sids = list(op_hits.keys()) if (1 <= k_op <= 4 and not is_mega_poll) else []
        if k_op > 0:
            for sid in op_hits:
                if sid not in stats:
                    continue
                st = stats[sid]
                st["raw_op_threads"] += 1
                if aid:
                    st["unique_authors"].add(aid)
                    st["unique_users_explicit"].add(aid)
                    st["unique_users_all"].add(aid)
                if k_op == 1:
                    st["solo_threads"] += 1
                for other in op_hits:
                    if other != sid:
                        st["co_mentions"][other] += 1

        if primary_sids:
            tot_op_cnt = sum(op_hits[s] for s in primary_sids)
            for sid in primary_sids:
                if sid not in stats:
                    continue
                w = (0.5 / len(primary_sids)) + 0.5 * (op_hits[sid] / tot_op_cnt)
                st = stats[sid]
                st["primary_threads_frac"] += w
                if aid:
                    st["author_thread_counts"][aid] += w
                    # User -> Streamer OP affinity (strong signal: 3.0 * share per topic thread!)
                    aff = user_stats[aid]["affinity"][sid]
                    aff[0] += w
                    aff[3] += 3.0 * w
                    aff[4].add(b_t)
                st["topic_replies_sum"] += w * rec["rep"]
                st["topic_views_sum"] += w * rec["view"]
                st["topic_agree_sum"] += w * rec["ag"]
                thread_eng = (
                    math.log1p(rec["rep"])
                    + 0.50 * math.log1p(rec["ag"])
                    + 0.30 * math.log1p(rec["view"] / 10.0)
                )
                st["eng_score_raw"] += w * thread_eng
                act = w * (1.0 + 0.25 * math.log1p(rec["rep"]))
                st["daily_bins"][b_t] += act
                if t_is_recent7:
                    st["recent7_activity"] += act
                elif t_is_prev7:
                    st["prev7_activity"] += act
                if k_op <= 2:
                    st["top_threads"].append((rec["rep"], rec["view"], tid, rec["title"], t_day_str))

        user_mention_in_thread = Counter()
        thread_mention_cap = Counter()
        explicit_floor_cnt = 0
        explicit_lzl_cnt = 0
        explicit_uid_in_thread = set()

        for uid, pts, agree, is_lzl_int, r_hits in rec["events"]:
            is_lzl = bool(is_lzl_int)
            if is_lzl:
                explicit_lzl_cnt += 1
            else:
                explicit_floor_cnt += 1
            b_p = rolling_day_bin(pts) if pts >= start_ts else b_t
            p_recent7 = pts >= recent7_ts
            p_prev7 = prev7_ts <= pts < recent7_ts
            if uid:
                explicit_uid_in_thread.add(uid)
            for sid in r_hits:
                if sid not in stats:
                    continue
                st = stats[sid]
                st["raw_reply_mentions"] += 1
                if is_mega_poll:
                    st["mega_poll_mentions"] += 1
                if uid:
                    st["unique_users_explicit"].add(uid)
                    st["unique_users_all"].add(uid)
                user_mention_in_thread[(uid, sid)] += 1
                if user_mention_in_thread[(uid, sid)] <= 2:
                    base_w = 0.7 if is_lzl else 1.0
                    if is_mega_poll:
                        if thread_mention_cap[sid] < 25:
                            st["organic_reply_mentions"] += base_w * 0.35
                            thread_mention_cap[sid] += 1
                        if uid:
                            aff = user_stats[uid]["affinity"][sid]
                            aff[1] += 1
                            aff[3] += 0.35 * base_w
                            aff[4].add(b_p)
                    else:
                        st["organic_reply_mentions"] += base_w
                        st["daily_bins"][b_p] += 0.2 * base_w
                        if p_recent7:
                            st["recent7_activity"] += 0.2 * base_w
                        elif p_prev7:
                            st["prev7_activity"] += 0.2 * base_w
                        if uid:
                            aff = user_stats[uid]["affinity"][sid]
                            aff[1] += 1
                            aff[3] += 1.0 * base_w
                            aff[4].add(b_p)
                if sid not in primary_sids and not is_mega_poll and agree > 0:
                    st["eng_score_raw"] += 0.25 * math.log1p(agree)
                for other in r_hits:
                    if other != sid:
                        st["co_mentions"][other] += 1

        # Implicit topic credit for focused threads (1 or 2 subjects)
        if len(primary_sids) in (1, 2):
            share = 1.0 if len(primary_sids) == 1 else 0.5
            imp_floors = max(0, rec["floors"] - explicit_floor_cnt)
            imp_lzl = max(0, rec["lzl"] - explicit_lzl_cnt)
            imp_val = share * (imp_floors + 0.7 * imp_lzl)
            for sid in primary_sids:
                if sid in stats:
                    stats[sid]["implicit_topic_replies"] += imp_val
                    stats[sid]["unique_users_all"].update(reply_uids_set)
            # Also grant implicit participation affinity to commenters in focused threads
            for u_entry in rec.get("reply_stats", []):
                uid, f_cnt, l_cnt, _, day_epochs = u_entry
                if not uid or uid in explicit_uid_in_thread:
                    continue
                eff_imp = min(4.0, f_cnt + 0.7 * l_cnt) * share
                bp = rolling_day_bin(day_epochs[0] + 43200) if day_epochs else b_t
                for sid in primary_sids:
                    if sid in stats:
                        aff = user_stats[uid]["affinity"][sid]
                        aff[2] += eff_imp
                        aff[3] += 0.50 * eff_imp
                        aff[4].add(bp)

    # Older active threads' recent replies
    older_replies_added = 0
    for rec in older_active:
        for uid, pts, _, is_lzl_int, r_hits in rec["events"]:
            if start_ts <= pts <= end_ts:
                older_replies_added += 1
                b_p = rolling_day_bin(pts)
                base_w = 0.7 if is_lzl_int else 1.0
                if uid:
                    ust = user_stats[uid]
                    if is_lzl_int:
                        ust["lzl"] += 1
                    else:
                        ust["floors"] += 1
                    ust["capped_replies"] += base_w
                    ust["unique_tids"].add(rec["tid"])
                    ust["daily_bins"][b_p] += base_w
                for sid in r_hits:
                    if sid in stats:
                        stats[sid]["raw_reply_mentions"] += 1
                        stats[sid]["organic_reply_mentions"] += base_w
                        if uid:
                            stats[sid]["unique_users_explicit"].add(uid)
                            stats[sid]["unique_users_all"].add(uid)
                            aff = user_stats[uid]["affinity"][sid]
                            aff[1] += 1
                            aff[3] += 1.0 * base_w
                            aff[4].add(b_p)
                        stats[sid]["daily_bins"][b_p] += 0.2 * base_w

    # =====================================================================
    # PART A: Compute VR-UAI (User Activity Index, 0-100) + Streamer Preference
    # =====================================================================
    user_rows = []
    # Also build streamer -> list of devoted users
    streamer_fans_raw = defaultdict(list)

    for uid, ust in user_stats.items():
        if not uid:
            continue
        total_msgs = ust["threads"] + ust["floors"] + ust["lzl"]
        if total_msgs < 1:
            continue

        u_info = users_reg.get(str(uid), [f"UID:{uid}", 0])
        uname = u_info[0] or f"UID:{uid}"
        ulvl = int(u_info[1] or 0)

        active_days = sum(1 for b in range(30) if ust["daily_bins"][b] >= 0.5)
        tot_day_v = sum(ust["daily_bins"].values())
        if tot_day_v > 0 and len(ust["daily_bins"]) > 1:
            shannon = -sum((v / tot_day_v) * math.log(v / tot_day_v) for v in ust["daily_bins"].values() if v > 0)
            norm_entropy = shannon / math.log(30.0)
        else:
            norm_entropy = 0.0
        persist_raw = 0.60 * (active_days / 30.0) + 0.40 * norm_entropy

        # Streamer preference profile for this user
        aff_items = []
        tot_aff = 0.0
        for sid, a in ust["affinity"].items():
            # a = [op_w, explicit_mentions, implicit_replies, total_affinity_score, days_set]
            if a[3] > 0:
                tot_aff += a[3]
                aff_items.append((sid, a[0], a[1], a[2], a[3], len(a[4])))
        aff_items.sort(key=lambda x: x[4], reverse=True)

        prefs = []
        top_sid = "综合/无明显单推"
        top_share = 0.0
        hhi = 0.0
        if tot_aff > 0 and aff_items:
            top_sid = aff_items[0][0]
            top_share = aff_items[0][4] / tot_aff
            hhi = sum((x[4] / tot_aff) ** 2 for x in aff_items)
            for sid, op_w, exp_m, imp_r, score, d_cnt in aff_items[:5]:
                prefs.append({
                    "id": sid,
                    "pct": round(100.0 * score / tot_aff, 1),
                    "op": round(op_w, 1),
                    "exp": int(exp_m),
                    "imp": round(imp_r, 1),
                    "sc": round(score, 1),
                    "days": d_cnt,
                })
            # Register user in each streamer's fan pool (only meaningful engagement score >= 2.0)
            for sid, op_w, exp_m, imp_r, score, d_cnt in aff_items:
                if score >= 2.0:
                    focus_pct = round(100.0 * score / tot_aff, 1)
                    streamer_fans_raw[sid].append({
                        "uid": uid,
                        "name": uname,
                        "lvl": ulvl,
                        "op": round(op_w, 1),
                        "exp": int(exp_m),
                        "imp": round(imp_r, 1),
                        "sc": round(score, 1),
                        "days": d_cnt,
                        "focus": focus_pct,
                        "total_msgs": total_msgs,
                    })

        # Preference type label
        if tot_aff < 2.0:
            pref_type = "综合吃瓜/无特定偏好"
        elif top_share >= 0.60:
            pref_type = "铁血单推型"
        elif top_share >= 0.35:
            pref_type = "核心主推型"
        else:
            pref_type = "多推泛看型"

        # 5 UAI dimensions (sqrt variance-stabilizing transform on count/breadth/impact)
        udim_threads = math.sqrt(ust["threads"])
        udim_replies = math.sqrt(ust["capped_replies"])
        udim_breadth = math.sqrt(len(ust["unique_tids"]))
        udim_impact = math.sqrt(ust["impact_raw"])
        udim_persist = persist_raw

        tr7 = (ust["recent7"] + 2.0) / (ust["prev7"] + 2.0)
        top_t = sorted(ust["top_threads"], key=lambda x: x[0], reverse=True)[:6]

        user_rows.append({
            "uid": uid,
            "name": uname,
            "lvl": ulvl,
            "threads": ust["threads"],
            "floors": ust["floors"],
            "lzl": ust["lzl"],
            "total_msgs": total_msgs,
            "capped_replies": round(ust["capped_replies"], 1),
            "unique_tids": len(ust["unique_tids"]),
            "thread_replies_recv": ust["thread_replies_recv"],
            "thread_views_recv": ust["thread_views_recv"],
            "agree_recv": ust["agree_recv"],
            "active_days": active_days,
            "entropy": round(norm_entropy, 3),
            "tr7": round(tr7, 2),
            "top_sid": top_sid,
            "top_share": round(100.0 * top_share, 1),
            "hhi": round(hhi, 3),
            "pref_type": pref_type,
            "prefs": prefs,
            "daily": [round(ust["daily_bins"][b], 2) for b in range(30)],
            "hot": [{"r": x[0], "v": x[1], "d": x[4], "t": x[3][:44], "tid": x[2]} for x in top_t],
            "udim_threads": udim_threads,
            "udim_replies": udim_replies,
            "udim_breadth": udim_breadth,
            "udim_impact": udim_impact,
            "udim_persist": udim_persist,
        })

    # Normalize VR-UAI (0-100) using 99.8th percentile / max anchor so 1 extreme bot doesn't squash everyone,
    # actually max anchor is transparent and consistent with VR-DHI!
    u_dims = ["udim_threads", "udim_replies", "udim_breadth", "udim_impact", "udim_persist"]
    u_max = {d: max((r[d] for r in user_rows), default=1.0) or 1.0 for d in u_dims}
    WU = {"udim_threads": 0.30, "udim_replies": 0.25, "udim_breadth": 0.20, "udim_impact": 0.15, "udim_persist": 0.10}

    u_top80_pool = sorted(user_rows, key=lambda x: x["total_msgs"], reverse=True)[:80]
    u_ew = entropy_weights([{d: r[d] for d in u_dims} for r in u_top80_pool]) if len(u_top80_pool) >= 5 else WU

    for r in user_rows:
        st_th = 100.0 * r["udim_threads"] / u_max["udim_threads"]
        st_rp = 100.0 * r["udim_replies"] / u_max["udim_replies"]
        st_br = 100.0 * r["udim_breadth"] / u_max["udim_breadth"]
        st_im = 100.0 * r["udim_impact"] / u_max["udim_impact"]
        st_pe = 100.0 * r["udim_persist"] / u_max["udim_persist"]
        uai = (
            WU["udim_threads"] * st_th
            + WU["udim_replies"] * st_rp
            + WU["udim_breadth"] * st_br
            + WU["udim_impact"] * st_im
            + WU["udim_persist"] * st_pe
        )
        uai_ew = (
            u_ew["udim_threads"] * st_th
            + u_ew["udim_replies"] * st_rp
            + u_ew["udim_breadth"] * st_br
            + u_ew["udim_impact"] * st_im
            + u_ew["udim_persist"] * st_pe
        )
        r["s_u"] = [round(st_th, 1), round(st_rp, 1), round(st_br, 1), round(st_im, 1), round(st_pe, 1)]
        r["uai"] = round(uai, 2)
        r["uai_ew"] = round(uai_ew, 2)

        # User activity style label
        if st_th >= 55 and st_th - st_rp >= 15:
            r["role"] = "高频发帖主力"
        elif st_rp >= 55 and st_br >= 55 and st_th < 30:
            r["role"] = "跨帖活跃回帖王"
        elif st_im >= 55 and r["threads"] >= 5 and (r["thread_replies_recv"] / max(r["threads"], 1)) >= 25:
            r["role"] = "爆帖/深度产出型"
        elif r["active_days"] >= 26:
            r["role"] = "全月常驻核心"
        elif uai >= 25.0 or r["total_msgs"] >= 20:
            r["role"] = "高频活跃吧友"
        elif r["total_msgs"] >= 5:
            r["role"] = "常态参与吧友"
        else:
            r["role"] = "轻量围观吧友"

    user_rows.sort(key=lambda x: x["uai"], reverse=True)
    for idx, r in enumerate(user_rows, 1):
        r["rk"] = idx
    for idx, r in enumerate(sorted(user_rows, key=lambda x: x["total_msgs"], reverse=True), 1):
        r["rn"] = idx

    u_t80 = user_rows[:80]
    u_corr_ew = spearman_corr([r["uai"] for r in u_t80], [r["uai_ew"] for r in u_t80])
    u_corr_naive = spearman_corr([r["uai"] for r in u_t80], [r["total_msgs"] for r in u_t80])

    # Lookup map of uai_rk for enriching streamer top fans
    uid_to_uai = {r["uid"]: (r["rk"], r["uai"]) for r in user_rows}
    streamer_top_fans = {}
    for sid, fans in streamer_fans_raw.items():
        fans.sort(key=lambda x: (x["sc"], x["op"], x["exp"]), reverse=True)
        top_list = []
        for f in fans[:8]:
            u_rk, u_uai = uid_to_uai.get(f["uid"], (0, 0.0))
            top_list.append({**f, "u_rk": u_rk, "uai": u_uai})
        streamer_top_fans[sid] = top_list

    # =====================================================================
    # PART B: Compute VR-DHI (Streamer Discussion Heat Index, 0-100)
    # =====================================================================
    rows = []
    for e in roster:
        sid = e["id"]
        st = stats[sid]
        damp_topic = 0.0
        for _, cnt in st["author_thread_counts"].items():
            damp_topic += cnt if cnt <= 1.0 else (2.0 * math.sqrt(cnt) - 1.0)

        uv_all = len(st["unique_users_all"])
        uv_exp = len(st["unique_users_explicit"])
        uv_auth = len(st["unique_authors"])

        active_days = sum(1 for b in range(30) if st["daily_bins"][b] >= 0.5)
        tot_day_v = sum(st["daily_bins"].values())
        if tot_day_v > 0 and len(st["daily_bins"]) > 1:
            shannon = -sum((v / tot_day_v) * math.log(v / tot_day_v) for v in st["daily_bins"].values() if v > 0)
            norm_entropy = shannon / math.log(30.0)
        else:
            norm_entropy = 0.0
        persist_raw = 0.60 * (active_days / 30.0) + 0.40 * norm_entropy

        max_author_share = 0.0
        if st["primary_threads_frac"] > 0 and st["author_thread_counts"]:
            max_author_share = max(st["author_thread_counts"].values()) / st["primary_threads_frac"]

        dim_topic = math.sqrt(damp_topic)
        dim_mention = math.sqrt(st["organic_reply_mentions"])
        dim_uv = math.sqrt(uv_all)
        dim_eng = math.sqrt(st["eng_score_raw"])
        dim_persist = persist_raw

        ldim_topic = math.log1p(damp_topic)
        ldim_mention = math.log1p(st["organic_reply_mentions"])
        ldim_uv = math.log1p(uv_all)
        ldim_eng = math.log1p(st["eng_score_raw"])

        naive_total = st["raw_op_threads"] + st["raw_reply_mentions"]
        r7, p7 = st["recent7_activity"], st["prev7_activity"]
        trend_ratio = (r7 + 2.0) / (p7 + 2.0)

        peak_day_share = max(st["daily_bins"].values()) / tot_day_v if tot_day_v > 0 else 0.0
        peak_day_idx = max(st["daily_bins"], key=st["daily_bins"].get) if st["daily_bins"] else 0
        top_t = sorted(st["top_threads"], key=lambda x: x[0], reverse=True)[:8]

        rows.append({
            **meta_by_id[sid],
            "raw_op_threads": st["raw_op_threads"],
            "solo_threads": st["solo_threads"],
            "primary_threads_frac": round(st["primary_threads_frac"], 1),
            "damp_topic": round(damp_topic, 1),
            "raw_reply_mentions": st["raw_reply_mentions"],
            "organic_reply_mentions": round(st["organic_reply_mentions"], 1),
            "mega_poll_mentions": st["mega_poll_mentions"],
            "implicit_topic_replies": round(st["implicit_topic_replies"], 1),
            "uv_all": uv_all,
            "uv_explicit": uv_exp,
            "uv_authors": uv_auth,
            "topic_replies_sum": int(round(st["topic_replies_sum"])),
            "topic_views_sum": int(round(st["topic_views_sum"])),
            "topic_agree_sum": int(round(st["topic_agree_sum"])),
            "active_days": active_days,
            "temporal_entropy": round(norm_entropy, 3),
            "peak_day_share": round(peak_day_share, 3),
            "peak_day_label": bin_to_label(peak_day_idx),
            "max_author_share": round(max_author_share, 3),
            "trend_ratio": round(trend_ratio, 2),
            "naive_total": naive_total,
            "dim_topic": dim_topic,
            "dim_mention": dim_mention,
            "dim_uv": dim_uv,
            "dim_eng": dim_eng,
            "dim_persist": dim_persist,
            "ldim_topic": ldim_topic,
            "ldim_mention": ldim_mention,
            "ldim_uv": ldim_uv,
            "ldim_eng": ldim_eng,
            "daily_series": [round(st["daily_bins"][b], 2) for b in range(30)],
            "top_threads": [{"replies": x[0], "views": x[1], "tid": x[2], "title": x[3], "day": x[4]} for x in top_t],
            "co_mentions": st["co_mentions"].most_common(14),
            "top_fans": streamer_top_fans.get(sid, []),
        })

    discussed = [r for r in rows if r["naive_total"] >= 1]
    dims = ["dim_topic", "dim_mention", "dim_uv", "dim_eng", "dim_persist"]
    max_d = {d: max(r[d] for r in discussed) or 1.0 for d in dims}
    max_ld = {d: max(r[d] for r in discussed) or 1.0 for d in ["ldim_topic", "ldim_mention", "ldim_uv", "ldim_eng"]}

    W = {"dim_topic": 0.25, "dim_mention": 0.20, "dim_uv": 0.25, "dim_eng": 0.20, "dim_persist": 0.10}
    top40_pool = sorted(discussed, key=lambda x: x["naive_total"], reverse=True)[:40]
    ew = entropy_weights([{d: r[d] for d in dims} for r in top40_pool]) if len(top40_pool) >= 5 else W

    for r in discussed:
        s_topic = 100.0 * r["dim_topic"] / max_d["dim_topic"]
        s_mention = 100.0 * r["dim_mention"] / max_d["dim_mention"]
        s_uv = 100.0 * r["dim_uv"] / max_d["dim_uv"]
        s_eng = 100.0 * r["dim_eng"] / max_d["dim_eng"]
        s_persist = 100.0 * r["dim_persist"] / max_d["dim_persist"]

        dhi = (
            W["dim_topic"] * s_topic
            + W["dim_mention"] * s_mention
            + W["dim_uv"] * s_uv
            + W["dim_eng"] * s_eng
            + W["dim_persist"] * s_persist
        )
        dhi_ew = (
            ew["dim_topic"] * s_topic
            + ew["dim_mention"] * s_mention
            + ew["dim_uv"] * s_uv
            + ew["dim_eng"] * s_eng
            + ew["dim_persist"] * s_persist
        )
        dhi_log = (
            0.25 * (100.0 * r["ldim_topic"] / max_ld["ldim_topic"])
            + 0.20 * (100.0 * r["ldim_mention"] / max_ld["ldim_mention"])
            + 0.25 * (100.0 * r["ldim_uv"] / max_ld["ldim_uv"])
            + 0.20 * (100.0 * r["ldim_eng"] / max_ld["ldim_eng"])
            + 0.10 * s_persist
        )
        r["s_topic"] = round(s_topic, 1)
        r["s_mention"] = round(s_mention, 1)
        r["s_uv"] = round(s_uv, 1)
        r["s_eng"] = round(s_eng, 1)
        r["s_persist"] = round(s_persist, 1)
        r["dhi"] = round(dhi, 2)
        r["dhi_ew"] = round(dhi_ew, 2)
        r["dhi_log"] = round(dhi_log, 2)

        if dhi >= 85:
            r["tier"] = "T0 现象级霸榜"
        elif dhi >= 55:
            r["tier"] = "T1 核心热点"
        elif dhi >= 35:
            r["tier"] = "T2 活跃中坚"
        elif dhi >= 20:
            r["tier"] = "T3 局部讨论"
        else:
            r["tier"] = "T4 长尾低频"

        if r["s_mention"] - r["s_topic"] >= 14 and r["raw_reply_mentions"] >= 100:
            r["pattern"] = "跨帖参照/高频提及型"
        elif r["peak_day_share"] >= 0.20 and r["raw_op_threads"] >= 20:
            r["pattern"] = "事件/节奏脉冲型"
        elif r["max_author_share"] >= 0.22 and r["raw_op_threads"] >= 20:
            r["pattern"] = "核心铁粉高频产出型"
        elif r["trend_ratio"] >= 1.65 and r["dhi"] >= 35:
            r["pattern"] = "近期急剧升温型"
        elif r["active_days"] >= 28 and r["temporal_entropy"] >= 0.90:
            r["pattern"] = "全月稳态常驻型"
        else:
            r["pattern"] = "常态讨论型"

    discussed.sort(key=lambda x: x["dhi"], reverse=True)
    for idx, r in enumerate(discussed, 1):
        r["rank_dhi"] = idx
    for idx, r in enumerate(sorted(discussed, key=lambda x: x["naive_total"], reverse=True), 1):
        r["rank_naive"] = idx

    t40 = discussed[:40]
    c_ew = spearman_corr([r["dhi"] for r in t40], [r["dhi_ew"] for r in t40])
    c_log = spearman_corr([r["dhi"] for r in t40], [r["dhi_log"] for r in t40])
    c_naive = spearman_corr([r["dhi"] for r in t40], [r["naive_total"] for r in t40])

    # Generation summary
    gen_agg = defaultdict(lambda: {"count": 0, "op_threads": 0, "reply_mentions": 0, "members": []})
    for r in discussed:
        g = r["gen"]
        if g.startswith("Link"):
            gb = "VR Link"
        elif g == "Star":
            gb = "VR Star"
        else:
            num = int(g.replace("期", ""))
            if num == 29:
                gb = "29期 (2026年末)"
            elif num == 28:
                gb = "28期 (2026夏)"
            elif num == 27:
                gb = "27期 (2026冬)"
            elif num in (24, 25, 26):
                gb = "24–26期 (2025)"
            elif num in (20, 21, 22, 23):
                gb = "20–23期 (2023–24)"
            elif num in (17, 18, 19):
                gb = "17–19期 (2022–23)"
            elif num in (10, 11, 12, 13, 14, 15, 16):
                gb = "10–16期 (2020–22)"
            else:
                gb = "1–9期 (2019–20元老)"
        gen_agg[gb]["count"] += 1
        gen_agg[gb]["op_threads"] += r["raw_op_threads"]
        gen_agg[gb]["reply_mentions"] += r["raw_reply_mentions"]
        gen_agg[gb]["members"].append((r["id"], r["dhi"]))

    tot_op = sum(x["op_threads"] for x in gen_agg.values()) or 1
    tot_rm = sum(x["reply_mentions"] for x in gen_agg.values()) or 1

    pair_cnt = Counter()
    top36_ids = {r["id"] for r in discussed[:36]}
    net_pair_cnt = Counter()
    for r in discussed[:36]:
        for other, cnt in r["co_mentions"]:
            a, b = sorted([r["id"], other])
            if r in discussed[:30]:
                pair_cnt[(a, b)] = max(pair_cnt[(a, b)], cnt)
            if other in top36_ids and cnt >= 6:
                net_pair_cnt[(a, b)] = max(net_pair_cnt[(a, b)], cnt)
    co_network_edges = [[a, b, c] for (a, b), c in net_pair_cnt.most_common(115)]

    # Per-streamer fan camp counts (from all 4,700+ active users)
    camp_agg = defaultdict(lambda: {"single": 0, "core": 0, "multi": 0})
    for r in user_rows:
        ts = r["top_sid"]
        pt = r["pref_type"]
        if not ts or ts == "综合/无明显单推" or pt == "综合吃瓜/无特定偏好":
            continue
        if pt == "铁血单推型":
            camp_agg[ts]["single"] += 1
        elif pt == "核心主推型":
            camp_agg[ts]["core"] += 1
        else:
            camp_agg[ts]["multi"] += 1
    fan_camps_out = sorted(
        [
            {"id": sid, "single": v["single"], "core": v["core"], "multi": v["multi"], "tot": v["single"] + v["core"] + v["multi"]}
            for sid, v in camp_agg.items()
        ],
        key=lambda x: (x["tot"], x["single"]),
        reverse=True,
    )[:24]

    # Build Top Hot Threads of the rolling 30 days (union of top viral, replies, views, agrees)
    all_thread_cards = []
    for rec in month_threads:
        aid = rec["aid"]
        u_info = users_reg.get(str(aid), [f"UID:{aid}", 0]) if aid else ["匿名吧友", 0]
        uname = u_info[0] or (f"UID:{aid}" if aid else "匿名吧友")
        ulvl = int(u_info[1] or 0)
        sids = [sid for sid, _ in sorted(rec["op_hits"].items(), key=lambda x: -x[1])[:3]]
        viral_sc = round(rec["rep"] + 0.35 * rec["ag"] + 0.04 * rec["view"], 1)
        all_thread_cards.append({
            "tid": rec["tid"],
            "t": rec["title"][:60],
            "aid": aid,
            "aname": uname,
            "alvl": ulvl,
            "r": rec["rep"],
            "v": rec["view"],
            "ag": rec["ag"],
            "d": datetime.datetime.fromtimestamp(rec["ct"], TZ_CN).strftime("%m-%d"),
            "sids": sids,
            "sc": viral_sc,
        })
    hot_tids_seen = set()
    hot_threads_out = []
    for key_fn, cap in [
        (lambda x: x["sc"], 45),
        (lambda x: x["r"], 30),
        (lambda x: x["v"], 30),
        (lambda x: x["ag"], 30),
    ]:
        for item in sorted(all_thread_cards, key=key_fn, reverse=True)[:cap]:
            if item["tid"] not in hot_tids_seen:
                hot_tids_seen.add(item["tid"])
                hot_threads_out.append(item)
    hot_threads_out.sort(key=lambda x: x["sc"], reverse=True)
    hot_threads_out = hot_threads_out[:80]

    # User medians & quantile tier cutoffs (across all active users)
    n_u = len(user_rows) or 1
    q_users = [r for r in user_rows if r["total_msgs"] >= 2] or user_rows

    def _med(arr):
        return round(float(statistics.median(arr)), 1) if arr else 0.0

    user_medians = {
        "all": {
            "th": _med([r["threads"] for r in user_rows]),
            "rep": _med([r["floors"] + r["lzl"] for r in user_rows]),
            "tot": _med([r["total_msgs"] for r in user_rows]),
            "tids": _med([r["unique_tids"] for r in user_rows]),
            "agR": _med([r["agree_recv"] for r in user_rows]),
            "days": _med([r["active_days"] for r in user_rows]),
            "uai": _med([r["uai"] for r in user_rows]),
        },
        "active": {
            "th": _med([r["threads"] for r in q_users]),
            "rep": _med([r["floors"] + r["lzl"] for r in q_users]),
            "tot": _med([r["total_msgs"] for r in q_users]),
            "tids": _med([r["unique_tids"] for r in q_users]),
            "agR": _med([r["agree_recv"] for r in q_users]),
            "days": _med([r["active_days"] for r in q_users]),
            "uai": _med([r["uai"] for r in q_users]),
        },
    }

    def _pct_cut(pct):
        idx = min(len(user_rows) - 1, max(0, int(len(user_rows) * pct)))
        return user_rows[idx]["uai"] if user_rows else 0.0

    t_legend = _pct_cut(0.01)
    t_super = _pct_cut(0.05)
    t_core = _pct_cut(0.18)
    t_casual = _pct_cut(0.48)
    tier_counts = Counter()
    for r in user_rows:
        if r["rk"] == 1:
            tier_counts["king"] += 1
        elif r["uai"] >= t_legend:
            tier_counts["legend"] += 1
        elif r["uai"] >= t_super:
            tier_counts["super"] += 1
        elif r["uai"] >= t_core:
            tier_counts["core"] += 1
        elif r["uai"] >= t_casual:
            tier_counts["casual"] += 1
        else:
            tier_counts["lurker"] += 1
    user_tiers = {
        "thresholds": {
            "legend": round(t_legend, 2),
            "super": round(t_super, 2),
            "core": round(t_core, 2),
            "casual": round(t_casual, 2),
        },
        "counts": dict(tier_counts),
        "total": len(user_rows),
    }

    # Compact Top 100 active users for dashboard
    compact_users = [
        {
            "rk": r["rk"],
            "rn": r["rn"],
            "uid": r["uid"],
            "name": r["name"],
            "lvl": r["lvl"],
            "uai": r["uai"],
            "s": r["s_u"],
            "th": r["threads"],
            "fl": r["floors"],
            "lz": r["lzl"],
            "tot": r["total_msgs"],
            "tids": r["unique_tids"],
            "repR": r["thread_replies_recv"],
            "agR": r["agree_recv"],
            "days": r["active_days"],
            "ent": r["entropy"],
            "tr7": r["tr7"],
            "role": r["role"],
            "pType": r["pref_type"],
            "topS": r["top_sid"],
            "topP": r["top_share"],
            "prefs": r["prefs"],
            "daily": r["daily"],
            "hot": r["hot"],
        }
        for r in user_rows[:100]
    ]

    compact_payload = {
        "window": {
            "start": start_dt.strftime("%Y-%m-%d %H:%M"),
            "end": end_dt.strftime("%Y-%m-%d %H:%M"),
            "updated_at": datetime.datetime.now(TZ_CN).strftime("%Y-%m-%d %H:%M UTC+8"),
            "days": 30,
            "date_labels": [bin_to_label(b) for b in range(30)],
        },
        "corpus": {
            "total_month_threads": len(month_threads),
            "threads_with_replies_fetched": sum(1 for r in month_threads if r.get("has_posts")),
            "older_active_threads": len(older_active),
            "total_floors_scanned": total_floors_scanned,
            "total_lzl_scanned": total_lzl_scanned,
            "older_recent_replies": older_replies_added,
            "total_replies_raw_sum": sum(r["rep"] for r in month_threads),
            "total_views_raw_sum": sum(r["view"] for r in month_threads),
            "unique_active_uids": len(all_uids),
            "qualified_users_count": sum(1 for r in user_rows if r["total_msgs"] >= 2),
            "all_users_count": len(user_rows),
            "mega_poll_threads_count": mega_poll_count,
            "daily_forum_threads": [daily_forum_threads[b] for b in range(30)],
            "daily_forum_replies": [daily_forum_replies[b] for b in range(30)],
        },
        "weights": W,
        "entropy_weights": {k: round(v, 4) for k, v in ew.items()},
        "user_weights": WU,
        "user_entropy_weights": {k: round(v, 4) for k, v in u_ew.items()},
        "validation": {
            "spearman_dhi_vs_entropy_top40": round(c_ew, 4),
            "spearman_dhi_vs_log_top40": round(c_log, 4),
            "spearman_dhi_vs_naive_top40": round(c_naive, 4),
            "spearman_uai_vs_entropy_top80": round(u_corr_ew, 4),
            "spearman_uai_vs_naive_top80": round(u_corr_naive, 4),
        },
        "generation_summary": {
            g: {
                "count": d["count"],
                "op_threads": d["op_threads"],
                "op_share": round(100 * d["op_threads"] / tot_op, 1),
                "reply_mentions": d["reply_mentions"],
                "reply_share": round(100 * d["reply_mentions"] / tot_rm, 1),
                "top_members": sorted(d["members"], key=lambda z: -z[1])[:4],
            }
            for g, d in sorted(gen_agg.items(), key=lambda x: x[1]["op_threads"], reverse=True)
        },
        "co_mention_pairs": [{"a": a, "b": b, "count": c} for (a, b), c in pair_cnt.most_common(15)],
        "co_network_edges": co_network_edges,
        "fan_camps": fan_camps_out,
        "external_figures": {
            eid: {"threads": est["threads"], "replies": est["replies"], "unique_uids": len(est["uids"])}
            for eid, est in ext_stats.items()
        },
        "user_medians": user_medians,
        "user_tiers": user_tiers,
        "hot_threads": hot_threads_out,
        "rankings": [
            {
                "rk": r["rank_dhi"],
                "rn": r["rank_naive"],
                "id": r["id"],
                "mid": VR_BILIBILI_MIDS.get(r["id"], 0),
                "en": r["en"],
                "br": r["branch"],
                "gen": r["gen"],
                "st": r["status"],
                "dhi": r["dhi"],
                "tier": r["tier"],
                "pat": r["pattern"],
                "s": [r["s_topic"], r["s_mention"], r["s_uv"], r["s_eng"], r["s_persist"]],
                "op": r["raw_op_threads"],
                "solo": r["solo_threads"],
                "rm": r["raw_reply_mentions"],
                "orm": r["organic_reply_mentions"],
                "uv": r["uv_all"],
                "uva": r["uv_authors"],
                "views": r["topic_views_sum"],
                "days": r["active_days"],
                "ent": r["temporal_entropy"],
                "topA": round(100 * r["max_author_share"], 1),
                "pkDay": r["peak_day_label"],
                "pkPct": round(100 * r["peak_day_share"], 1),
                "tr7": r["trend_ratio"],
                "daily": r["daily_series"],
                "hot": [{"r": x["replies"], "v": x["views"], "d": x["day"], "t": x["title"][:46], "tid": x["tid"]} for x in r["top_threads"][:6]],
                "co": r["co_mentions"][:4],
                "fans": r["top_fans"],
            }
            for r in discussed[:60]
        ],
        "active_users": compact_users,
    }

    return compact_payload, discussed, user_rows


def build_users_all_payload(payload, user_rows):
    """Build compact full-user search index (all active users in 30-day window)."""
    streamer_list = ["综合/无明显单推"]
    streamer_idx = {"综合/无明显单推": 0}
    role_list = []
    role_idx = {}
    ptype_list = []
    ptype_idx = {}

    def get_idx(lst, mp, val):
        i = mp.get(val)
        if i is None:
            i = len(lst)
            lst.append(val)
            mp[val] = i
        return i

    rows = []
    for r in user_rows:
        r_i = get_idx(role_list, role_idx, r["role"])
        p_i = get_idx(ptype_list, ptype_idx, r["pref_type"])
        ts_i = get_idx(streamer_list, streamer_idx, r["top_sid"])
        prefs_c = [
            [
                get_idx(streamer_list, streamer_idx, p["id"]),
                p["pct"],
                p["op"],
                p["exp"],
                p["imp"],
                p["sc"],
                p["days"],
            ]
            for p in r["prefs"]
        ]
        # Sparse non-zero 30-day bins: [[dayIdx, val], ...]
        daily_sp = [[i, v] for i, v in enumerate(r["daily"]) if v > 0]
        hot_c = [[h["r"], h["v"], h["d"], h["t"], h["tid"]] for h in r["hot"][:3]]
        rows.append([
            r["uid"],
            r["name"],
            r["lvl"],
            r["rk"],
            r["rn"],
            r["uai"],
            r["s_u"],
            r["threads"],
            r["floors"],
            r["lzl"],
            r["unique_tids"],
            r["thread_replies_recv"],
            r["agree_recv"],
            r["active_days"],
            r["tr7"],
            r_i,
            p_i,
            ts_i,
            r["top_share"],
            prefs_c,
            daily_sp,
            hot_c,
        ])

    return {
        "v": 1,
        "updated_at": payload["window"]["updated_at"],
        "total": len(rows),
        "streamers": streamer_list,
        "roles": role_list,
        "ptypes": ptype_list,
        "rows": rows,
    }


def write_outputs(payload, discussed, user_rows, store):
    CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(CACHE_PATH, "wt", encoding="utf-8") as gz:
        json.dump(store, gz, ensure_ascii=False, separators=(",", ":"))

    DATA_JSON_PATH.write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    users_all = build_users_all_payload(payload, user_rows)
    # Write 1 user tuple per line so git delta compression stays minimal across daily runs
    with open(USERS_ALL_JSON_PATH, "w", encoding="utf-8", newline="\n") as f:
        meta_obj = {k: v for k, v in users_all.items() if k != "rows"}
        header_json = json.dumps(meta_obj, ensure_ascii=False, separators=(",", ":"))[:-1]
        f.write(header_json + ',"rows":[\n')
        n_rows = len(users_all["rows"])
        for idx, row in enumerate(users_all["rows"]):
            comma = "," if idx + 1 < n_rows else ""
            f.write(json.dumps(row, ensure_ascii=False, separators=(",", ":")) + comma + "\n")
        f.write("]}\n")

    cols = [
        ("rank_dhi", "DHI排名"), ("rank_naive", "朴素提及排名"), ("id", "主播"), ("en", "英文名"),
        ("branch", "分支"), ("gen", "期数"), ("status", "状态"), ("dhi", "VR-DHI综合热度"),
        ("tier", "热度梯队"), ("pattern", "讨论形态"), ("s_topic", "主题声量分"),
        ("s_mention", "回复提及分"), ("s_uv", "人群广度分"), ("s_eng", "互动共鸣分"),
        ("s_persist", "时间持续分"), ("raw_op_threads", "主帖数"), ("solo_threads", "单主角专帖数"),
        ("damp_topic", "去水有效主帖"), ("raw_reply_mentions", "回复提及总次"),
        ("organic_reply_mentions", "去水自然提及"), ("implicit_topic_replies", "隐性专帖回复"),
        ("uv_all", "独立参与人数UV"), ("uv_authors", "独立发帖人数"),
        ("topic_replies_sum", "专帖归属回复数"), ("topic_views_sum", "专帖归属浏览量"),
        ("active_days", "活跃天数(30天)"), ("temporal_entropy", "时间均匀熵"),
        ("max_author_share", "头号作者占比"), ("peak_day_label", "峰值日期"),
        ("peak_day_share", "峰值单日占比"), ("trend_ratio", "近7日势头倍率"),
        ("dhi_ew", "熵权法得分"), ("dhi_log", "对数版得分"),
    ]
    with open(CSV_PATH, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow([label for _, label in cols])
        for r in discussed:
            w.writerow([r.get(k, "") for k, _ in cols])

    # Export ALL active users CSV
    u_header = [
        "UAI排名", "发言总量排名", "UID", "用户昵称", "贴吧等级", "VR-UAI综合活跃度",
        "发帖分", "回帖分", "跨帖广度分", "社区反响分", "持续分",
        "发帖数", "楼层回复数", "楼中楼数", "发言总数", "参与不同帖数",
        "主帖收获回复", "获赞总数", "活跃天数(30天)", "近7日势头",
        "发言形态", "偏好类型", "头号偏好主播", "头号偏好占比(%)", "Top5主播偏好明细"
    ]
    with open(USERS_CSV_PATH, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(u_header)
        for r in user_rows:
            pref_str = " / ".join(f"{p['id']}({p['pct']}%)" for p in r["prefs"])
            w.writerow([
                r["rk"], r["rn"], r["uid"], r["name"], r["lvl"], r["uai"],
                r["s_u"][0], r["s_u"][1], r["s_u"][2], r["s_u"][3], r["s_u"][4],
                r["threads"], r["floors"], r["lzl"], r["total_msgs"], r["unique_tids"],
                r["thread_replies_recv"], r["agree_recv"], r["active_days"], r["tr7"],
                r["role"], r["pref_type"], r["top_sid"], r["top_share"], pref_str
            ])

    print(
        f"[OUT] Wrote data.json ({DATA_JSON_PATH.stat().st_size:,} B), "
        f"users_all.json ({USERS_ALL_JSON_PATH.stat().st_size:,} B, {len(user_rows)} users), "
        f"vr_dhi_rankings.csv ({len(discussed)} streamers), "
        f"vr_uai_users.csv ({len(user_rows)} users), "
        f"cache/thread_store.json.gz ({CACHE_PATH.stat().st_size:,} B)",
        flush=True,
    )
    print("[TOP 5 STREAMERS] " + ", ".join(f"#{r['rk']} {r['id']}({r['dhi']})" for r in payload["rankings"][:5]), flush=True)
    print("[TOP 5 USERS]     " + ", ".join(f"#{u['rk']} {u['name']}({u['uai']}·推{u['topS']}{u['topP']}%)" for u in payload["active_users"][:5]), flush=True)


async def sync_avatars(store, payload, user_rows, use_proxy=False, max_users=300, concurrency=16):
    """Incrementally fetch & pack 64x64 JPEG base64 avatars for Top 300 users + top fans + hot thread authors."""
    import aiohttp
    import aiotieba
    from PIL import Image

    existing = {}
    if AVATARS_JSON_PATH.exists():
        try:
            old_obj = json.loads(AVATARS_JSON_PATH.read_text(encoding="utf-8"))
            existing = dict(old_obj.get("b", {}))
        except Exception:
            existing = {}

    target_uids = []
    seen = set()

    def add_uid(uid):
        uid = int(uid or 0)
        if uid > 0 and uid not in seen:
            seen.add(uid)
            target_uids.append(uid)

    for r in user_rows[:max_users]:
        add_uid(r["uid"])
    for r in payload.get("rankings", [])[:40]:
        for f in (r.get("fans") or [])[:3]:
            add_uid(f.get("uid"))
    for h in payload.get("hot_threads", [])[:60]:
        add_uid(h.get("aid"))

    users_reg = store.setdefault("users", {})
    missing_uids = [uid for uid in target_uids if str(uid) not in existing]
    print(f"[AVATAR] Target={len(target_uids)} | cached={len(target_uids) - len(missing_uids)} | missing={len(missing_uids)}", flush=True)

    if missing_uids:
        sem = asyncio.Semaphore(concurrency)
        proxy_url = (os.environ.get("HTTPS_PROXY") or os.environ.get("HTTP_PROXY") or None) if use_proxy else None

        # Step 1: resolve missing portraits via aiotieba get_user_info
        need_portrait = []
        for uid in missing_uids:
            info = users_reg.get(str(uid))
            if not info or len(info) < 3 or not info[2]:
                need_portrait.append(uid)

        if need_portrait:
            t0 = time.time()
            async with aiotieba.Client(proxy=use_proxy) as client:
                async def resolve_one(uid):
                    for attempt in range(2):
                        try:
                            async with sem:
                                u = await client.get_user_info(uid)
                            if u and getattr(u, "portrait", ""):
                                update_user_registry(
                                    users_reg,
                                    uid,
                                    getattr(u, "nick_name", "") or getattr(u, "user_name", ""),
                                    getattr(u, "level", 0) or 0,
                                    u.portrait,
                                )
                                return True
                        except Exception:
                            if attempt == 0:
                                await asyncio.sleep(0.3)
                    return False

                res_list = await asyncio.gather(*(resolve_one(uid) for uid in need_portrait))
            print(f"[AVATAR] Resolved portraits: {sum(res_list)}/{len(need_portrait)} in {time.time() - t0:.1f}s", flush=True)

        # Step 2: download & compress 64x64 JPEG base64 thumbnails
        t1 = time.time()
        ok_cnt = 0
        timeout = aiohttp.ClientTimeout(total=12)
        async with aiohttp.ClientSession(timeout=timeout) as sess:
            async def fetch_one(uid):
                info = users_reg.get(str(uid))
                portrait = info[2] if (info and len(info) >= 3) else ""
                if not portrait:
                    return uid, None
                url = f"https://gss0.baidu.com/7Ls0a8Sm2Q5IlBGlnYG/sys/portrait/item/{portrait}"
                for attempt in range(2):
                    try:
                        async with sem:
                            async with sess.get(url, proxy=proxy_url) as resp:
                                if resp.status != 200:
                                    continue
                                raw = await resp.read()
                        if len(raw) < 100:
                            continue
                        im = Image.open(io.BytesIO(raw)).convert("RGB")
                        w, h = im.size
                        side = min(w, h)
                        left = (w - side) // 2
                        top = (h - side) // 2
                        im = im.crop((left, top, left + side, top + side)).resize((64, 64), Image.LANCZOS)
                        buf = io.BytesIO()
                        im.save(buf, format="JPEG", quality=72, optimize=True)
                        return uid, base64.b64encode(buf.getvalue()).decode("ascii")
                    except Exception:
                        if attempt == 0:
                            await asyncio.sleep(0.25)
                return uid, None

            fetched = await asyncio.gather(*(fetch_one(uid) for uid in missing_uids))
            for uid, b64 in fetched:
                if b64:
                    existing[str(uid)] = b64
                    ok_cnt += 1
        print(f"[AVATAR] Downloaded & packed: {ok_cnt}/{len(missing_uids)} in {time.time() - t1:.1f}s", flush=True)

    # Keep only target UIDs (ordered cleanly by uid for minimal git diffs)
    target_str_set = {str(u) for u in target_uids}
    pruned = {k: existing[k] for k in sorted(existing.keys()) if k in target_str_set}

    # Write 1 entry per line so daily git diffs stay minimal
    with open(AVATARS_JSON_PATH, "w", encoding="utf-8", newline="\n") as f:
        ts = payload["window"]["updated_at"]
        f.write(f'{{"v":1,"updated_at":"{ts}","count":{len(pruned)},"b":{{\n')
        items = list(pruned.items())
        for idx, (k, v) in enumerate(items):
            comma = "," if idx + 1 < len(items) else ""
            f.write(f'"{k}":"{v}"{comma}\n')
        f.write("}}\n")
    print(f"[OUT] Wrote avatars.json ({AVATARS_JSON_PATH.stat().st_size:,} B, {len(pruned)} avatars)", flush=True)


async def sync_streamer_avatars(payload, use_proxy=False, concurrency=6):
    """Real-time daily Bilibili avatar sync for all VirtuaReal streamers (96x96 JPEG Base64).

    Queries live face URLs for every streamer in VR_BILIBILI_MIDS on every run, and downloads/re-encodes
    whenever a streamer is missing OR has updated their Bilibili profile picture.
    """
    import aiohttp
    from PIL import Image

    existing_u = {}
    existing_b = {}
    if STREAMER_AVATARS_JSON_PATH.exists():
        try:
            old_obj = json.loads(STREAMER_AVATARS_JSON_PATH.read_text(encoding="utf-8"))
            existing_u = dict(old_obj.get("u", {}))
            existing_b = dict(old_obj.get("b", {}))
        except Exception:
            existing_u = {}
            existing_b = {}

    t0 = time.time()
    eff_conc = min(6, max(2, int(concurrency or 6)))
    sem = asyncio.Semaphore(eff_conc)
    proxy_url = (os.environ.get("HTTPS_PROXY") or os.environ.get("HTTP_PROXY") or None) if use_proxy else None
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
        ),
        "Referer": "https://www.bilibili.com/",
        "Origin": "https://www.bilibili.com",
    }

    def encode_face_jpeg(raw_bytes):
        im = Image.open(io.BytesIO(raw_bytes))
        if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
            rgba = im.convert("RGBA")
            bg = Image.new("RGB", rgba.size, (255, 255, 255))
            bg.paste(rgba, mask=rgba.split()[3])
            im = bg
        else:
            im = im.convert("RGB")
        w, h = im.size
        side = min(w, h)
        left = (w - side) // 2
        top = (h - side) // 2
        im = im.crop((left, top, left + side, top + side)).resize((96, 96), Image.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, format="JPEG", quality=80, optimize=True)
        return base64.b64encode(buf.getvalue()).decode("ascii")

    timeout = aiohttp.ClientTimeout(total=15)
    async with aiohttp.ClientSession(timeout=timeout, headers=headers) as sess:
        async def resolve_and_sync_one(sid, mid):
            live_face = ""
            # Step 1: check live Bilibili avatar URL (Master/info primary, card fallback)
            endpoints = (
                (f"https://api.live.bilibili.com/live_user/v1/Master/info?uid={mid}", "live"),
                (f"https://api.bilibili.com/x/web-interface/card?mid={mid}", "card"),
            )
            for url, kind in endpoints:
                if live_face:
                    break
                for attempt in range(2):
                    try:
                        async with sem:
                            async with sess.get(url, proxy=proxy_url) as resp:
                                if resp.status != 200:
                                    await asyncio.sleep(0.35 * (attempt + 1))
                                    continue
                                data = await resp.json(content_type=None)
                            await asyncio.sleep(0.06)
                        if isinstance(data, dict) and data.get("code") == 0:
                            if kind == "live":
                                face = ((data.get("data") or {}).get("info") or {}).get("face") or ""
                            else:
                                face = ((data.get("data") or {}).get("card") or {}).get("face") or ""
                            face = str(face).strip()
                            if face:
                                if face.startswith("http://"):
                                    face = "https://" + face[7:]
                                live_face = face
                                break
                    except Exception:
                        await asyncio.sleep(0.35 * (attempt + 1))

            if not live_face:
                # Transient failure: preserve previously cached avatar if present
                if sid in existing_b:
                    return sid, "kept_err", existing_u.get(sid, ""), existing_b[sid]
                return sid, "err_missing", "", ""

            if "noface" in live_face.lower():
                return sid, "noface", "", ""

            # Step 2: if unchanged and already cached, skip image download!
            if existing_u.get(sid) == live_face and sid in existing_b and existing_b[sid]:
                return sid, "unchanged", live_face, existing_b[sid]

            # Step 3: new or changed avatar -> download & pack 96x96 JPEG Base64
            for attempt in range(2):
                try:
                    async with sem:
                        async with sess.get(live_face, proxy=proxy_url) as resp:
                            if resp.status != 200:
                                await asyncio.sleep(0.3 * (attempt + 1))
                                continue
                            raw = await resp.read()
                    if len(raw) < 120:
                        continue
                    b64 = encode_face_jpeg(raw)
                    return sid, "updated", live_face, b64
                except Exception:
                    await asyncio.sleep(0.3 * (attempt + 1))

            # Download failed -> fallback to cached if available
            if sid in existing_b:
                return sid, "kept_err", existing_u.get(sid, ""), existing_b[sid]
            return sid, "err_dl", "", ""

        results = await asyncio.gather(*(resolve_and_sync_one(sid, mid) for sid, mid in VR_BILIBILI_MIDS.items()))

    new_u = {}
    new_b = {}
    cnt_updated = 0
    cnt_unchanged = 0
    cnt_noface = 0
    cnt_kept_err = 0
    cnt_failed = 0

    for sid, status, url, b64 in results:
        if status == "updated":
            cnt_updated += 1
            new_u[sid] = url
            new_b[sid] = b64
        elif status == "unchanged":
            cnt_unchanged += 1
            new_u[sid] = url
            new_b[sid] = b64
        elif status == "noface":
            cnt_noface += 1
        elif status == "kept_err":
            cnt_kept_err += 1
            if url:
                new_u[sid] = url
            new_b[sid] = b64
        else:
            cnt_failed += 1

    dt = time.time() - t0
    print(
        f"[BILI_AVATAR] Checked={len(VR_BILIBILI_MIDS)} | updated={cnt_updated} | "
        f"unchanged={cnt_unchanged} | noface={cnt_noface} | kept_cached_err={cnt_kept_err} | "
        f"failed={cnt_failed} | total={len(new_b)} ({dt:.1f}s)",
        flush=True,
    )

    # Write 1 entry per line in sorted order so daily git diffs remain minimal
    ts = payload["window"]["updated_at"]
    sorted_keys = sorted(new_b.keys())
    with open(STREAMER_AVATARS_JSON_PATH, "w", encoding="utf-8", newline="\n") as f:
        f.write(f'{{"v":1,"updated_at":{json.dumps(ts, ensure_ascii=False)},"count":{len(sorted_keys)},"u":{{\n')
        u_keys = [k for k in sorted_keys if k in new_u]
        for idx, k in enumerate(u_keys):
            comma = "," if idx + 1 < len(u_keys) else ""
            f.write(f"{json.dumps(k, ensure_ascii=False)}:{json.dumps(new_u[k], ensure_ascii=False)}{comma}\n")
        f.write('},"b":{\n')
        for idx, k in enumerate(sorted_keys):
            comma = "," if idx + 1 < len(sorted_keys) else ""
            f.write(f"{json.dumps(k, ensure_ascii=False)}:{json.dumps(new_b[k], ensure_ascii=False)}{comma}\n")
        f.write("}}\n")
    print(
        f"[OUT] Wrote streamer_avatars.json ({STREAMER_AVATARS_JSON_PATH.stat().st_size:,} B, {len(sorted_keys)} streamers)",
        flush=True,
    )


def load_cache():
    if CACHE_PATH.exists():
        with gzip.open(CACHE_PATH, "rt", encoding="utf-8") as gz:
            return json.load(gz)
    return {"schema_version": SCHEMA_VERSION, "last_sync_ts": 0, "threads": {}, "users": {}}


def main():
    parser = argparse.ArgumentParser(description="Incremental vr信吧 VR-DHI & VR-UAI updater")
    parser.add_argument("--full", action="store_true", help="Force full 30-day bootstrap fetch")
    parser.add_argument("--proxy", action="store_true", help="Honor system/env proxy in aiotieba")
    parser.add_argument("--concurrency", type=int, default=16, help="Concurrent get_posts requests")
    parser.add_argument("--seed-from", type=str, default="", help="Seed v2 cache from local threads_raw.jsonl + posts_full.jsonl dir")
    parser.add_argument("--seed-end-ts", type=int, default=0, help="Override end_ts when seeding")
    parser.add_argument("--recompute-only", action="store_true", help="Recompute outputs from existing local cache without Tieba network fetch")
    parser.add_argument("--sync-avatars", action="store_true", help="Also run incremental avatar fetch (Tieba users + Bilibili streamers) when using --recompute-only")
    parser.add_argument("--sync-streamer-avatars", action="store_true", help="Sync only Bilibili streamer avatars when using --recompute-only")
    parser.add_argument("--skip-avatars", action="store_true", help="Skip avatar fetch during normal sync")
    args = parser.parse_args()

    roster = compile_roster()
    ext_roster = compile_external()
    use_proxy = args.proxy or bool(os.environ.get("TIEBA_USE_PROXY")) or bool(os.environ.get("HTTPS_PROXY"))

    if args.seed_from:
        store = seed_store_from_local_raw(args.seed_from, roster, ext_roster, end_ts=args.seed_end_ts or None)
        payload, discussed, user_rows = compute_dashboard_outputs(store, roster, ext_roster, end_ts=args.seed_end_ts or None)
        write_outputs(payload, discussed, user_rows, store)
        return

    if args.recompute_only:
        store = load_cache()
        end_ts = int(store.get("last_sync_ts") or time.time())
        payload, discussed, user_rows = compute_dashboard_outputs(store, roster, ext_roster, end_ts=end_ts)
        if args.sync_avatars:
            asyncio.run(sync_avatars(store, payload, user_rows, use_proxy=use_proxy, concurrency=args.concurrency))
            asyncio.run(sync_streamer_avatars(payload, use_proxy=use_proxy, concurrency=min(args.concurrency, 6)))
        elif args.sync_streamer_avatars:
            asyncio.run(sync_streamer_avatars(payload, use_proxy=use_proxy, concurrency=min(args.concurrency, 6)))
        write_outputs(payload, discussed, user_rows, store)
        return

    store = load_cache()
    try:
        store = asyncio.run(sync_tieba(store, roster, ext_roster, full=args.full, use_proxy=use_proxy, concurrency=args.concurrency))
    except Exception as exc:
        print(f"[ERROR] Tieba sync failed: {exc}", file=sys.stderr, flush=True)
        sys.exit(2)

    payload, discussed, user_rows = compute_dashboard_outputs(store, roster, ext_roster)
    if not args.skip_avatars:
        try:
            asyncio.run(sync_avatars(store, payload, user_rows, use_proxy=use_proxy, concurrency=args.concurrency))
        except Exception as exc:
            print(f"[WARN] Tieba user avatar sync failed (continuing): {exc}", file=sys.stderr, flush=True)
        try:
            asyncio.run(sync_streamer_avatars(payload, use_proxy=use_proxy, concurrency=min(args.concurrency, 6)))
        except Exception as exc:
            print(f"[WARN] Bilibili streamer avatar sync failed (continuing): {exc}", file=sys.stderr, flush=True)
    write_outputs(payload, discussed, user_rows, store)


if __name__ == "__main__":
    main()
