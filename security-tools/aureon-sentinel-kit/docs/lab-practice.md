# Exploit Practice — Sirf Lab VMs

Exploit development seekhne ka safe tareeka:

- **Metasploitable 2** — intentionally vulnerable VM (VirtualBox/VMware)
- **DVWA** — web app vulnerabilities (localhost)
- **OWASP Juice Shop** — modern web app (Docker: `docker run -d -p 3000:3000 bkimminich/juice-shop`)
- **WebGoat** — interactive lessons

Rules: VMs ko isolated NAT/host-only network mein rakho, internet se disconnect
mat karo balki unko isolate karo, aur snapshots lo pehle.

In labs par main tumhe har step guide kar sakta hoon — SQLi se lekar
privilege escalation tak.
