"""Statistical association engine & static JSON exporter for VR Fans Constellation.

Implements Section 5 of the technical design specification:
  - 4 rolling windows (7d, 30d, 90d, all) with snapshot-set dedup optimization
  - 5 fan tiers (all, casual 1-10, mid 11-20, core 21+, guard 1..3) with independent subgraph recalculation
  - Adaptive k-binning with automatic left-merge on sparse high-k bins
  - Leave-one-out de-contaminated baseline E(A_r -> B_c) & expected overlap mu
  - Bayesian smoothed lift (m=5), Gamma-Poisson 95% lower bound (m0=2),
    signed Dunning G-test, delta_pp, and excess_cnt
  - Symmetric undirected graph edge fusion, dual-threshold noise gating,
    and per-streamer Top-8 default backbone extraction
  - Full 5x5 medal-level overlap matrix per streamer per window
  - Daily activity trends export (trends.json)

Privacy guarantee: exported JSON files under fans_data/ contain ONLY streamer-level
macro aggregates and NEVER include viewer UIDs, user_keys, or viewer names.
"""

from __future__ import annotations

import datetime
import json
import math
import re
import sqlite3
import sys
import time
from pathlib import Path
from typing import Any

import numpy as np
import scipy.sparse as sp
from scipy.stats import gamma as scipy_gamma

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_DIR = SCRIPT_DIR.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from vr_lexicon import VR_BILIBILI_MIDS, VR_ROSTER

TZ_CN = datetime.timezone(datetime.timedelta(hours=8))

WINDOWS: tuple[str, ...] = ("7d", "30d", "90d", "all")
WINDOW_DAYS: dict[str, int | None] = {"7d": 7, "30d": 30, "90d": 90, "all": None}
TIERS: tuple[str, ...] = ("all", "casual", "mid", "core", "guard")
TIER_X_MIN: dict[str, int] = {"all": 5, "casual": 5, "mid": 5, "core": 3, "guard": 3}

# Base k-bin edges for np.searchsorted(..., side="right"):
# 0 -> 0, 1 -> 1, 2 -> 2, 3 -> 3, 4-5 -> 4, 6-9 -> 5, 10-15 -> 6, 16+ -> 7
K_BIN_EDGES = np.array([1, 2, 3, 4, 6, 10, 16], dtype=np.int64)
NUM_K_BINS = 8

# Algorithm constants (Section 5.2)
SMOOTH_PRIOR_M = 5.0
LOWER_PRIOR_M0 = 2.0
LOWER_ALPHA = 0.05
EDGE_MIN_LIFT_LOWER = 1.10
EDGE_MIN_G_SCORE = 2.0
BACKBONE_TOP_K = 8
MATRIX_TOP_K = 5

# Group palette aligned with js/visuals.js GEN_GROUPS
GROUPS: list[dict[str, str]] = [
    {"id": "29", "label": "29期", "color": "#db2777"},
    {"id": "28", "label": "28期", "color": "#0891b2"},
    {"id": "27", "label": "27期", "color": "#2563eb"},
    {"id": "24-26", "label": "24–26期", "color": "#059669"},
    {"id": "20-23", "label": "20–23期", "color": "#7c3aed"},
    {"id": "17-19", "label": "17–19期", "color": "#d97706"},
    {"id": "old", "label": "1–16期元老", "color": "#e11d48"},
    {"id": "link", "label": "Link / Star", "color": "#6366f1"},
]


def map_group_id(gen: str, branch: str) -> str:
    """Map VR generation & branch into the 7 canonical frontend group ids."""
    br = (branch or "").strip()
    g = (gen or "").strip()
    if br in ("Link", "Star") or g in ("Link", "Star") or g.startswith("Link") or g.startswith("Star"):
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


def k_to_base_bin(k: np.ndarray) -> np.ndarray:
    """Map non-negative integer k_A counts into base bins [0, 1, 2, 3, 4-5, 6-9, 10-15, 16+]."""
    k_arr = np.asarray(k, dtype=np.int64)
    return np.searchsorted(K_BIN_EDGES, k_arr, side="right").astype(np.int64)


def level_to_bin(levels: np.ndarray) -> np.ndarray:
    """Map medal level into 5 bins: 0 (1-10), 1 (11-20), 2 (21-30), 3 (31-40), 4 (41+)."""
    lvl = np.asarray(levels, dtype=np.int64)
    return np.clip((lvl - 1) // 10, 0, 4).astype(np.int8)


def compute_bin_merge_matrix(non_a_counts: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Adaptive left-merge for positive k-bins (b >= 2 merging left toward b = 1).

    Bin 0 (k_A == 0) is strictly isolated and never merged into or out of.
    High non-A bins with count < min_bin merge left into b - 1, where:
        min_bin = min(100, max(20, total_non_A // 25))

    Returns:
        merge_mat: (8, 8) float64 matrix mapping base bins -> merged bins.
        eff_counts: (8,) int64 merged non-A bin sizes.
        merge_map: (8,) int64 array where merge_map[orig_b] = final_b.
    """
    counts = np.asarray(non_a_counts, dtype=np.int64).copy()
    total_non_a = int(counts[1:].sum())
    min_bin = min(100, max(20, total_non_a // 25))

    merge_map = np.arange(NUM_K_BINS, dtype=np.int64)
    eff_counts = counts.copy()
    for b in range(NUM_K_BINS - 1, 1, -1):
        if eff_counts[b] < min_bin:
            eff_counts[b - 1] += eff_counts[b]
            eff_counts[b] = 0
            merge_map[merge_map == b] = b - 1

    merge_mat = np.zeros((NUM_K_BINS, NUM_K_BINS), dtype=np.float64)
    for orig_b, final_b in enumerate(merge_map):
        merge_mat[final_b, orig_b] = 1.0
    return merge_mat, eff_counts, merge_map


def compute_dunning_g_score(x: np.ndarray, mu: np.ndarray, n: np.ndarray) -> np.ndarray:
    """Vectorized signed Dunning log-likelihood ratio G-test score.

    G = 2 * [ X * ln(X / mu) + (n - X) * ln((n - X) / (n - mu)) ]
    S_G = sgn(X - mu) * sqrt(G)

    Boundary protections:
      - 0 * ln(0) := 0
      - mu and (n - mu) clamped below at 1e-9
      - if X >= n, the second term is 0
      - G clamped below at 0.0 against float rounding noise
    """
    x_f = np.asarray(x, dtype=np.float64)
    mu_f = np.asarray(mu, dtype=np.float64)
    n_f = np.asarray(n, dtype=np.float64)

    mu_safe = np.maximum(mu_f, 1e-9)
    n_minus_mu_safe = np.maximum(n_f - mu_f, 1e-9)

    rem_x = n_f - x_f
    term1 = np.where(x_f > 0.0, x_f * np.log(np.maximum(x_f, 1e-12) / mu_safe), 0.0)
    term2 = np.where(rem_x > 0.0, rem_x * np.log(np.maximum(rem_x, 1e-12) / n_minus_mu_safe), 0.0)

    g_val = np.maximum(2.0 * (term1 + term2), 0.0)
    root_g = np.sqrt(g_val)
    return np.where(x_f > mu_f, root_g, np.where(x_f < mu_f, -root_g, 0.0))


def compute_lift_smooth(x: np.ndarray, mu: np.ndarray, m: float = SMOOTH_PRIOR_M) -> np.ndarray:
    """Bayesian smoothed lift: (X + m) / (mu + m)."""
    x_f = np.asarray(x, dtype=np.float64)
    mu_f = np.asarray(mu, dtype=np.float64)
    return (x_f + m) / (mu_f + m)


def compute_lift_lower(x: np.ndarray, mu: np.ndarray, m0: float = LOWER_PRIOR_M0, alpha: float = LOWER_ALPHA) -> np.ndarray:
    """Gamma-Poisson lower bound: gamma.ppf(alpha, a=X+m0, scale=1/(mu+m0))."""
    x_f = np.asarray(x, dtype=np.float64)
    mu_f = np.asarray(mu, dtype=np.float64)
    return np.asarray(scipy_gamma.ppf(alpha, a=x_f + m0, scale=1.0 / (mu_f + m0)), dtype=np.float64)


def compute_directed_metrics(x: np.ndarray, mu: np.ndarray, n: np.ndarray) -> dict[str, np.ndarray]:
    """Compute all 4 directed association metrics (Section 5.2 Step 3) on arrays."""
    x_f = np.asarray(x, dtype=np.float64)
    mu_f = np.asarray(mu, dtype=np.float64)
    n_f = np.asarray(n, dtype=np.float64)

    obs = np.divide(x_f, n_f, out=np.zeros_like(x_f, dtype=np.float64), where=n_f > 0.0)
    exp = np.divide(mu_f, n_f, out=np.zeros_like(mu_f, dtype=np.float64), where=n_f > 0.0)

    return {
        "lift_smooth": compute_lift_smooth(x_f, mu_f),
        "lift_lower": compute_lift_lower(x_f, mu_f),
        "g_score": compute_dunning_g_score(x_f, mu_f, n_f),
        "delta_pp": (obs - exp) * 100.0,
        "excess_cnt": x_f - mu_f,
    }


def _build_vr_lookup() -> tuple[dict[int, dict[str, Any]], dict[int, int]]:
    """Build ruid -> VR roster metadata and canonical order index."""
    lookup: dict[int, dict[str, Any]] = {}
    order: dict[int, int] = {}
    for idx, entry in enumerate(VR_ROSTER):
        sid = entry["id"]
        ruid = VR_BILIBILI_MIDS.get(sid)
        if ruid is None:
            continue
        ruid_int = int(ruid)
        order[ruid_int] = idx
        lookup[ruid_int] = {
            "ruid": ruid_int,
            "name": sid,
            "en": entry.get("en", ""),
            "gen": entry.get("gen", ""),
            "br": entry.get("branch", "VRP"),
            "st": entry.get("status", "现役"),
            "group": map_group_id(entry.get("gen", ""), entry.get("branch", "VRP")),
            "room_id": 0,
            "medal_name": "",
            "uname": "",
        }
    return lookup, order


def load_streamer_catalog(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    """Load streamer metadata from SQLite overlaid onto VR_ROSTER conventions.

    Includes all streamers present in SQLite (streamers, daily_medal_snapshots,
    daily_streamer_stats). For VR members, `name` is guaranteed to match the exact
    VR_ROSTER `id` (matching streamer_avatars.json).
    """
    vr_lookup, vr_order = _build_vr_lookup()
    catalog: dict[int, dict[str, Any]] = {}

    # Inspect streamers table columns defensively
    cur = conn.cursor()
    cur.execute("PRAGMA table_info(streamers)")
    cols = [row[1] for row in cur.fetchall()]

    if cols:
        select_cols = ", ".join(cols)
        cur.execute(f"SELECT {select_cols} FROM streamers")
        for row in cur.fetchall():
            rec = dict(zip(cols, row))
            ruid = int(rec["ruid"])
            short_name = (rec.get("short_name") or rec.get("name") or "").strip()
            uname = (rec.get("uname") or "").strip()
            medal_name = (rec.get("medal_name") or "").strip()
            room_id = int(rec.get("room_id") or 0)
            db_group = (rec.get("group_id") or rec.get("group") or "").strip()
            db_status = (rec.get("status") or "").strip()

            if ruid in vr_lookup:
                meta = dict(vr_lookup[ruid])
                if room_id:
                    meta["room_id"] = room_id
                if medal_name:
                    meta["medal_name"] = medal_name
                if uname:
                    meta["uname"] = uname
                if db_group and db_group in {g["id"] for g in GROUPS}:
                    meta["group"] = db_group
            else:
                meta = {
                    "ruid": ruid,
                    "name": short_name or uname or str(ruid),
                    "en": (rec.get("en_name") or rec.get("en") or "").strip(),
                    "gen": rec.get("gen", "") or "",
                    "br": rec.get("branch", "") or "VRP",
                    "st": db_status or "现役",
                    "group": db_group if db_group in {g["id"] for g in GROUPS} else "old",
                    "room_id": room_id,
                    "medal_name": medal_name,
                    "uname": uname or short_name,
                }
            catalog[ruid] = meta

    # Ensure any ruid appearing in snapshots or daily_streamer_stats is represented
    for tbl in ("daily_medal_snapshots", "daily_streamer_stats"):
        try:
            cur.execute(f"SELECT DISTINCT ruid FROM {tbl}")
            for (raw_ruid,) in cur.fetchall():
                ruid = int(raw_ruid)
                if ruid not in catalog:
                    if ruid in vr_lookup:
                        catalog[ruid] = dict(vr_lookup[ruid])
                    else:
                        catalog[ruid] = {
                            "ruid": ruid,
                            "name": str(ruid),
                            "en": "",
                            "gen": "",
                            "br": "VRP",
                            "st": "现役",
                            "group": "old",
                            "room_id": 0,
                            "medal_name": "",
                            "uname": "",
                        }
        except sqlite3.OperationalError:
            pass

    streamers = list(catalog.values())
    streamers.sort(key=lambda s: (vr_order.get(s["ruid"], 10_000_000), s["ruid"]))
    return streamers


def get_available_snapshot_dates(conn: sqlite3.Connection) -> list[str]:
    """Return sorted distinct snapshot_date strings present in daily_medal_snapshots."""
    cur = conn.cursor()
    cur.execute("SELECT DISTINCT snapshot_date FROM daily_medal_snapshots ORDER BY snapshot_date ASC")
    return [str(r[0]) for r in cur.fetchall() if r[0]]


def resolve_window_dates(all_dates: list[str], window: str) -> list[str]:
    """Resolve the exact list of snapshot_dates belonging to a rolling window."""
    if not all_dates:
        return []
    days = WINDOW_DAYS[window]
    if days is None:
        return list(all_dates)
    latest_dt = datetime.date.fromisoformat(all_dates[-1])
    start_dt = latest_dt - datetime.timedelta(days=days - 1)
    start_str = start_dt.isoformat()
    return [d for d in all_dates if d >= start_str]


def fetch_window_edges(
    conn: sqlite3.Connection,
    start_date: str,
    end_date: str,
    ruid_to_idx: dict[int, int],
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Load deduplicated (ruid, user_key) edges in [start_date, end_date].

    Deduplication per (ruid, user_key):
      - level = MAX(level)
      - guard_level = best guard where 1 > 2 > 3 > 0

    Returns:
      (user_idx, streamer_idx, levels, guards) as 1D NumPy arrays.
    """
    cur = conn.cursor()
    cur.execute(
        """
        SELECT
            ruid,
            user_key,
            MAX(level) AS max_level,
            COALESCE(MIN(CASE WHEN guard_level IN (1, 2, 3) THEN guard_level END), 0) AS best_guard
        FROM daily_medal_snapshots
        WHERE snapshot_date >= ? AND snapshot_date <= ?
        GROUP BY ruid, user_key
        """,
        (start_date, end_date),
    )

    s_chunks: list[np.ndarray] = []
    u_chunks: list[np.ndarray] = []
    l_chunks: list[np.ndarray] = []
    g_chunks: list[np.ndarray] = []

    while True:
        rows = cur.fetchmany(100_000)
        if not rows:
            break
        s_list: list[int] = []
        u_list: list[int] = []
        l_list: list[int] = []
        g_list: list[int] = []
        for ruid, ukey, lvl, grd in rows:
            sidx = ruid_to_idx.get(int(ruid))
            if sidx is None:
                continue
            s_list.append(sidx)
            u_list.append(int(ukey))
            l_list.append(int(lvl or 1))
            g_list.append(int(grd or 0))
        if s_list:
            s_chunks.append(np.array(s_list, dtype=np.int32))
            u_chunks.append(np.array(u_list, dtype=np.int64))
            l_chunks.append(np.array(l_list, dtype=np.int16))
            g_chunks.append(np.array(g_list, dtype=np.int8))

    if not s_chunks:
        return (
            np.empty(0, dtype=np.int32),
            np.empty(0, dtype=np.int32),
            np.empty(0, dtype=np.int16),
            np.empty(0, dtype=np.int8),
        )

    streamer_idx = np.concatenate(s_chunks)
    raw_ukeys = np.concatenate(u_chunks)
    levels = np.concatenate(l_chunks)
    guards = np.concatenate(g_chunks)

    _, user_idx = np.unique(raw_ukeys, return_inverse=True)
    return user_idx.astype(np.int32), streamer_idx, levels, guards


def _filter_tier_mask(levels: np.ndarray, guards: np.ndarray, tier: str) -> np.ndarray:
    """Return boolean mask of edges belonging to a fan tier."""
    if tier == "all":
        return np.ones(len(levels), dtype=bool)
    if tier == "casual":
        return (levels >= 1) & (levels <= 10)
    if tier == "mid":
        return (levels >= 11) & (levels <= 20)
    if tier == "core":
        return levels >= 21
    if tier == "guard":
        return (guards >= 1) & (guards <= 3)
    raise ValueError(f"Unknown tier: {tier}")


def compute_tier_graph(
    user_idx: np.ndarray,
    streamer_idx: np.ndarray,
    levels: np.ndarray,
    guards: np.ndarray,
    streamers: list[dict[str, Any]],
    window: str,
    tier: str,
    actual_days: int,
    date_range: list[str],
) -> dict[str, Any]:
    """Compute independent-subgraph constellation graph for one (window, tier)."""
    mask = _filter_tier_mask(levels, guards, tier)
    sub_u_raw = user_idx[mask]
    sub_s = streamer_idx[mask]
    sub_lvl = levels[mask]
    sub_grd = guards[mask]

    num_streamers = len(streamers)
    if len(sub_u_raw) == 0 or num_streamers == 0:
        return {
            "meta": {
                "window": window,
                "actual_days": actual_days,
                "tier": tier,
                "date_range": date_range,
                "unique_users": 0,
                "cross_room_users": 0,
                "cross_room_ratio": 0.0,
                "streamer_count": 0,
            },
            "nodes": [],
            "edges": [],
        }

    # Re-index users inside this independent tier subgraph so every user has deg >= 1
    _, sub_u = np.unique(sub_u_raw, return_inverse=True)
    sub_u = sub_u.astype(np.int32)
    num_users = int(sub_u.max()) + 1

    # Binary user x streamer sparse matrix M
    ones = np.ones(len(sub_u), dtype=np.float64)
    m_csr = sp.csr_matrix((ones, (sub_u, sub_s)), shape=(num_users, num_streamers), dtype=np.float64)
    m_csr.sum_duplicates()
    m_csr.data[:] = 1.0
    m_csc = m_csr.tocsc()

    # Degree per user inside this tier subgraph
    deg = np.asarray(m_csr.sum(axis=1)).ravel().astype(np.int64)
    cross_user_mask = deg >= 2
    cross_room_users = int(cross_user_mask.sum())
    cross_room_ratio = round(cross_room_users / num_users, 4) if num_users > 0 else 0.0

    # Per-streamer stats within this tier subgraph
    lit_counts = np.asarray(m_csc.sum(axis=0)).ravel().astype(np.int64)
    cross_counts = np.asarray(m_csr[cross_user_mask, :].sum(axis=0)).ravel().astype(np.int64)

    is_guard_edge = (sub_grd >= 1) & (sub_grd <= 3)
    guard_counts = np.bincount(sub_s[is_guard_edge], minlength=num_streamers).astype(np.int64)

    lvl_bins = level_to_bin(sub_lvl)
    level_dist = np.zeros((num_streamers, 5), dtype=np.int64)
    np.add.at(level_dist, (sub_s, lvl_bins), 1)

    # Precompute global base-bin statistics for deg(u) across all users in subgraph
    base_bin_d = k_to_base_bin(deg)
    global_bin_counts = np.bincount(base_bin_d, minlength=NUM_K_BINS).astype(np.int64)
    h_all = sp.csr_matrix(
        (np.ones(num_users, dtype=np.float64), (base_bin_d, np.arange(num_users, dtype=np.int32))),
        shape=(NUM_K_BINS, num_users),
    )
    global_bin_b = (h_all @ m_csr).toarray()  # (8, S)

    # Pairwise exact overlap matrix X = M^T M
    overlap_mat = (m_csc.T @ m_csr).toarray().astype(np.float64)  # (S, S)

    # Compute directed expected overlap matrix mu[i, j] = mu(i -> j)
    mu_mat = np.zeros((num_streamers, num_streamers), dtype=np.float64)
    indptr = m_csc.indptr
    indices = m_csc.indices

    for i in range(num_streamers):
        start_p, end_p = indptr[i], indptr[i + 1]
        n_a = end_p - start_p
        if n_a == 0:
            continue
        u_a = indices[start_p:end_p]
        d_a = deg[u_a]
        b_d_a = base_bin_d[u_a]
        b_k_a = k_to_base_bin(d_a - 1)

        a_d_counts = np.bincount(b_d_a, minlength=NUM_K_BINS).astype(np.int64)
        non_a_counts = global_bin_counts - a_d_counts
        merge_mat, eff_non_a_counts, _ = compute_bin_merge_matrix(non_a_counts)

        m_a = m_csr[u_a, :]
        ones_a = np.ones(n_a, dtype=np.float64)
        cols_a = np.arange(n_a, dtype=np.int32)
        h_da = sp.csr_matrix((ones_a, (b_d_a, cols_a)), shape=(NUM_K_BINS, n_a))
        a_d_b = (h_da @ m_a).toarray()

        non_a_b = np.maximum(global_bin_b - a_d_b, 0.0)
        merged_non_a_b = merge_mat @ non_a_b  # (8, S)

        a_k_counts = np.bincount(b_k_a, minlength=NUM_K_BINS).astype(np.float64)
        merged_a_k_counts = merge_mat @ a_k_counts  # (8,)

        p_mat = np.zeros((NUM_K_BINS, num_streamers), dtype=np.float64)
        need_fallback = False
        for b in range(1, NUM_K_BINS):
            if eff_non_a_counts[b] > 0:
                p_mat[b, :] = merged_non_a_b[b, :] / float(eff_non_a_counts[b])
            elif merged_a_k_counts[b] > 0:
                need_fallback = True

        if need_fallback:
            h_ka = sp.csr_matrix((ones_a, (b_k_a, cols_a)), shape=(NUM_K_BINS, n_a))
            merged_a_k_b = merge_mat @ (h_ka @ m_a).toarray()
            for b in range(1, NUM_K_BINS):
                if eff_non_a_counts[b] == 0 and merged_a_k_counts[b] > 0:
                    p_mat[b, :] = merged_a_k_b[b, :] / merged_a_k_counts[b]

        # p_mat[0, :] stays 0.0 (b=0 cannot overlap with any B != A)
        mu_mat[i, :] = merged_a_k_counts @ p_mat

    # Undirected edge fusion & gating (Step 4)
    x_min = TIER_X_MIN[tier]
    upper_i, upper_j = np.triu_indices(num_streamers, k=1)
    pair_overlap = overlap_mat[upper_i, upper_j]
    cand_mask = (pair_overlap >= x_min) & (lit_counts[upper_i] > 0) & (lit_counts[upper_j] > 0)

    cand_i = upper_i[cand_mask]
    cand_j = upper_j[cand_mask]

    edges: list[dict[str, Any]] = []
    if len(cand_i) > 0:
        x_ab = pair_overlap[cand_mask]
        mu_ab = mu_mat[cand_i, cand_j]
        mu_ba = mu_mat[cand_j, cand_i]
        n_a_vec = lit_counts[cand_i].astype(np.float64)
        n_b_vec = lit_counts[cand_j].astype(np.float64)

        m_ab = compute_directed_metrics(x_ab, mu_ab, n_a_vec)
        m_ba = compute_directed_metrics(x_ab, mu_ba, n_b_vec)

        lift_ab = m_ab["lift_smooth"]
        lift_ba = m_ba["lift_smooth"]
        weight = 0.5 * (np.log(lift_ab) + np.log(lift_ba))
        lift_sym = np.exp(weight)
        lower_sym = np.sqrt(np.maximum(m_ab["lift_lower"], 0.0) * np.maximum(m_ba["lift_lower"], 0.0))
        g_sym = np.minimum(m_ab["g_score"], m_ba["g_score"])

        gate = (lower_sym > EDGE_MIN_LIFT_LOWER) & (g_sym > EDGE_MIN_G_SCORE)
        kept_idx = np.nonzero(gate)[0]

        for k in kept_idx:
            si = int(cand_i[k])
            sj = int(cand_j[k])
            edges.append(
                {
                    "_si": si,
                    "_sj": sj,
                    "source": streamers[si]["ruid"],
                    "target": streamers[sj]["ruid"],
                    "overlap": int(round(x_ab[k])),
                    "weight": round(float(weight[k]), 4),
                    "lift_smooth": round(float(lift_sym[k]), 4),
                    "lift_ab": round(float(lift_ab[k]), 4),
                    "lift_ba": round(float(lift_ba[k]), 4),
                    "lift_lower": round(float(lower_sym[k]), 4),
                    "g_score": round(float(g_sym[k]), 3),
                    "delta_pp_ab": round(float(m_ab["delta_pp"][k]), 3),
                    "delta_pp_ba": round(float(m_ba["delta_pp"][k]), 3),
                    "excess_cnt_ab": round(float(m_ab["excess_cnt"][k]), 3),
                    "excess_cnt_ba": round(float(m_ba["excess_cnt"][k]), 3),
                    "is_default_backbone": False,
                }
            )

    # Default backbone: union of each streamer's Top 8 edges by weight
    incident: list[list[tuple[float, float, int, int, int]]] = [[] for _ in range(num_streamers)]
    for e_idx, e in enumerate(edges):
        si, sj = e["_si"], e["_sj"]
        incident[si].append((e["weight"], e["lift_lower"], e["overlap"], -streamers[sj]["ruid"], e_idx))
        incident[sj].append((e["weight"], e["lift_lower"], e["overlap"], -streamers[si]["ruid"], e_idx))

    backbone_set: set[int] = set()
    for s_edges in incident:
        if not s_edges:
            continue
        s_edges.sort(reverse=True)
        for item in s_edges[:BACKBONE_TOP_K]:
            backbone_set.add(item[4])

    degree_default = np.zeros(num_streamers, dtype=np.int64)
    for e_idx, e in enumerate(edges):
        if e_idx in backbone_set:
            e["is_default_backbone"] = True
            degree_default[e["_si"]] += 1
            degree_default[e["_sj"]] += 1
        del e["_si"]
        del e["_sj"]

    edges.sort(key=lambda e: (-e["weight"], -e["lift_lower"], -e["overlap"], e["source"], e["target"]))

    nodes: list[dict[str, Any]] = []
    for i, s in enumerate(streamers):
        lit = int(lit_counts[i])
        if lit <= 0:
            continue
        cross = int(cross_counts[i])
        nodes.append(
            {
                "ruid": s["ruid"],
                "name": s["name"],
                "gen": s["gen"],
                "group": s["group"],
                "medal_name": s["medal_name"],
                "lit_users": lit,
                "guard_users": int(guard_counts[i]),
                "cross_users": cross,
                "cross_ratio": round(cross / lit, 4),
                "level_dist": [int(v) for v in level_dist[i]],
                "degree_default": int(degree_default[i]),
            }
        )
    nodes.sort(key=lambda nd: (-nd["lit_users"], nd["ruid"]))

    return {
        "meta": {
            "window": window,
            "actual_days": actual_days,
            "tier": tier,
            "date_range": date_range,
            "unique_users": num_users,
            "cross_room_users": cross_room_users,
            "cross_room_ratio": cross_room_ratio,
            "streamer_count": len(nodes),
        },
        "nodes": nodes,
        "edges": edges,
    }


def compute_5x5_matrices(
    user_idx: np.ndarray,
    streamer_idx: np.ndarray,
    levels: np.ndarray,
    streamers: list[dict[str, Any]],
    window: str,
    actual_days: int,
) -> dict[int, dict[str, Any]]:
    """Compute per-streamer 5x5 medal-level overlap matrices on full-window users."""
    num_streamers = len(streamers)
    empty_cells = {
        f"{r}_{c}": {"top_by_lift": [], "top_by_delta_pp": [], "top_by_overlap": []}
        for r in range(5)
        for c in range(5)
    }

    if len(user_idx) == 0 or num_streamers == 0:
        return {
            s["ruid"]: {
                "ruid": s["ruid"],
                "name": s["name"],
                "window": window,
                "actual_days": actual_days,
                "row_totals": [0, 0, 0, 0, 0],
                "cells": {k: {lk: [] for lk in v} for k, v in empty_cells.items()},
            }
            for s in streamers
        }

    num_users = int(user_idx.max()) + 1
    ones = np.ones(len(user_idx), dtype=np.float64)

    # Full-window binary matrix M (U x S) for k_A(u) = deg(u) - I(u in A)
    m_csr = sp.csr_matrix((ones, (user_idx, streamer_idx)), shape=(num_users, num_streamers), dtype=np.float64)
    m_csr.sum_duplicates()
    m_csr.data[:] = 1.0

    # Level-binned sparse matrix M_lvl (U x 5S): col = 5 * j + c
    lvl_bins = level_to_bin(levels).astype(np.int32)
    lvl_cols = streamer_idx.astype(np.int32) * 5 + lvl_bins
    m_lvl_csr = sp.csr_matrix((ones, (user_idx, lvl_cols)), shape=(num_users, num_streamers * 5), dtype=np.float64)
    m_lvl_csr.sum_duplicates()
    m_lvl_csr.data[:] = 1.0

    # Store each streamer's (u_a, row_bin_a) using CSC with data = level_bin + 1
    m_bin_csc = sp.csc_matrix(
        ((lvl_bins + 1).astype(np.int8), (user_idx, streamer_idx)),
        shape=(num_users, num_streamers),
    )

    deg = np.asarray(m_csr.sum(axis=1)).ravel().astype(np.int64)
    base_bin_d = k_to_base_bin(deg)
    global_bin_counts = np.bincount(base_bin_d, minlength=NUM_K_BINS).astype(np.int64)

    h_all = sp.csr_matrix(
        (np.ones(num_users, dtype=np.float64), (base_bin_d, np.arange(num_users, dtype=np.int32))),
        shape=(NUM_K_BINS, num_users),
    )
    global_bin_blvl = (h_all @ m_lvl_csr).toarray()  # (8, 5S)

    ruids = [s["ruid"] for s in streamers]
    names = [s["name"] for s in streamers]
    indptr = m_bin_csc.indptr
    indices = m_bin_csc.indices
    bin_data = m_bin_csc.data

    matrices: dict[int, dict[str, Any]] = {}
    all_s_indices = np.arange(num_streamers, dtype=np.int32)

    for i in range(num_streamers):
        start_p, end_p = indptr[i], indptr[i + 1]
        n_a = end_p - start_p
        if n_a == 0:
            matrices[ruids[i]] = {
                "ruid": ruids[i],
                "name": names[i],
                "window": window,
                "actual_days": actual_days,
                "row_totals": [0, 0, 0, 0, 0],
                "cells": {k: {lk: [] for lk in v} for k, v in empty_cells.items()},
            }
            continue

        u_a = indices[start_p:end_p]
        row_bin_a = (bin_data[start_p:end_p] - 1).astype(np.int64)
        d_a = deg[u_a]
        b_d_a = base_bin_d[u_a]
        b_k_a = k_to_base_bin(d_a - 1)

        a_d_counts = np.bincount(b_d_a, minlength=NUM_K_BINS).astype(np.int64)
        non_a_counts = global_bin_counts - a_d_counts
        merge_mat, eff_non_a_counts, _ = compute_bin_merge_matrix(non_a_counts)

        m_lvl_a = m_lvl_csr[u_a, :]
        ones_a = np.ones(n_a, dtype=np.float64)
        cols_a = np.arange(n_a, dtype=np.int32)

        # De-contaminated non-A background counts for all 5S target columns
        h_da = sp.csr_matrix((ones_a, (b_d_a, cols_a)), shape=(NUM_K_BINS, n_a))
        a_d_blvl = (h_da @ m_lvl_a).toarray()
        non_a_blvl = np.maximum(global_bin_blvl - a_d_blvl, 0.0)
        merged_non_a_blvl = merge_mat @ non_a_blvl  # (8, 5S)

        a_k_counts = np.bincount(b_k_a, minlength=NUM_K_BINS).astype(np.float64)
        merged_a_k_counts = merge_mat @ a_k_counts

        p_lvl = np.zeros((NUM_K_BINS, num_streamers * 5), dtype=np.float64)
        need_fallback = False
        for b in range(1, NUM_K_BINS):
            if eff_non_a_counts[b] > 0:
                p_lvl[b, :] = merged_non_a_blvl[b, :] / float(eff_non_a_counts[b])
            elif merged_a_k_counts[b] > 0:
                need_fallback = True

        if need_fallback:
            h_ka = sp.csr_matrix((ones_a, (b_k_a, cols_a)), shape=(NUM_K_BINS, n_a))
            merged_a_k_blvl = merge_mat @ (h_ka @ m_lvl_a).toarray()
            for b in range(1, NUM_K_BINS):
                if eff_non_a_counts[b] == 0 and merged_a_k_counts[b] > 0:
                    p_lvl[b, :] = merged_a_k_blvl[b, :] / merged_a_k_counts[b]

        # Row-stratified counts A_r x G_b and exact overlaps X(A_r, B_c)
        r_mat = sp.csr_matrix((ones_a, (row_bin_a, cols_a)), shape=(5, n_a))
        x_5x5 = (r_mat @ m_lvl_a).toarray()  # (5, 5S)

        a_r_k_counts = np.zeros((5, NUM_K_BINS), dtype=np.float64)
        np.add.at(a_r_k_counts, (row_bin_a, b_k_a), 1.0)
        row_totals = a_r_k_counts.sum(axis=1).astype(np.int64)
        merged_a_r_k = a_r_k_counts @ merge_mat.T  # (5, 8)
        mu_5x5 = merged_a_r_k @ p_lvl  # (5, 5S)

        # Reshape to (5 rows, S target streamers, 5 target cols)
        x_3d = x_5x5.reshape(5, num_streamers, 5)
        mu_3d = mu_5x5.reshape(5, num_streamers, 5)

        other_mask = all_s_indices != i
        cells: dict[str, dict[str, list[dict[str, Any]]]] = {}

        for r in range(5):
            n_r = int(row_totals[r])
            for c in range(5):
                key = f"{r}_{c}"
                if n_r == 0:
                    cells[key] = {"top_by_lift": [], "top_by_delta_pp": [], "top_by_overlap": []}
                    continue

                x_col = x_3d[r, :, c]
                mu_col = mu_3d[r, :, c]
                valid = other_mask & (x_col >= 1.0)
                cand_s = np.nonzero(valid)[0]

                if len(cand_s) == 0:
                    cells[key] = {"top_by_lift": [], "top_by_delta_pp": [], "top_by_overlap": []}
                    continue

                xv = x_col[cand_s]
                muv = mu_col[cand_s]
                nv = np.full(len(cand_s), float(n_r), dtype=np.float64)
                met = compute_directed_metrics(xv, muv, nv)

                items: list[dict[str, Any]] = []
                for idx_k, sj in enumerate(cand_s):
                    sj_int = int(sj)
                    items.append(
                        {
                            "ruid": ruids[sj_int],
                            "name": names[sj_int],
                            "overlap": int(round(xv[idx_k])),
                            "lift_smooth": round(float(met["lift_smooth"][idx_k]), 4),
                            "lift_lower": round(float(met["lift_lower"][idx_k]), 4),
                            "delta_pp": round(float(met["delta_pp"][idx_k]), 3),
                            "excess_cnt": round(float(met["excess_cnt"][idx_k]), 3),
                            "g_score": round(float(met["g_score"][idx_k]), 3),
                        }
                    )

                # top_by_lift: prefer lift_lower > 1.0 & overlap >= 2 when available,
                # else fall back to best available overlap >= 1 ranked by lift_lower.
                strict_lift = [it for it in items if it["lift_lower"] > 1.0 and it["overlap"] >= 2]
                if strict_lift:
                    strict_lift.sort(key=lambda it: (-it["lift_smooth"], -it["lift_lower"], -it["overlap"], it["ruid"]))
                    top_lift = strict_lift[:MATRIX_TOP_K]
                else:
                    fallback_lift = sorted(
                        items,
                        key=lambda it: (-it["lift_lower"], -it["lift_smooth"], -it["overlap"], it["ruid"]),
                    )
                    top_lift = fallback_lift[:MATRIX_TOP_K]

                top_delta = sorted(
                    items,
                    key=lambda it: (-it["delta_pp"], -it["overlap"], -it["lift_smooth"], it["ruid"]),
                )[:MATRIX_TOP_K]

                top_overlap = sorted(
                    items,
                    key=lambda it: (-it["overlap"], -it["lift_smooth"], -it["delta_pp"], it["ruid"]),
                )[:MATRIX_TOP_K]

                cells[key] = {
                    "top_by_lift": top_lift,
                    "top_by_delta_pp": top_delta,
                    "top_by_overlap": top_overlap,
                }

        matrices[ruids[i]] = {
            "ruid": ruids[i],
            "name": names[i],
            "window": window,
            "actual_days": actual_days,
            "row_totals": [int(v) for v in row_totals],
            "cells": cells,
        }

    return matrices


def build_trends_data(conn: sqlite3.Connection, streamers: list[dict[str, Any]], max_days: int = 90) -> dict[str, Any]:
    """Export up to 90 days of daily lit/guard/core/level-bin series per streamer."""
    cur = conn.cursor()
    dates: list[str] = []
    stats_map: dict[tuple[str, int], tuple[int, int, int, int, int, int, int]] = {}

    try:
        cur.execute("SELECT DISTINCT snapshot_date FROM daily_streamer_stats ORDER BY snapshot_date ASC")
        all_stat_dates = [str(r[0]) for r in cur.fetchall() if r[0]]
    except sqlite3.OperationalError:
        all_stat_dates = []

    if all_stat_dates:
        dates = all_stat_dates[-max_days:]
        cur.execute(
            """
            SELECT snapshot_date, ruid, lit_count, guard_count,
                   lv1_10, lv11_20, lv21_30, lv31_40, lv41_plus
            FROM daily_streamer_stats
            WHERE snapshot_date >= ? AND snapshot_date <= ?
            """,
            (dates[0], dates[-1]),
        )
        for row in cur.fetchall():
            d, ruid, lit, grd, l1, l2, l3, l4, l5 = row
            stats_map[(str(d), int(ruid))] = (
                int(lit or 0),
                int(grd or 0),
                int(l1 or 0),
                int(l2 or 0),
                int(l3 or 0),
                int(l4 or 0),
                int(l5 or 0),
            )
    else:
        # Fallback if daily_streamer_stats has not been populated (e.g., minimal synthetic DB)
        all_snap_dates = get_available_snapshot_dates(conn)
        dates = all_snap_dates[-max_days:]
        if dates:
            cur.execute(
                """
                SELECT
                    snapshot_date,
                    ruid,
                    COUNT(*) AS lit_count,
                    SUM(CASE WHEN guard_level IN (1, 2, 3) THEN 1 ELSE 0 END) AS guard_count,
                    SUM(CASE WHEN level <= 10 THEN 1 ELSE 0 END) AS lv1_10,
                    SUM(CASE WHEN level BETWEEN 11 AND 20 THEN 1 ELSE 0 END) AS lv11_20,
                    SUM(CASE WHEN level BETWEEN 21 AND 30 THEN 1 ELSE 0 END) AS lv21_30,
                    SUM(CASE WHEN level BETWEEN 31 AND 40 THEN 1 ELSE 0 END) AS lv31_40,
                    SUM(CASE WHEN level >= 41 THEN 1 ELSE 0 END) AS lv41_plus
                FROM daily_medal_snapshots
                WHERE snapshot_date >= ? AND snapshot_date <= ?
                GROUP BY snapshot_date, ruid
                """,
                (dates[0], dates[-1]),
            )
            for row in cur.fetchall():
                d, ruid, lit, grd, l1, l2, l3, l4, l5 = row
                stats_map[(str(d), int(ruid))] = (
                    int(lit or 0),
                    int(grd or 0),
                    int(l1 or 0),
                    int(l2 or 0),
                    int(l3 or 0),
                    int(l4 or 0),
                    int(l5 or 0),
                )

    series: dict[str, dict[str, Any]] = {}
    for s in streamers:
        ruid = s["ruid"]
        lit_arr: list[int] = []
        guard_arr: list[int] = []
        core_arr: list[int] = []
        lv_arr: list[list[int]] = []
        for d in dates:
            rec = stats_map.get((d, ruid))
            if rec is None:
                lit_arr.append(0)
                guard_arr.append(0)
                core_arr.append(0)
                lv_arr.append([0, 0, 0, 0, 0])
            else:
                lit, grd, l1, l2, l3, l4, l5 = rec
                lit_arr.append(lit)
                guard_arr.append(grd)
                core_arr.append(l3 + l4 + l5)
                lv_arr.append([l1, l2, l3, l4, l5])
        series[str(ruid)] = {
            "name": s["name"],
            "gen": s["gen"],
            "group": s["group"],
            "medal_name": s["medal_name"],
            "lit": lit_arr,
            "guard": guard_arr,
            "core": core_arr,
            "lv": lv_arr,
        }

    return {
        "dates": dates,
        "latest_date": dates[-1] if dates else "",
        "series": series,
    }


def _write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    path.write_text(text, encoding="utf-8")


def export_all_fans_data(db_path: str | Path, out_dir: str | Path | None = None) -> dict[str, Any]:
    """Run full constellation analytics & export static JSON artifacts to out_dir.

    Outputs:
      - {out_dir}/manifest.json
      - {out_dir}/trends.json
      - {out_dir}/graphs/{window}_{tier}.json  (4 windows x 5 tiers = 20 files)
      - {out_dir}/matrices/{window}/{ruid}.json (4 windows x N streamers)
    """
    t0 = time.perf_counter()
    db_file = Path(db_path)
    if not db_file.exists():
        raise FileNotFoundError(f"SQLite database not found: {db_file}")

    target_dir = Path(out_dir) if out_dir is not None else (REPO_DIR / "fans_data")
    target_dir.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(str(db_file))
    try:
        streamers = load_streamer_catalog(conn)
        ruid_to_idx = {s["ruid"]: idx for idx, s in enumerate(streamers)}
        all_dates = get_available_snapshot_dates(conn)
        latest_date = all_dates[-1] if all_dates else ""
        total_actual_days = len(all_dates)

        now_cn = datetime.datetime.now(TZ_CN).strftime("%Y-%m-%d %H:%M UTC+8")

        # Write manifest.json
        manifest = {
            "v": 1,
            "updated_at": now_cn,
            "latest_date": latest_date,
            "actual_days": total_actual_days,
            "windows": list(WINDOWS),
            "tiers": list(TIERS),
            "groups": GROUPS,
            "streamers": streamers,
        }
        _write_json(target_dir / "manifest.json", manifest)

        # Write trends.json
        trends = build_trends_data(conn, streamers, max_days=90)
        _write_json(target_dir / "trends.json", trends)

        # Compute & write all 4 windows x 5 tiers + 5x5 matrices
        # Cache results by exact date-set tuple so early days (e.g., actual_days <= 7)
        # compute once and emit identical outputs across windows cleanly.
        computed_cache: dict[tuple[str, ...], tuple[dict[str, dict[str, Any]], dict[int, dict[str, Any]]]] = {}
        summary_graphs: dict[str, dict[str, int]] = {}

        for window in WINDOWS:
            w_dates = resolve_window_dates(all_dates, window)
            date_key = tuple(w_dates)
            actual_days = len(w_dates)
            date_range = [w_dates[0], w_dates[-1]] if w_dates else []

            if date_key not in computed_cache:
                if w_dates:
                    user_idx, streamer_idx, levels, guards = fetch_window_edges(
                        conn, w_dates[0], w_dates[-1], ruid_to_idx
                    )
                else:
                    user_idx = np.empty(0, dtype=np.int32)
                    streamer_idx = np.empty(0, dtype=np.int32)
                    levels = np.empty(0, dtype=np.int16)
                    guards = np.empty(0, dtype=np.int8)

                tier_graphs: dict[str, dict[str, Any]] = {}
                for tier in TIERS:
                    tier_graphs[tier] = compute_tier_graph(
                        user_idx=user_idx,
                        streamer_idx=streamer_idx,
                        levels=levels,
                        guards=guards,
                        streamers=streamers,
                        window=window,
                        tier=tier,
                        actual_days=actual_days,
                        date_range=date_range,
                    )

                matrices = compute_5x5_matrices(
                    user_idx=user_idx,
                    streamer_idx=streamer_idx,
                    levels=levels,
                    streamers=streamers,
                    window=window,
                    actual_days=actual_days,
                )
                computed_cache[date_key] = (tier_graphs, matrices)

            cached_graphs, cached_matrices = computed_cache[date_key]

            for tier in TIERS:
                base_graph = cached_graphs[tier]
                out_graph = {
                    "meta": {**base_graph["meta"], "window": window},
                    "nodes": base_graph["nodes"],
                    "edges": base_graph["edges"],
                }
                _write_json(target_dir / "graphs" / f"{window}_{tier}.json", out_graph)
                summary_graphs[f"{window}_{tier}"] = {
                    "users": out_graph["meta"]["unique_users"],
                    "nodes": len(out_graph["nodes"]),
                    "edges": len(out_graph["edges"]),
                }

            mat_dir = target_dir / "matrices" / window
            mat_dir.mkdir(parents=True, exist_ok=True)
            for ruid, base_mat in cached_matrices.items():
                out_mat = {**base_mat, "window": window}
                _write_json(mat_dir / f"{ruid}.json", out_mat)

    finally:
        conn.close()

    elapsed_s = round(time.perf_counter() - t0, 2)
    return {
        "out_dir": str(target_dir),
        "latest_date": latest_date,
        "actual_days": total_actual_days,
        "streamers": len(streamers),
        "unique_window_computes": len(computed_cache),
        "graphs": summary_graphs,
        "elapsed_s": elapsed_s,
    }


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Compute VR Fans Constellation analytics from SQLite DB.")
    parser.add_argument("--db", default=str(REPO_DIR / "cache" / "fans_raw.sqlite"), help="Path to SQLite snapshot DB")
    parser.add_argument("--out-dir", default=str(REPO_DIR / "fans_data"), help="Output directory for static JSONs")
    cli_args = parser.parse_args()
    res = export_all_fans_data(cli_args.db, out_dir=cli_args.out_dir)
    print(json.dumps(res, ensure_ascii=False, indent=2))
