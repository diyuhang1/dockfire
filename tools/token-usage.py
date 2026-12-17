#!/usr/bin/env python3
"""Summarize Codex token usage from local session logs.

Reads the JSONL rollouts Codex writes under ~/.codex/sessions and sums the
per-response usage records (the token_usage_record events). Falls back to the
final cumulative token_count event for sessions that predate per-response
records.

Usage:
  python3 tools/token-usage.py                 # all sessions
  python3 tools/token-usage.py --since 2026-12-17
  python3 tools/token-usage.py --turns         # per-turn breakdown
  python3 tools/token-usage.py --json
"""

import argparse
import collections
import glob
import json
import os
import sys
from datetime import datetime, timezone

FIELDS = (
    "input_tokens",
    "cached_input_tokens",
    "output_tokens",
    "reasoning_output_tokens",
    "total_tokens",
)
SHORT = {
    "input_tokens": "input",
    "cached_input_tokens": "cached",
    "output_tokens": "output",
    "reasoning_output_tokens": "reasoning",
    "total_tokens": "total",
}


def parse_since(value):
    if not value:
        return None
    value = value.strip()
    for fmt in ("%Y-%m-%d", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M:%S"):
        try:
            dt = datetime.strptime(value, fmt)
            return dt.replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def parse_ts(value):
    if not value:
        return None
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def session_files(extra_dirs):
    roots = []
    codex_home = os.environ.get("CODEX_HOME")
    if codex_home:
        roots.append(os.path.join(codex_home, "sessions"))
    roots.append(os.path.expanduser("~/.codex/sessions"))
    for d in extra_dirs or []:
        roots.append(os.path.expanduser(d))
    seen, files = set(), []
    for root in roots:
        for path in glob.glob(os.path.join(root, "**", "*.jsonl"), recursive=True):
            real = os.path.realpath(path)
            if real not in seen:
                seen.add(real)
                files.append(real)
    return sorted(files)


def read_session(path, since):
    usage = collections.Counter()
    models = collections.Counter()
    turns = collections.OrderedDict()
    cwd = ""
    started_at = None
    ended_at = None
    calls = 0
    fallback = None
    turn_models = {}

    with open(path, encoding="utf-8") as fh:
        for line in fh:
            try:
                obj = json.loads(line)
            except ValueError:
                continue
            kind = obj.get("type")
            ts = parse_ts(obj.get("timestamp"))
            payload = obj.get("payload") or {}

            if kind == "session_meta":
                cwd = payload.get("cwd") or cwd
                if ts and started_at is None:
                    started_at = ts
            elif kind == "turn_context":
                turn_id = payload.get("turn_id")
                turn_models[turn_id] = payload.get("model") or "unknown"
                if not cwd:
                    cwd = payload.get("cwd") or cwd
            elif kind == "token_usage_record":
                rec_ts = ts
                if since and rec_ts and rec_ts < since:
                    continue
                turn_id = payload.get("turn_id") or payload.get("response_id") or "?"
                model = turn_models.get(turn_id, "unknown")
                models[model] += 1
                call = payload.get("usage") or {}
                turns.setdefault(
                    turn_id,
                    {"turn_id": turn_id, "model": model, "calls": 0, "usage": collections.Counter()},
                )
                turn = turns[turn_id]
                turn["calls"] += 1
                for field in FIELDS:
                    val = int(call.get(field, 0))
                    usage[field] += val
                    turn["usage"][field] += val
                calls += 1
                if rec_ts:
                    started_at = min(started_at, rec_ts) if started_at else rec_ts
                    ended_at = max(ended_at, rec_ts) if ended_at else rec_ts
            elif kind == "event_msg" and payload.get("type") == "token_count":
                info = payload.get("info") or {}
                total = info.get("total_token_usage")
                if total:
                    fallback = total
                if ts:
                    ended_at = max(ended_at, ts) if ended_at else ts

    if calls == 0 and fallback:
        if since and started_at and started_at < since:
            return None
        for field in FIELDS:
            usage[field] = int(fallback.get(field, 0))
        calls = 1
        models["unknown"] += 1

    if calls == 0:
        return None
    if started_at is None:
        started_at = datetime.fromtimestamp(os.path.getmtime(path), tz=timezone.utc)
    return {
        "file": path,
        "cwd": cwd,
        "started_at": started_at.isoformat(),
        "ended_at": (ended_at or started_at).isoformat(),
        "calls": calls,
        "models": dict(models),
        "usage": {f: usage[f] for f in FIELDS},
        "turns": [
            {"turn_id": t["turn_id"], "model": t["model"], "calls": t["calls"], **{f: t["usage"][f] for f in FIELDS}}
            for t in turns.values()
        ],
    }


def fmt(n):
    return f"{n:,}"


def print_table(sessions, show_turns):
    header = f"{'Session':<22} {'Who':<44} {'Model':<24} {'Calls':>6} {'Input':>12} {'Cached':>12} {'Output':>9} {'Reason':>8} {'Total':>12}"
    print(header)
    print("-" * len(header))
    grand = collections.Counter()
    by_model = collections.defaultdict(collections.Counter)
    for s in sessions:
        who = s["cwd"].replace("/root/.orca/bots/bot", "bot-home").replace("/root/orca/workspaces/", "ws/") or "?"
        models = ",".join(sorted(s["models"])) or "unknown"
        u = s["usage"]
        for f in FIELDS:
            grand[f] += u[f]
        by_model[models].update(u)
        label = s["started_at"][:19].replace("T", " ")
        print(
            f"{label:<22} {who[-43:]:<44} {models[:23]:<24} {s['calls']:>6} "
            f"{fmt(u['input_tokens']):>12} {fmt(u['cached_input_tokens']):>12} {fmt(u['output_tokens']):>9} "
            f"{fmt(u['reasoning_output_tokens']):>8} {fmt(u['total_tokens']):>12}"
        )
        if show_turns:
            for t in s["turns"]:
                print(
                    f"  {'turn ' + t['turn_id'][:8]:<20} {'':<44} {t['model'][:23]:<24} {t['calls']:>6} "
                    f"{fmt(t['input_tokens']):>12} {fmt(t['cached_input_tokens']):>12} {fmt(t['output_tokens']):>9} "
                    f"{fmt(t['reasoning_output_tokens']):>8} {fmt(t['total_tokens']):>12}"
                )
    print("-" * len(header))
    print(
        f"{'TOTAL':<22} {'':<44} {'':<24} {sum(s['calls'] for s in sessions):>6} "
        f"{fmt(grand['input_tokens']):>12} {fmt(grand['cached_input_tokens']):>12} {fmt(grand['output_tokens']):>9} "
        f"{fmt(grand['reasoning_output_tokens']):>8} {fmt(grand['total_tokens']):>12}"
    )
    if len(by_model) > 1:
        print("\nBy model:")
        for model, u in by_model.items():
            print(f"  {model}: total={fmt(u['total_tokens'])} (input={fmt(u['input_tokens'])}, cached={fmt(u['cached_input_tokens'])}, output={fmt(u['output_tokens'])})")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--since", help="only count responses at or after this time (YYYY-MM-DD or ISO timestamp, UTC)")
    ap.add_argument("--turns", action="store_true", help="show per-turn breakdown")
    ap.add_argument("--json", action="store_true", help="print JSON instead of a table")
    ap.add_argument("--dir", action="append", help="extra session directory to scan (repeatable)")
    args = ap.parse_args()

    since = parse_since(args.since)
    sessions = []
    for path in session_files(args.dir):
        info = read_session(path, since)
        if info:
            sessions.append(info)
    sessions.sort(key=lambda s: s["started_at"])

    if args.json:
        grand = collections.Counter()
        for s in sessions:
            grand.update(s["usage"])
        print(json.dumps({"sessions": sessions, "total": dict(grand), "calls": sum(s["calls"] for s in sessions)}, ensure_ascii=False, indent=2))
    else:
        if not sessions:
            print("No token usage found.")
            return
        print_table(sessions, args.turns)


if __name__ == "__main__":
    main()
