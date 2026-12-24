"""Daily orchestrator for VR Fans Constellation: crawl snapshots + compute static JSONs.

Usage:
  python -u scripts/update_fans.py [--db cache/fans_raw.sqlite] [--proxy]
                                   [--concurrency 3] [--max-streamers 0]
                                   [--recompute-only] [--date YYYY-MM-DD]
                                   [--min-success-rate 0.85]
"""

from __future__ import annotations

import argparse
import asyncio
import datetime
import json
import sys
import time
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_DIR = SCRIPT_DIR.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import fans_analytics

TZ_CN = datetime.timezone(datetime.timedelta(hours=8))


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Daily VR Fans Constellation collector & analytics pipeline.")
    parser.add_argument(
        "--db",
        default=str(REPO_DIR / "cache" / "fans_raw.sqlite"),
        help="Path to raw SQLite snapshot database (default: cache/fans_raw.sqlite)",
    )
    parser.add_argument(
        "--out-dir",
        default=str(REPO_DIR / "fans_data"),
        help="Output directory for static JSON files (default: fans_data)",
    )
    parser.add_argument(
        "--proxy",
        action="store_true",
        help="Enable HTTP/HTTPS proxy from environment variables when crawling Bilibili API",
    )
    parser.add_argument(
        "--concurrency",
        type=int,
        default=3,
        help="Async concurrency for Bilibili API requests (default: 3)",
    )
    parser.add_argument(
        "--max-streamers",
        type=int,
        default=0,
        help="Limit number of streamers to crawl (0 = all 108 VR streamers)",
    )
    parser.add_argument(
        "--recompute-only",
        action="store_true",
        help="Skip live crawl and only recompute fans_data/ from existing SQLite database",
    )
    parser.add_argument(
        "--date",
        default=None,
        help="Snapshot date YYYY-MM-DD (default: today in UTC+8 Beijing time)",
    )
    parser.add_argument(
        "--min-success-rate",
        type=float,
        default=0.85,
        help="Quality gate threshold for live collection (default: 0.85); refuses to overwrite fans_data/ if below",
    )
    return parser.parse_args(argv)


def _resolve_path(raw: str) -> Path:
    p = Path(raw)
    if p.is_absolute():
        return p
    return (REPO_DIR / p).resolve()


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    db_path = _resolve_path(args.db)
    out_dir = _resolve_path(args.out_dir)

    snapshot_date = args.date or datetime.datetime.now(TZ_CN).strftime("%Y-%m-%d")
    # Validate date string format
    try:
        datetime.date.fromisoformat(snapshot_date)
    except ValueError as exc:
        print(f"[ERROR] Invalid --date '{snapshot_date}' (expected YYYY-MM-DD): {exc}", file=sys.stderr)
        return 1

    t0 = time.perf_counter()

    if not args.recompute_only:
        import fans_collector

        print(
            f"[1/2] Collecting daily Bilibili fans snapshot for {snapshot_date} "
            f"(db={db_path}, concurrency={args.concurrency}, proxy={args.proxy}, max_streamers={args.max_streamers})..."
        )
        summary = asyncio.run(
            fans_collector.collect_daily_snapshot(
                db_path=str(db_path),
                snapshot_date=snapshot_date,
                use_proxy=args.proxy,
                concurrency=max(1, int(args.concurrency)),
                max_streamers=max(0, int(args.max_streamers)),
            )
        )
        print(f"[1/2] Collection summary: {json.dumps(summary, ensure_ascii=False)}")

        total = int(summary.get("total", 0))
        success = int(summary.get("success", 0))
        skipped = int(summary.get("skipped", 0))
        failed = int(summary.get("failed", 0))
        if "completed" in summary:
            effective_ok = int(summary["completed"])
        else:
            effective_ok = min(total, success + skipped) if total > 0 else 0
            if total > 0 and failed >= 0 and (total - failed) < effective_ok:
                effective_ok = total - failed
        success_rate = (effective_ok / total) if total > 0 else 0.0

        print(
            f"[Gate] Effective success rate: {effective_ok}/{total} = {success_rate:.2%} "
            f"(threshold: {args.min_success_rate:.2%})"
        )
        if total == 0 or success_rate < args.min_success_rate:
            print(
                f"[ABORT] Quality gate FAILED ({success_rate:.2%} < {args.min_success_rate:.2%}). "
                f"Refusing to overwrite {out_dir}. Existing static data preserved.",
                file=sys.stderr,
            )
            return 2
    else:
        print(f"[1/2] --recompute-only set; skipping live collection (db={db_path}).")
        if not db_path.exists():
            print(f"[ERROR] SQLite database not found for recompute: {db_path}", file=sys.stderr)
            return 1

    print(f"[2/2] Computing constellation graphs, 5x5 medal matrices, and trends -> {out_dir} ...")
    export_summary = fans_analytics.export_all_fans_data(db_path, out_dir=out_dir)

    all_g = export_summary["graphs"].get("all_all", {})
    core_g = export_summary["graphs"].get("all_core", {})
    guard_g = export_summary["graphs"].get("all_guard", {})
    total_elapsed = round(time.perf_counter() - t0, 2)
    print(
        f"[2/2] Export complete in {export_summary['elapsed_s']}s (total {total_elapsed}s): "
        f"latest={export_summary['latest_date']}, days={export_summary['actual_days']}, "
        f"streamers={export_summary['streamers']}, unique_window_computes={export_summary['unique_window_computes']} | "
        f"all_all={all_g} | all_core={core_g} | all_guard={guard_g}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
