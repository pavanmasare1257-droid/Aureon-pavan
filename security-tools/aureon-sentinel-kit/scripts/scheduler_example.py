#!/usr/bin/env python3
"""Aureon Sentinel v4 - Minimal scheduled-assessment runner (stdlib only).

This keeps a process alive and re-runs engagement.py every INTERVAL_HOURS.
Realistically, on a phone/Codespace workflow a persistent background process
won't survive the Codespace sleeping/stopping — for genuinely unattended
scheduling, a crontab entry on a machine that's always on is more reliable:

    0 */6 * * * cd /path/to/aureon-sentinel-kit && python3 scripts/engagement.py >> cron.log 2>&1

Use this script when you DO have a long-lived session (e.g. a VM, or a
`tmux`/`screen` session you keep open) and just want it to loop.
"""
import time
import datetime
import sys
import os

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import engagement

INTERVAL_HOURS = 6


def run_forever():
    while True:
        print(f"[{datetime.datetime.now().isoformat()}] Starting scheduled engagement run…")
        try:
            engagement.main()
        except Exception as e:
            print(f"Run failed: {e}")
        print(f"Sleeping {INTERVAL_HOURS}h until next run. Ctrl+C to stop.")
        time.sleep(INTERVAL_HOURS * 3600)


if __name__ == "__main__":
    run_forever()
