# Bus- und Bahnkarte fürs Wall Panel

Eine Seite für Home Assistant, gebaut für ein Wall Panel (1280 × 1024, quer): Wann fährt der nächste Bus, wann muss ich los, wie komme ich zu meinen Zielen, und **wo fahren Bus und Bahn gerade**.

![Abfahrten mit Beispieldaten, hell](docs/vorschau.png)

![Liniennetz mit Beispieldaten, hell](docs/vorschau-liniennetz.png)

Dunkel: [Abfahrten](docs/vorschau-dunkel.png), [Liniennetz](docs/vorschau-liniennetz-dunkel.png). *Alle Haltestellen, Linien und Zeiten sind ausgedacht.*

Gleiches Aussehen wie die anderen Wall-Panel-Karten, siehe [docs/design-system.md](docs/design-system.md).

## Was die Karte zeigt

**Abfahrten**

- **Haltestelle wählen:** oben alle Haltestellen aus `starts`. Die Karte merkt sich die letzte Wahl.
- **Links:** je Richtung die nächste Abfahrt mit Verspätung, „Losgehen in …“ und die folgenden Abfahrten. An Haltestellen mit mehr als drei Linien erscheint eine Abfahrtstafel mit Filter Alle/Bahn/Bus.
- **Rechts:** zu jedem Ziel die nächste erreichbare Verbindung ab der gewählten Haltestelle mit Linien, Abfahrt, Ankunft und Dauer. Antippen zeigt die einzelnen Schritte.
- **Unten:** der ganze Tagesfahrplan als Stundenraster, für heute, morgen, Samstag und Sonntag. Gelb ist die nächste Abfahrt.

**Liniennetz**

- Karte mit den Linienwegen (Bahn dick, Bus dünn) und allen Fahrzeugen, die gerade unterwegs sind.
- Der Dienst liefert Abfahrts- und Ankunftszeiten, keine GPS-Position. Die Karte **berechnet** die Lage jede Sekunde aus Linienweg und (wenn vorhanden) Live-Zeiten. Fahrzeuge ohne Live-Daten haben einen gestrichelten Rand.
- Alle/Bahn/Bus filtert Karte und Liste. Linie rechts antippen: Weg und Fahrzeuge dieser Linie hervorheben. Fahrzeug antippen: nächster Halt und Verspätung. Ziehen verschiebt, + und − zoomen.
- Die Linienwege sammelt die Karte aus den Fahrten des Tages; beim ersten Öffnen, besonders nachts, sind sie noch lückenhaft.

## Einbau über HACS

1. HACS → Menü oben rechts → **Benutzerdefinierte Repositories**.
2. `https://github.com/renespeaker/ha-publictransport-card` eintragen, Typ **Dashboard**.
3. „ha-publictransport-card“ herunterladen und den Browser neu laden.

Danach eine Ansicht vom Typ **Panel (eine Karte)** anlegen, siehe [Beispiel](examples/wandpanel.yaml). Eine Integration oder ein API-Schlüssel ist nicht nötig.

| Option | Bedeutung |
|---|---|
| `starts` | **Pflicht.** Haltestellen mit `name`, `lat`, `lon`. Dazu möglich: `walk` (Fußweg in min), `radius` (Suchkreis in m, Standard 150), `match` (Name beim Dienst, falls er anders heißt), `view: board` oder `view: directions`, `directions` (Liste aus `name`, `sub`, `match`) |
| `destinations` | Ziele mit `name`, `lat`, `lon` (9 passen, bei mehr lässt sich die Liste schieben) |
| `board` | Name einer Haltestelle aus `starts` für die zweite Tafel rechts |
| `rail_lines` | Linien, die als Bahn gelten sollen, auch wenn der Dienst sie als Bus meldet |
| `strip` | Ortsnamen, die vor Haltestellen weggelassen werden |
| `map` | Mitte und Zoom des Liniennetzes: `lat`, `lon`, `zoom` (Standard: erste Haltestelle, 13) |
| `house` | Markierung „Zuhause“ im Liniennetz. Ohne Angabe: der Zuhause-Standort aus Home Assistant. Eigene Stelle mit `lat`, `lon` und optional `name`; `false` blendet sie aus |
| `tiles` | Optionaler Kartenhintergrund: Adresse eines Kachelservers mit `{z}`, `{x}`, `{y}`. Ohne Angabe erscheint nur das Liniennetz. Bei Diensten mit Schlüssel (z. B. CARTO) gehört er in diese Adresse |
| `tiles_attribution` | Quellenangabe des Kachelservers |
| `page` | `netz` öffnet zuerst das Liniennetz |
| `theme` | `light` (Standard), `dark` oder `auto` (folgt Home Assistant) |
| `title` | Überschrift, Standard „Bus & Bahn“ |

Koordinaten findet man auf [openstreetmap.org](https://www.openstreetmap.org) mit Rechtsklick → „Adresse anzeigen“.

## Datenquelle

Fahrplan, Live-Zeiten und Verbindungen kommen von [Transitous](https://transitous.org), einem freien, gemeinschaftlich betriebenen Dienst ([Quellen](https://transitous.org/sources/)), Kartendaten © [OpenStreetMap](https://www.openstreetmap.org/copyright)-Mitwirkende.

- Der Browser fragt Transitous direkt ab. Dabei werden die Koordinaten der eingetragenen Haltestellen und Ziele übertragen.
- Die [Nutzungsregeln](https://transitous.org/api/) von Transitous verlangen quelloffene, nichtkommerzielle Nutzung und Zurückhaltung bei den Abfragen. Deshalb lädt die Karte nur, solange sie sichtbar ist: Abfahrten und Fahrzeuge jede Minute, Verbindungen höchstens alle 30 Minuten und nie mehr als 600 am Tag. Es laufen höchstens drei Abfragen gleichzeitig; nach einem Fehler wartet die Karte 30 Sekunden, dann jeweils doppelt so lange (höchstens 10 Minuten) und zeigt so lange den Grund an.

## Entwickeln

```sh
npm test                # Logik-Tests
npm run build           # dist/ha-publictransport-card.js aus src/ bauen
node test/preview.mjs   # Vorschaubilder in docs/ (braucht Playwright)
```

Lizenz: [MIT](LICENSE)
