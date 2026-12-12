# Authorized Engagement Runbook (Multi-step)

Har step mein scope ke bahar nahi jana.

1. **Planning**: written approval, scope document, testing window fix karo.
2. **Recon**: passive info gathering (public sources only).
3. **Scanning**: port-scan + service enumeration (scripts/).
4. **Analyze**: passive vuln_scan checks (reflection, error signatures, outdated banners) + AI-assisted summary (ai_analysis.py).
5. **Validation**: findings ko manually verify karo — false positives hatao.
6. **Reporting**: report_template.md use karke severity ke saath document karo.
7. **Retest**: fixes verify karo.

Note: Real-world attack chains (persistence, lateral movement, exfil) main guided
nahi kar sakta — sirf concept/lab level discussion, authorized test cases par.
