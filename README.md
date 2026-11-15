# Zahnarztpraxis – Website & Patientenverwaltung

Moderne Website für eine Zahnarztpraxis mit

- **Praxis-Präsentation** (Leistungen, Team, Ablauf, FAQ, Sprechzeiten, Kontakt) – responsiv, ohne externe Dienste
- **Online-Patientenanmeldung** in 5 Schritten: Stammdaten, Versicherung, Gesundheitsfragebogen (Anamnese), Terminwunsch, Einwilligung mit digitaler Unterschrift
- **Praxisbereich** für das Team: Patientenliste, Detailansicht mit medizinischen Warnhinweisen (Allergien, Blutverdünner …), Bearbeitung, **Rechnungen nach GOZ/GOÄ** und **Rezepte** mit Druck-/PDF-Ansicht, Benutzer- und Rollenverwaltung, Zugriffsprotokoll, DSGVO-Export und -Löschung

![Startseite](screenshots/01-startseite.png)

| Patientendetail | Rechnung |
|---|---|
| ![](screenshots/08-patient-detail.png) | ![](screenshots/11-rechnung-druck.png) |

## Schnellstart

Voraussetzung: **Node.js ≥ 22.13** (nutzt das eingebaute `node:sqlite`, keine nativen Abhängigkeiten).

```bash
npm install
ADMIN_PASSWORD='Ihr-Sicheres-Passwort-1' npm start
```

- Website: http://localhost:3000
- Online-Anmeldung: http://localhost:3000/anmeldung
- Praxisbereich: http://localhost:3000/admin/ (Benutzer `admin`)

Ohne `ADMIN_PASSWORD` wird beim ersten Start ein zufälliges Passwort erzeugt und in der Konsole angezeigt.

Tests: `npm test`

## Konfiguration

| Variable | Bedeutung |
|---|---|
| `PORT` / `HOST` | Standard `3000` / `127.0.0.1` |
| `DATA_KEY` | 64 Hex-Zeichen (AES-256-Schlüssel). **Im Produktivbetrieb setzen und sicher verwahren** – ohne Schlüssel sind die Daten nicht wiederherstellbar. Erzeugen: `openssl rand -hex 32`. Fehlt er, wird `data/secret.key` angelegt. |
| `DATA_DIR` / `DB_FILE` | Speicherort der Datenbank (Standard `data/`) |
| `ADMIN_USER` / `ADMIN_PASSWORD` | Erstes Administratorkonto |
| `TRUST_PROXY=1` | Hinter einem Reverse-Proxy (nginx, Caddy) setzen |
| `NODE_ENV=production` | Cookies nur über HTTPS |

Praxisdaten für Rechnungs- und Rezeptkopf (Name, Adresse, Bankverbindung) stehen in `config/praxis.json`. Texte der Website direkt in `public/*.html` anpassen.

## Sicherheit & Datenschutz

- **Verschlüsselung at rest:** Alle personenbezogenen Daten, Anamnese, Unterschrift, Rechnungspositionen und Rezepte werden mit **AES-256-GCM** verschlüsselt gespeichert (Test prüft, dass keine Klartextdaten in der DB stehen).
- **Anmeldung:** scrypt-Passwort-Hashes, serverseitige Sitzungen (HttpOnly, SameSite=Strict), 30 Min. Inaktivitäts-Timeout, Rate-Limiting bei Login und Online-Anmeldung.
- **CSRF/XSS:** zusätzlicher Pflicht-Header bei schreibenden Anfragen, strikte Content-Security-Policy (nur eigene Skripte/Styles), Ausgabe von Patientendaten ausschließlich über `textContent`.
- **Rollen:** *Empfang* (Patienten, Rechnungen) · *Zahnarzt/Zahnärztin* (+ Rezepte, Datenexport) · *Administration* (+ Benutzer, Protokoll, Löschung).
- **Protokollierung** jedes Zugriffs auf Patientendaten (Art. 32 DSGVO).
- **Keine externen Ressourcen** (keine Google Fonts, keine Karten, kein Tracking); Gesundheitsdaten werden nicht im Browser zwischengespeichert.
- Serverseitige Validierung aller Eingaben; Rechnungsbeträge werden auf dem Server neu berechnet, Steigerungsfaktor > 2,3 erfordert eine Begründung (§ 5 Abs. 2 GOZ).

## Vor dem Produktivbetrieb – wichtig

- **Nur über HTTPS** betreiben (z. B. hinter nginx/Caddy mit TLS) und regelmäßige, verschlüsselte **Backups** von Datenbank *und* Schlüssel einrichten.
- **Impressum und Datenschutzerklärung** sind Muster und müssen rechtlich geprüft werden; Auftragsverarbeitungsvertrag mit dem Hoster abschließen.
- Der **GOZ/GOÄ-Katalog** in `server/billing.js` enthält Beispiel-Punktzahlen – mit der aktuellen Gebührenordnung abgleichen.
- **Kassenleistungen** (GKV) werden über die KZV abgerechnet, **Kassenrezepte** sind als E-Rezept über die Telematikinfrastruktur auszustellen. Diese Anwendung erstellt Privatrechnungen, Privatrezepte und grüne Rezepte; sie ersetzt kein zertifiziertes Praxisverwaltungssystem.
- Gesetzliche **Aufbewahrungsfristen** (i. d. R. 10 Jahre, § 630f BGB) vor dem Löschen beachten.

## Projektstruktur

```
server/   app.js (Routen), schema.js (Felder & Validierung), billing.js (GOZ/Rezepte),
          security.js (Verschlüsselung, Passwörter, Header), db.js (SQLite)
public/   Website, Online-Anmeldung, admin/ (Praxisbereich + Druckansicht)
config/   praxis.json (Praxisstammdaten)
test/     API-Tests (node:test)
```
