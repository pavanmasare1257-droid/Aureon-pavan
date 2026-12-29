#!/usr/bin/env python3
"""Aureon Sentinel v4 - List/view past engagement runs saved under history/."""
import os
import sys
import json

HERE = os.path.dirname(os.path.abspath(__file__))
HISTORY_DIR = os.path.join(HERE, "..", "history")


def list_runs():
    if not os.path.isdir(HISTORY_DIR):
        return []
    return sorted(f for f in os.listdir(HISTORY_DIR) if f.endswith(".json"))


def show_run(filename):
    path = os.path.join(HISTORY_DIR, filename)
    with open(path) as f:
        return json.load(f)


if __name__ == "__main__":
    runs = list_runs()
    if not runs:
        print("Koi engagement history nahi mili. Pehle scripts/engagement.py chalao.")
        sys.exit(0)
    if len(sys.argv) > 1:
        data = show_run(sys.argv[1])
        print(json.dumps(data.get("risk_notes", []), indent=2))
    else:
        print("Past engagement runs:")
        for r in runs:
            print(" -", r)
        print("\nDekhne ke liye: python3 scripts/history.py <filename>")
