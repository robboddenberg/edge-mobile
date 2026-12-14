# Edge Mobile PWA (Lernen & MNQ Replay-Trainer)

Statische, offline-faehige Progressive Web App fuer das MNQ-Lern-Curriculum (Theorie, Indikatoren, Timeframe-Matrix, 24 SM-2-Drills) und den Kerze-fuer-Kerze-Replay-Trainer auf historischen `NQ=F` Marktdaten.

## Datenschutz & Architektur
- **Zero-PII:** Dieses Repository enthaelt ausschliesslich statischen Frontend-Code und anonyme historische Marktdaten (`replay_pack.json`).
- **100 % lokal auf dem Handy:** Eigener Lernfortschritt, Coach-Uebungen und Blind-Pruefungs-Trades bleiben ausschliesslich lokal im Geraetespeicher (`IndexedDB` / `localStorage`) und werden niemals an externe Server uebertragen.
- **PC-Sync:** Ueber *Backup & PC-Sync* in der App laesst sich jederzeit eine lokale JSON-Exportdatei fuer den Abgleich mit dem privaten Desktop-Server erstellen.
