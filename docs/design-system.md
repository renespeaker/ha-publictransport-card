# Gemeinsames Aussehen der Wall-Panel-Karten

Gilt für alle Wall-Panel-Karten: `ha-start2-card` (Vorlage), `ha-weather-card`, `ha-traffic-card`, `ha-cam-card`, `ha-kitchen-card`, `ha-waze-card`, `ha-gasstation-card` und `ha-publictransport-card`.

- **Fläche:** fest 1280 × 1024 entworfen, als Ganzes per `transform: scale()` auf die verfügbare Fläche skaliert und mittig gesetzt. Kein Scrollen.
- **Raster:** 16 px Rand, 12 px Abstand zwischen Karten, Kartenecken 12 px, innere Felder 8–10 px.
- **Schrift:** `Inter, Roboto, system-ui, sans-serif`; Überschriften 11–12 px, fett, Großbuchstaben, 1 px Sperrung, gedämpfte Farbe; Zahlen fett mit `tabular-nums`.
- **Thema:** `theme: light | dark | auto`, Standard `light`.

| Token | Hell | Dunkel | Zweck |
|---|---|---|---|
| `--bg` | #F2F4F6 | #0F1418 | Hintergrund |
| `--card` | #FFFFFF | #182028 | Karten |
| `--inner` | #EEF1F4 | #1F2933 | Felder in Karten, Spuren |
| `--line` | #D9DFE5 | #26313B | Linien |
| `--text` | #16202A | #E8EEF2 | Text |
| `--muted` | #55626E | #9AA8B4 | Nebentext, Überschriften |
| `--border` | #B5C0CA | #33414D | Knöpfe |
| `--accent` | #F2B544 | #F2B544 | Hervorhebung, Sonne |
| `--good` / `--warn` / `--bad` | #1E9E7A / #C98A00 / #D64545 | #5FD4B1 / #F2B544 / #FF6B6B | Zustände |
| `--rain` | #3D8FE6 | #6CB6FF | nur Niederschlag |
| `--temp` | #E07B39 | #FF9F5A | Temperaturkurve |

Knöpfe: 44–46 px hoch, Rand `--border`, Ecken 10 px. Ein Blau steht nur für Regen.

## Bus und Bahn

- **Linienschild:** Bahn gefüllt (`--text`), Bus umrandet (`--border`). Keine Linienfarben der Verkehrsbetriebe.
- **Verspätung:** 1 bis 4 min `--warn`, ab 5 min und Ausfall `--bad`, pünktlich `--good` (nur als Punkt am Fahrzeug).
- **`--accent`:** nächste Abfahrt im Fahrplan, gewählte Linie, gewählte Haltestelle auf der Karte.
- **Gestrichelter Rand am Fahrzeug:** keine Live-Daten, Lage nach Fahrplan berechnet.
