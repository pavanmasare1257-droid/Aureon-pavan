# Web Vulnerability Checklist (OWASP-based)

- [ ] Broken Access Control — har role ke liye test
- [ ] Cryptographic Failures — TLS, sensitive data at rest
- [ ] Injection — SQLi, XSS, command injection (lab/safe payloads)
- [ ] Insecure Design — threat model missing?
- [ ] Security Misconfiguration — headers (scripts/http-check.py), debug modes
- [ ] Vulnerable Components — outdated libs
- [ ] Auth failures — weak passwords, no MFA, session issues
- [ ] Data integrity failures — unsigned updates
- [ ] Logging failures — audit trail missing
- [ ] SSRF — internal metadata access
