#!/usr/bin/env python3
"""Test gate for generated apps: run.py <www_dir> <report.json>. Exit 1 = do not build."""
import json, pathlib, sys
from playwright.sync_api import sync_playwright

www, out = pathlib.Path(sys.argv[1]).resolve(), sys.argv[2]
NOT_TESTED = ["Real Android phone/WebView", "Back button", "Camera, GPS, notifications", "Install and update"]
results = []

def run(browser, test):
    ctx = browser.new_context(viewport={"width": 360, "height": 640}, has_touch=True)
    errors = []
    def block(route):
        if route.request.url.startswith("file:"): return route.continue_()
        errors.append("network request: " + route.request.url[:100]); route.abort()
    ctx.route("**/*", block)
    page = ctx.new_page()
    page.set_default_timeout(3000)
    page.on("pageerror", lambda e: errors.append("JS error: " + str(e)[:200]))
    page.on("dialog", lambda d: d.accept())
    try:
        page.goto((www / "index.html").as_uri())
        steps = test.get("steps", [])
        if not any(s[0] == "see" for s in steps): raise AssertionError("test has no 'see' check")
        for s in steps:
            kind, args = s[0], s[1:]
            if kind == "click": page.click(args[0])
            elif kind == "fill": page.fill(args[0], args[1])
            elif kind == "select": page.select_option(args[0], args[1])
            elif kind == "reload": page.reload()
            elif kind == "see": page.get_by_text(args[0]).first.wait_for(state="visible")
            elif kind == "notsee": page.get_by_text(args[0]).first.wait_for(state="hidden")
            else: raise AssertionError("unknown step " + kind)
            if page.evaluate("document.documentElement.scrollWidth > innerWidth + 1"):
                raise AssertionError("page is wider than a 360px phone")
    except Exception as e:
        errors.append(str(e).split("\n")[0][:200])
    ctx.close()
    return {"name": test.get("name", "?"), "status": "FAIL" if errors else "PASS", "errors": errors}

try:
    tests = json.loads((www / "tests.json").read_text())
    with sync_playwright() as p:
        b = p.chromium.launch()
        results = [run(b, t) for t in tests]
        b.close()
except Exception as e:
    results = [{"name": "setup", "status": "FAIL", "errors": [str(e)[:200]]}]
ok = bool(results) and all(r["status"] == "PASS" for r in results)
json.dump({"ok": ok, "tests": results, "NOT TESTED": NOT_TESTED}, open(out, "w"), indent=2)
for r in results: print(r["status"], r["name"], "; ".join(r["errors"]))
sys.exit(0 if ok else 1)
