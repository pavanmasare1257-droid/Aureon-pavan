# Rules of Engagement (ROE) Template

Har engagement se pehle yeh document bharo aur sign karwao.

- **Client/Owner:** ______
- **Scope (IPs/domains):** ______ (scope.txt mein bhi)
- **Out of scope:** ______ (production DBs, third-party services...)
- **Testing window:** ______ (dates + hours)
- **Allowed techniques:** scan / validate / DoS nahi / social engineering nahi
- **Data handling:** findings encrypt karke share; raw data delete after retest
- **Emergency contact:** ______
- **Written approval reference:** ______

Engagement ke dauran `scripts/engagement.py` har phase log karta hai
(`engagement.log`) — yeh aapki accountability trail hai.
