"use strict";
// Einrichtungs-Assistent (Reiter „Einrichtung“ in Einstellungen → NovaBird). Eine Seite, zwei Ansichten: Schritt für Schritt
// (geht nach einer Neuinstallation oder dem Umstieg von 1.x einmal von selbst auf, background.js setupStart) und danach die
// Übersicht mit dem Stand jedes Bereichs. Zustand in storage.local „setup“: {mode: "upgrade"|"new", wizard, steps: {Schritt:
// "seen"}, answers: {semantic, multi, alwaysOn}, measure: {rate, engine, at}}. Der Stand von Suche, Helper und KI wird nicht
// gespeichert, sondern jedes Mal nachgesehen. Die Geschwindigkeit misst NovaBird-Search an echten Mails (setup:measure);
// Grafikkarte und Sprachmodell kennt nur der NovaBird Helper – hier steht nur, was er meldet.
(() => {
  const SEARCH_ID = "novabird-db@novabird";
  const HELPER_URL = "https://github.com/Novabird-Addons/NovaBird/releases"; // nicht /latest: das überspringt Vorabversionen
  const GPU_MINUTES = 30; // ab dieser geschätzten Rechenzeit die Grafikkarte (Helper) empfehlen
  const MEASURE_MAILS = 64; // wie NovaBird-Search semantic/main.js
  const T = {
    de: {
      titleUp: "Willkommen bei NovaBird 2.0", titleNew: "Willkommen bei NovaBird", titleOverview: "Einrichtung",
      leadWizard: "In ein paar Minuten ist alles eingerichtet. Jeder Schritt lässt sich überspringen und später hier unter „Start“ nachholen.",
      leadOverview: "Was auf diesem PC eingerichtet ist – und was noch fehlt.",
      steps: { intro: "Neu", moved: "Umgezogen", search: "Bedeutungssuche", helper: "NovaBird Helper", ai: "KI-Assistent", done: "Fertig" },
      back: "Zurück", next: "Weiter", finish: "Fertig", toOverview: "Zur Übersicht", restart: "Assistent von vorn", setUp: "Einrichten", view: "Ansehen",
      pill: { done: "Erledigt", open: "Offen", run: "Läuft", none: "Optional" },
      introUpH: "Das ist neu in 2.0", introNewH: "Das kann NovaBird",
      f: {
        semantic: ["Bedeutungssuche (Beta)", "Findet Mails nach dem Sinn: „Treffen der Eltern“ findet auch „Elternabend“. Die Wortsuche bleibt wie gewohnt."],
        ai: ["KI-Assistent", "Zusammenfassen, Übersetzen, Termine und Fristen erkennen, Antworten schreiben, „Was gibt's Neues?“ und Vorlesen – mit einer KI auf dem eigenen PC oder im eigenen Netz."],
        helper: ["NovaBird Helper (optional)", "Rechnet Suche und KI auf der Grafikkarte – für alle PCs der Familie oder im Büro. Für Windows."],
        four: ["Vier Add-ons statt acht", "Die Designs stecken jetzt in der Extension, Suchleiste und Suchindex sind ein Add-on: NovaBird-Search."],
        tabs: ["Einstellungen nach Aufgaben", "Einstellungen → NovaBird ist nach Themen gegliedert: Start, Aussehen, Suche, KI, Helper & Teilen, Werkzeuge, Allgemein."],
        look: ["Aufgeräumter Thunderbird", "Nachrichtenliste, Kalender-Leiste, Anhang-Vorschau, Designs und übersichtliche Einstellungen."],
      },
      movedH: "Was ist umgezogen?", movedLead: "Alle Einstellungen wurden übernommen, nur ihr Ort hat sich geändert. Markiert ist, was dich betrifft.",
      mine: "betrifft dich", show: "Zeigen",
      mv: {
        tabs: ["Ein Reiter je Add-on", "Nach Themen: Start · Aussehen · Suche · KI · Helper & Teilen · Werkzeuge · Allgemein"],
        ai: ["KI-Zusammenfassung im Reiter der Extension", "Eigener Reiter „KI-Assistent“"],
        theme: ["Theme-Add-ons Sand, Cobalt, Springlight", "Aussehen → Farben und Schrift → Design"],
        search: ["NovaBird-Search und NovaBird-DB", "Ein Reiter „Suche“ mit den Unterreitern Suche und Index"],
      },
      searchWhat: "Die Bedeutungssuche findet Mails nach dem Sinn statt nach dem genauen Wort. Dazu rechnet NovaBird für jede Mail einmal einen „Fingerabdruck“ ihrer Bedeutung. Die Wortsuche bleibt immer.",
      searchCost: "Einmalig wird das Sprachmodell für die Suche geladen ($1). Beim Rechnen braucht Thunderbird etwa $2 mehr Arbeitsspeicher; gerechnet wird, wenn der PC gerade nicht benutzt wird.",
      searchYes: "Einrichten und messen", searchNo: "Nein, nur Wortsuche", searchNoSet: "Nur die Wortsuche ist eingeschaltet.", searchUndo: "Doch einrichten",
      searchMissing: "NovaBird-Search ist nicht installiert – dieser Schritt entfällt.",
      dl: "Lade das Sprachmodell für die Suche … $1 von $2",
      waitIndex: "Der Suchindex wird gerade aufgebaut. Gemessen wird, sobald er fertig ist – du kannst schon weitermachen; das Ergebnis steht danach hier unter „Start“.",
      measuring: "Messe die Geschwindigkeit an $1 deiner neuesten Mails …", measureErr: "Messen ging nicht: $1", again: "Erneut messen", measure: "Geschwindigkeit messen",
      statRate: "Mails pro Sekunde", statMails: "Mails insgesamt", statTime: "Rechenzeit (geschätzt)", statDone: "schon fertig",
      engine: { addon: "Gerechnet im Add-on (Prozessor, $1 Kerne).", helper: "Gerechnet im NovaBird Helper.", server: "Gerechnet auf dem eigenen Server." },
      timeNote: "Reine Rechenzeit: NovaBird rechnet nur, wenn der PC gerade nicht benutzt wird, Thunderbird bleibt nutzbar. Neue Mails kommen sofort dazu.",
      allDone: "Alle Mails haben ihren Fingerabdruck schon.",
      recOk: "Passt: Dieser PC schafft das allein.", recRemote: "Läuft schon auf der Grafikkarte bzw. dem eigenen Server.",
      recGpu: "Ab $1 lohnt sich die Grafikkarte: Mit dem NovaBird Helper ist das meist in einem Bruchteil der Zeit fertig.",
      recGpuOther: "Ab $1 lohnt sich ein eigener Server mit Grafikchip (z. B. Ollama auf einem Mac): Suche → Bedeutungssuche → Wo rechnen?",
      recGpuMac: "Ab $1 lohnt sich der Grafikchip: Auf dem Mac rechnet Ollama die Suche – Suche → Bedeutungssuche → „Ollama auf diesem Mac“.",
      qMulti: "Nutzt ihr NovaBird auf mehreren PCs oder auf einem Notebook?", qOn: "Ist einer davon meistens eingeschaltet?", yes: "Ja", no: "Nein",
      recMultiOn: "Dann lohnt sich der NovaBird Helper auf dem PC, der meistens läuft: Er rechnet für alle, die anderen PCs und Notebooks bekommen die fertigen Ergebnisse und sparen Zeit und Akku.",
      recMultiOff: "Dann rechnet jeder PC selbst. Mit dem Helper lassen sich die Ergebnisse über einen geteilten Ordner abgleichen, sodass jede Mail nur einmal gerechnet wird.",
      helperRec: "Für dich empfohlen.", whyTime: "Die Bedeutungssuche bräuchte auf diesem PC etwa $1.", whyMulti: "Ihr nutzt mehrere PCs, und einer läuft meistens.",
      helperWhatH: "Was macht der Helper?",
      helperWhat: [
        "Rechnet die Bedeutungssuche auf der Grafikkarte – meist ein Vielfaches schneller als der Prozessor.",
        "Stellt ein Sprachmodell für den KI-Assistenten bereit und liest Mails vor.",
        "Rechnet für alle PCs im Netz; Ergebnisse werden verschlüsselt geteilt, sodass jede Mail nur einmal gerechnet wird.",
        "Speichert keine Mailtexte, nur verschlüsselte Ergebnisse. Installation ohne Adminrechte; Grafikkarte und passendes Sprachmodell sucht er selbst aus.",
      ],
      helperHowH: "So geht's",
      helperHow: [
        "Helper herunterladen und auf dem PC installieren, der meistens läuft – am besten einer mit Grafikkarte.",
        "In seiner Web-Oberfläche stehen unter „Verbindung“ Adresse und Kopplungscode.",
        "Im Reiter „NovaBird Helper“ beides eintragen und „Verbinden“ klicken. Danach steht hier, was er erkannt hat.",
      ],
      download: "Helper herunterladen", openHelperTab: "Reiter „NovaBird Helper“ öffnen",
      helperOk: "Verbunden mit $1", helperOkSub: "Gerät: $1 · Sprachmodell: $2", noModel: "noch keins gewählt",
      helperFail: "Eingetragen, aber gerade nicht erreichbar: $1",
      helperOther: "Den Helper gibt es nur für Windows. Ohne ihn rechnet die Suche im Add-on; für KI und schnellere Suche eignet sich ein eigener Server wie Ollama (nutzt auf dem Mac den Grafikchip). Ein Helper auf einem Windows-PC im Netz lässt sich trotzdem verbinden.",
      helperOptional: "Optional: Ohne Helper funktioniert alles – die Suche rechnet dann auf dem Prozessor, die KI braucht einen eigenen Server.",
      aiWhat: "Der KI-Assistent fasst Mails zusammen, übersetzt, erkennt Termine und Fristen, hilft beim Schreiben und stellt „Was gibt's Neues?“ zusammen. Mailtexte gehen nur an die KI, die hier eingerichtet ist.",
      aiReady: "Eingerichtet: $1", aiOff: "Eingerichtet, aber ausgeschaltet (Reiter „KI-Assistent“).", aiViaHelper: "$1 im NovaBird Helper", aiViaOwn: "$1 auf $2",
      aiUseHelper: "KI über den Helper nutzen ($1)", aiHelperReady: "Der verbundene Helper hat ein Sprachmodell: $1.",
      aiHelperNoModel: "Der Helper ist verbunden, hat aber noch kein Sprachmodell. In seiner Web-Oberfläche unter „Sprachmodell“ eins wählen – er schlägt eins passend zur Grafikkarte vor.",
      aiOllama: "Ollama auf diesem PC gefunden (Modelle: $1). Im Reiter „KI-Assistent“ ein Modell wählen.",
      aiNone: "Keine KI gefunden. Möglich sind der NovaBird Helper (Sprachmodell in seiner Web-Oberfläche wählen) oder ein eigenes Ollama bzw. ein OpenAI-kompatibler Server.",
      openAiTab: "Reiter „KI-Assistent“ öffnen", featH: "Funktionen",
      feat: { summary: "Zusammenfassung", translate: "Übersetzen", events: "Termine und Aufgaben", deadlines: "Fristen", overview: "Was gibt's Neues?", speech: "Vorlesen (nur mit Helper)", compose: "Schreiben", phish: "Phishing-Prüfung (für NovaBird Phishing-Schutz, jede neue Mail)" },
      doneH: "Fertig", doneLead: "So ist NovaBird jetzt eingerichtet. Offenes lässt sich jederzeit hier unter „Start“ nachholen.",
      ovIntroUp: "Was neu ist und wo die Einstellungen jetzt stehen.", ovIntroNew: "Was NovaBird kann.",
      sOff: "Aus – nur Wortsuche.", sMissing: "NovaBird-Search ist nicht installiert.", sOpen: "Noch nicht eingerichtet.", sDl: "Sprachmodell wird geladen ($1 %).",
      sWait: "Wartet auf den Suchindex.", sRun: "$1 von $2 Mails ($3 %)", sEta: " · noch etwa $1", sDone: "Fertig: $1 Mails.", sErr: "Fehler: $1",
      hOk: "Verbunden: $1", hOpen: "Nicht verbunden.", hRec: "Nicht verbunden – für dich empfohlen.", hOther: "Nur für Windows – hier nicht nötig.",
      aOpen: "Noch nicht eingerichtet.",
      lookTitle: "Aussehen", lookLead: "So sieht die Nachrichtenliste aus. Jede Wahl wirkt sofort im Hauptfenster – einfach ausprobieren.", lookStyleH: "Stil", styles: {"default": ["Betterbird-Standard", "Unverändert: Absender, Betreff und Datum in zwei bis drei Zeilen."], "soft": ["Sanft", "Runde Karten mit Avatar und Vorschauzeile."], "clear": ["Klar", "Eine flache Zeile pro Mail, dicht und übersichtlich."], "thread": ["Faden", "Zeitleiste: Datum links, Karten mit Vorschau."]}, lookDenH: "Dichte", dens: {"airy": ["Luftig", "Avatar, Vorschau, großzügige Abstände."], "normal": ["Normal", "Zwei Zeilen, etwa 40 % mehr Mails sichtbar."], "compact": ["Kompakt", "Eine Zeile pro Mail wie eine Tabelle."]}, lookDenNote: "Die Dichte gilt für Sanft, Klar und Faden, nicht für den Betterbird-Standard.", lookThemeH: "Design", themes: {"": ["Thunderbird", "Farben des Themes aus dem Add-ons-Manager."], "sand": ["Sand", "Ruhig, warme Grautöne, Blau nur als Akzent."], "cobalt": ["Cobalt", "Kompakt, kräftiges Blau, starke Kontraste."], "springlight": ["Springlight", "Neutral hell mit frischem Blau, graphit im Dunkel."]}, lookMore: "Weitere Einstellungen zum Aussehen", lookNow: "Stil: $1 · Design: $2", aiPathH: "Wo soll die KI rechnen?", paths: {"helper": ["NovaBird Helper", "Auf einem PC mit Grafikkarte, für alle PCs im Haus oder Büro (Windows)."], "ollama": ["Ollama auf diesem PC", "Kostenloses Programm, rechnet hier auf diesem Rechner."], "own": ["Eigener Server", "Ollama auf einem anderen PC oder ein OpenAI-kompatibler Dienst."], "none": ["Ohne KI", "Alles andere in NovaBird funktioniert auch ohne."]}, aiHelperNotConn: "Noch kein NovaBird Helper verbunden. Erst verbinden (Adresse und Kopplungscode stehen in seiner Web-Oberfläche unter „Verbindung“) – danach geht es hier weiter.", aiHelperConnect: "Helper verbinden", aiOllamaModels: "Ollama läuft auf diesem PC. Welches Sprachmodell?", aiOllamaNoModel: "Ollama läuft, hat aber noch kein Sprachmodell. Empfohlen: in der Eingabeaufforderung „ollama pull gemma3:12b“ eingeben, danach „Erneut suchen“.", aiOllamaMissing: "Ollama wurde auf diesem PC nicht gefunden. Nach der Installation „Erneut suchen“ klicken.", aiOllamaGet: "Ollama herunterladen", aiRescan: "Erneut suchen", aiUse: "Übernehmen", aiTesting: "Prüfe die Verbindung …", aiTestOk: "Eingerichtet: $1 antwortet.", aiTestFail: "Das ging nicht: $1", aiOwnType: "Art", aiOwnUrl: "Adresse", aiOwnKey: "API-Schlüssel (optional)", aiOwnModel: "Sprachmodell", aiOwnLoad: "Modelle laden", aiOwnHint: "Beispiele: http://192.168.1.20:11434 (Ollama auf einem anderen PC) oder https://server/v1 (OpenAI-kompatibel). Mailtexte gehen nur an diese Adresse.", aiNoneSet: "Die KI bleibt aus. Sie lässt sich jederzeit hier unter „Start“ oder unter „KI“ einrichten.", aiOther: "Anderen Weg wählen", aiErr: {"permission": "Thunderbird hat den Zugriff auf diese Adresse nicht erlaubt.", "url": "Die Adresse ist ungültig.", "nomodel": "Der Helper hat noch kein Sprachmodell.", "model": "Dieses Sprachmodell gibt es dort nicht.", "nomodels": "Dort gibt es kein Sprachmodell."},
      searchWhereH: "Wo soll die Bedeutungssuche rechnen?", recommended: "empfohlen", where: {"helper": ["NovaBird Helper", "Auf einem PC mit Grafikkarte – meist ein Vielfaches schneller, rechnet für alle PCs im Haus oder Büro. Der Helper läuft unter Windows."], "here": ["Auf diesem PC", "Ohne Zusatzprogramm: rechnet im Add-on auf dem Prozessor, wenn der PC gerade nicht benutzt wird."], "none": ["Nur Wortsuche", "Keine Bedeutungssuche – die Wortsuche findet weiter alles mit den genauen Wörtern."]}, searchHelperOn: "Die Bedeutungssuche rechnet im NovaBird Helper ($1).", searchHelperUse: "Über diesen Helper rechnen", searchHelperConn: "Verbunden mit dem Helper $1.", searchHelperChecking: "Prüfe den Helper mit Probetexten …", searchHelperFail: "Der Helper rechnet die Suche gerade nicht: $1", searchToHere: "Stattdessen auf diesem PC rechnen", searchToHelper: "Über den Helper rechnen", searchErr: {"permission": "Thunderbird hat den Zugriff auf den Helper nicht erlaubt.", "url": "Die Adresse des Helpers ist ungültig.", "probe": "Probetexte nicht bestanden."}, pairHaveH: "Läuft der NovaBird Helper schon auf einem PC im Netz?", pairHaveYes: "Ja, er läuft", pairHaveNo: "Noch nicht – Anleitung", pairInstallH: "Helper installieren", pairInstall: ["„Helper herunterladen“ und die Datei auf dem PC starten, der meistens läuft – am besten einer mit Grafikkarte. Adminrechte sind nicht nötig.", "Beim ersten Start öffnet sich seine Einrichtung im Browser: Gruppe anlegen; ein passendes Sprachmodell schlägt er selbst vor.", "Zum Schluss dort „Kopplungsmodus starten“ klicken – dann hier weiter."], pairInstallOther: "Den Helper gibt es nur für Windows: Installiere ihn auf einem Windows-PC im Netz – dieser PC verbindet sich dann damit.", pairReady: "Helper läuft – weiter zum Koppeln", pairFindH: "Mit dem Helper koppeln", pairFindText: "Am Helper-PC in der Web-Oberfläche unter „PCs“ auf „Kopplungsmodus starten“ klicken (läuft 5 Minuten). Dann hier suchen.", pairFind: "Helper im Netz suchen", pairFinding: "Suche im Netz …", pairNone: "Kein Helper im Kopplungsmodus gefunden. Läuft der Kopplungsmodus am Helper? Dann noch einmal suchen.", pairWith: "Koppeln", pairSasText: "Vergleiche diese Zahl mit der am Helper. Nur wenn sie gleich ist: dort „Zulassen“ und hier „Zahl stimmt“ klicken.", pairConfirm: "Zahl stimmt", pairCancel: "Abbrechen", pairStarting: "Verbinde mit dem Helper …", pairWait: "Warte auf „Zulassen“ am Helper …", pairConfirmNow: "Am Helper zugelassen – bitte bestätigen, dass die Zahl gleich ist.", pairErr: {"off": "Der Helper ist nicht (mehr) im Kopplungsmodus.", "old": "Dieser Helper ist zu alt – bitte auf Version 0.5.7 oder neuer aktualisieren.", "denied": "Am Helper abgelehnt.", "expired": "Abgelaufen – bitte noch einmal koppeln.", "net": "Der Helper antwortet nicht. Läuft er (ab Version 0.5.7)?"}, pairAgain: "Noch einmal suchen", pairManual: "Adresse und Code von Hand eintragen", pairNotInstalled: "Helper noch nicht installiert?", pairDone: "Gekoppelt mit $1.", offerTitle: "Gleich mitnutzen für:", offerSearch: "Bedeutungssuche", offerAi: "KI-Assistent ($1)", offerApply: "Übernehmen", helperUsing: "Genutzt für: $1", helperUnused: "Noch für nichts genutzt – unten auswählen.", useSearchShort: "Bedeutungssuche", useAiShort: "KI-Assistent ($1)", helperMore: "Team-Kalender, Adressbücher und mehr",
      lt1: "unter einer Minute", about: "etwa $1",
    },
    en: {
      titleUp: "Welcome to NovaBird 2.0", titleNew: "Welcome to NovaBird", titleOverview: "Setup",
      leadWizard: "A few minutes and everything is set up. Every step can be skipped and done later here under “Start”.",
      leadOverview: "What is set up on this PC – and what is still missing.",
      steps: { intro: "New", moved: "Moved", search: "Meaning search", helper: "NovaBird Helper", ai: "AI assistant", done: "Done" },
      back: "Back", next: "Next", finish: "Done", toOverview: "Overview", restart: "Start the assistant again", setUp: "Set up", view: "View",
      pill: { done: "Done", open: "Open", run: "Running", none: "Optional" },
      introUpH: "What's new in 2.0", introNewH: "What NovaBird does",
      f: {
        semantic: ["Meaning search (beta)", "Finds messages by meaning: “parents' meeting” also finds “parent-teacher evening”. Word search stays as it was."],
        ai: ["AI assistant", "Summarise, translate, spot appointments and deadlines, draft replies, “What's new?” and read aloud – with an AI on your own PC or network."],
        helper: ["NovaBird Helper (optional)", "Computes search and AI on the graphics card – for all PCs of the family or the office. For Windows."],
        four: ["Four add-ons instead of eight", "The designs are now part of the Extension; search bar and search index are one add-on: NovaBird-Search."],
        tabs: ["Settings sorted by task", "Settings → NovaBird is grouped by topic: Start, Appearance, Search, AI, Helper & sharing, Tools, General."],
        look: ["A tidier Thunderbird", "Message list, calendar pane, attachment preview, designs and clearer settings."],
      },
      movedH: "What has moved?", movedLead: "All settings were taken over; only their place has changed. What concerns you is marked.",
      mine: "concerns you", show: "Show",
      mv: {
        tabs: ["One tab per add-on", "By topic: Start · Appearance · Search · AI · Helper & sharing · Tools · General"],
        ai: ["AI summary in the Extension's tab", "Its own tab “AI assistant”"],
        theme: ["Theme add-ons Sand, Cobalt, Springlight", "Appearance → Colors and fonts → Design"],
        search: ["NovaBird-Search and NovaBird-DB", "One tab “Search” with the sub-tabs Search and Index"],
      },
      searchWhat: "Meaning search finds messages by what they mean instead of the exact word. For this NovaBird computes a “fingerprint” of each message's meaning once. Word search always stays.",
      searchCost: "The language model for search is downloaded once ($1). While computing, Thunderbird needs about $2 more memory; it computes while the PC is not in use.",
      searchYes: "Set up and measure", searchNo: "No, word search only", searchNoSet: "Only word search is switched on.", searchUndo: "Set it up after all",
      searchMissing: "NovaBird-Search is not installed – this step does not apply.",
      dl: "Downloading the language model for search … $1 of $2",
      waitIndex: "The search index is still being built. Measuring starts once it is ready – you can carry on; the result will then be shown here under “Start”.",
      measuring: "Measuring the speed with $1 of your newest messages …", measureErr: "Measuring failed: $1", again: "Measure again", measure: "Measure the speed",
      statRate: "messages per second", statMails: "messages in total", statTime: "computing time (estimate)", statDone: "already done",
      engine: { addon: "Computed in the add-on (processor, $1 cores).", helper: "Computed in the NovaBird Helper.", server: "Computed on your own server." },
      timeNote: "Pure computing time: NovaBird only computes while the PC is not in use, Thunderbird stays usable. New messages are added right away.",
      allDone: "All messages already have their fingerprint.",
      recOk: "Fine: this PC manages on its own.", recRemote: "Already runs on the graphics card or your own server.",
      recGpu: "From $1 on a graphics card pays off: with the NovaBird Helper it is usually done in a fraction of the time.",
      recGpuOther: "From $1 on your own server with a graphics chip pays off (e.g. Ollama on a Mac): Search → Meaning search → Where to compute?",
      recGpuMac: "From $1 on the graphics chip pays off: on a Mac, Ollama computes the search – Search → Meaning search → “Ollama on this Mac”.",
      qMulti: "Do you use NovaBird on several PCs or on a laptop?", qOn: "Is one of them switched on most of the time?", yes: "Yes", no: "No",
      recMultiOn: "Then the NovaBird Helper pays off on the PC that is usually on: it computes for everyone, the other PCs and laptops get the finished results and save time and battery.",
      recMultiOff: "Then every PC computes on its own. With the Helper the results can be synced through a shared folder, so each message is computed only once.",
      helperRec: "Recommended for you.", whyTime: "Meaning search would take about $1 on this PC.", whyMulti: "You use several PCs and one is usually on.",
      helperWhatH: "What does the Helper do?",
      helperWhat: [
        "Computes the meaning search on the graphics card – usually many times faster than the processor.",
        "Provides a language model for the AI assistant and reads messages aloud.",
        "Computes for all PCs on the network; results are shared encrypted, so each message is computed only once.",
        "Stores no message texts, only encrypted results. Installs without admin rights; picks the graphics card and a fitting language model itself.",
      ],
      helperHowH: "How it works",
      helperHow: [
        "Download the Helper and install it on the PC that is usually on – ideally one with a graphics card.",
        "Its web interface shows address and pairing code under “Connection”.",
        "Enter both in the tab “NovaBird Helper” and click “Connect”. What it detected is then shown here.",
      ],
      download: "Download the Helper", openHelperTab: "Open the “NovaBird Helper” tab",
      helperOk: "Connected to $1", helperOkSub: "Device: $1 · Language model: $2", noModel: "none selected yet",
      helperFail: "Configured, but not reachable right now: $1",
      helperOther: "The Helper is only available for Windows. Without it, search computes in the add-on; for AI and faster search your own server such as Ollama works well (uses the graphics chip on a Mac). A Helper on a Windows PC on the network can still be connected.",
      helperOptional: "Optional: everything works without the Helper – search then computes on the processor, AI needs your own server.",
      aiWhat: "The AI assistant summarises messages, translates, spots appointments and deadlines, helps with writing and puts together “What's new?”. Message texts only go to the AI set up here.",
      aiReady: "Set up: $1", aiOff: "Set up, but switched off (tab “AI assistant”).", aiViaHelper: "$1 in the NovaBird Helper", aiViaOwn: "$1 on $2",
      aiUseHelper: "Use AI through the Helper ($1)", aiHelperReady: "The connected Helper has a language model: $1.",
      aiHelperNoModel: "The Helper is connected but has no language model yet. Choose one in its web interface under “Language model” – it suggests one that fits the graphics card.",
      aiOllama: "Found Ollama on this PC (models: $1). Choose a model in the tab “AI assistant”.",
      aiNone: "No AI found. Options are the NovaBird Helper (choose a language model in its web interface) or your own Ollama or an OpenAI-compatible server.",
      openAiTab: "Open the “AI assistant” tab", featH: "Functions",
      feat: { summary: "Summary", translate: "Translate", events: "Appointments and tasks", deadlines: "Deadlines", overview: "What's new?", speech: "Read aloud (Helper only)", compose: "Write", phish: "Phishing check (for NovaBird Phishing Protection, every new message)" },
      doneH: "Done", doneLead: "This is how NovaBird is set up now. Anything open can be done any time here under “Start”.",
      ovIntroUp: "What is new and where the settings are now.", ovIntroNew: "What NovaBird does.",
      sOff: "Off – word search only.", sMissing: "NovaBird-Search is not installed.", sOpen: "Not set up yet.", sDl: "Downloading the language model ($1 %).",
      sWait: "Waiting for the search index.", sRun: "$1 of $2 messages ($3 %)", sEta: " · about $1 left", sDone: "Done: $1 messages.", sErr: "Error: $1",
      hOk: "Connected: $1", hOpen: "Not connected.", hRec: "Not connected – recommended for you.", hOther: "Windows only – not needed here.",
      aOpen: "Not set up yet.",
      lookTitle: "Appearance", lookLead: "This is how the message list looks. Every choice takes effect in the main window right away – just try it.", lookStyleH: "Style", styles: {"default": ["Betterbird default", "Unchanged: sender, subject and date in two to three lines."], "soft": ["Soft", "Round cards with avatar and preview line."], "clear": ["Clear", "One flat row per message, dense and clear."], "thread": ["Thread", "Timeline: date on the left, cards with preview."]}, lookDenH: "Density", dens: {"airy": ["Airy", "Avatar, preview, generous spacing."], "normal": ["Normal", "Two lines, about 40 % more messages visible."], "compact": ["Compact", "One row per message like a table."]}, lookDenNote: "Density applies to Soft, Clear and Thread, not to the Betterbird default.", lookThemeH: "Design", themes: {"": ["Thunderbird", "Colours of the theme from the Add-ons Manager."], "sand": ["Sand", "Calm, warm greys, blue only as the accent."], "cobalt": ["Cobalt", "Compact, strong blue, high contrast."], "springlight": ["Springlight", "Neutral light with a fresh blue, graphite in dark mode."]}, lookMore: "More appearance settings", lookNow: "Style: $1 · Design: $2", aiPathH: "Where should the AI compute?", paths: {"helper": ["NovaBird Helper", "On a PC with a graphics card, for all PCs at home or in the office (Windows)."], "ollama": ["Ollama on this PC", "Free program, computes here on this computer."], "own": ["Own server", "Ollama on another PC or an OpenAI-compatible service."], "none": ["Without AI", "Everything else in NovaBird works without it."]}, aiHelperNotConn: "No NovaBird Helper connected yet. Connect it first (address and pairing code are in its web interface under “Connection”) – then continue here.", aiHelperConnect: "Connect helper", aiOllamaModels: "Ollama is running on this PC. Which language model?", aiOllamaNoModel: "Ollama is running but has no language model yet. Recommended: type “ollama pull gemma3:12b” in a command prompt, then “Search again”.", aiOllamaMissing: "Ollama was not found on this PC. After installing it, click “Search again”.", aiOllamaGet: "Download Ollama", aiRescan: "Search again", aiUse: "Use it", aiTesting: "Checking the connection …", aiTestOk: "Set up: $1 answers.", aiTestFail: "That did not work: $1", aiOwnType: "Kind", aiOwnUrl: "Address", aiOwnKey: "API key (optional)", aiOwnModel: "Language model", aiOwnLoad: "Load models", aiOwnHint: "Examples: http://192.168.1.20:11434 (Ollama on another PC) or https://server/v1 (OpenAI-compatible). Message texts go only to this address.", aiNoneSet: "The AI stays off. It can be set up any time here under “Start” or under “AI”.", aiOther: "Choose another way", aiErr: {"permission": "Thunderbird did not allow access to this address.", "url": "The address is not valid.", "nomodel": "The helper has no language model yet.", "model": "This language model does not exist there.", "nomodels": "There is no language model there."},
      searchWhereH: "Where should meaning search compute?", recommended: "recommended", where: {"helper": ["NovaBird Helper", "On a PC with a graphics card – usually many times faster, computes for all PCs at home or in the office. The helper runs on Windows."], "here": ["On this PC", "No extra program: computes in the add-on on the processor while the PC is not in use."], "none": ["Word search only", "No meaning search – word search still finds everything with the exact words."]}, searchHelperOn: "Meaning search computes in the NovaBird Helper ($1).", searchHelperUse: "Compute with this helper", searchHelperConn: "Connected to the helper $1.", searchHelperChecking: "Checking the helper with test texts …", searchHelperFail: "The helper does not compute the search right now: $1", searchToHere: "Compute on this PC instead", searchToHelper: "Compute with the helper", searchErr: {"permission": "Thunderbird did not allow access to the helper.", "url": "The helper's address is invalid.", "probe": "Test texts failed."}, pairHaveH: "Is the NovaBird Helper already running on a PC in your network?", pairHaveYes: "Yes, it is running", pairHaveNo: "Not yet – show me how", pairInstallH: "Install the helper", pairInstall: ["Click “Download helper” and start the file on the PC that is usually on – ideally one with a graphics card. No admin rights needed.", "On first start its setup opens in the browser: create a group; it suggests a suitable language model itself.", "Finally click “Start pairing mode” there – then continue here."], pairInstallOther: "The helper is Windows only: install it on a Windows PC in your network – this PC then connects to it.", pairReady: "Helper is running – continue to pairing", pairFindH: "Pair with the helper", pairFindText: "On the helper PC, click “Start pairing mode” under “PCs” in the web interface (runs for 5 minutes). Then search here.", pairFind: "Search the network for a helper", pairFinding: "Searching the network …", pairNone: "No helper in pairing mode found. Is pairing mode running on the helper? Then search again.", pairWith: "Pair", pairSasText: "Compare this number with the one on the helper. Only if they match: click “Allow” there and “Number matches” here.", pairConfirm: "Number matches", pairCancel: "Cancel", pairStarting: "Connecting to the helper …", pairWait: "Waiting for “Allow” on the helper …", pairConfirmNow: "Allowed on the helper – please confirm that the number is the same.", pairErr: {"off": "The helper is not (or no longer) in pairing mode.", "old": "This helper is too old – please update it to version 0.5.7 or later.", "denied": "Declined on the helper.", "expired": "Expired – please pair again.", "net": "The helper does not answer. Is it running (version 0.5.7 or later)?"}, pairAgain: "Search again", pairManual: "Enter address and code by hand", pairNotInstalled: "Helper not installed yet?", pairDone: "Paired with $1.", offerTitle: "Use it right away for:", offerSearch: "Meaning search", offerAi: "AI assistant ($1)", offerApply: "Use it", helperUsing: "Used for: $1", helperUnused: "Not used for anything yet – choose below.", useSearchShort: "meaning search", useAiShort: "AI assistant ($1)", helperMore: "Team calendars, address books and more",
      lt1: "less than a minute", about: "about $1",
    },
    fr: {
      titleUp: "Bienvenue dans NovaBird 2.0", titleNew: "Bienvenue dans NovaBird", titleOverview: "Configuration",
      leadWizard: "En quelques minutes, tout est configuré. Chaque étape peut être ignorée et reprise plus tard ici, sous « Accueil ».",
      leadOverview: "Ce qui est configuré sur ce PC – et ce qui manque encore.",
      steps: { intro: "Nouveautés", moved: "Déplacé", search: "Recherche par le sens", helper: "NovaBird Helper", ai: "Assistant IA", done: "Terminé" },
      back: "Retour", next: "Suivant", finish: "Terminé", toOverview: "Vue d’ensemble", restart: "Relancer l’assistant", setUp: "Configurer", view: "Voir",
      pill: { done: "Fait", open: "À faire", run: "En cours", none: "Facultatif" },
      introUpH: "Nouveautés de la 2.0", introNewH: "Ce que fait NovaBird",
      f: {
        semantic: ["Recherche par le sens (bêta)", "Trouve les messages par leur sens : « réunion des parents » trouve aussi « soirée parents-professeurs ». La recherche par mots reste inchangée."],
        ai: ["Assistant IA", "Résumer, traduire, repérer rendez-vous et échéances, rédiger des réponses, « Quoi de neuf ? » et lecture à voix haute – avec une IA sur votre PC ou votre réseau."],
        helper: ["NovaBird Helper (facultatif)", "Calcule la recherche et l’IA sur la carte graphique – pour tous les PC de la famille ou du bureau. Pour Windows."],
        four: ["Quatre modules au lieu de huit", "Les thèmes font maintenant partie de l’Extension ; barre de recherche et index ne forment qu’un module : NovaBird-Search."],
        tabs: ["Paramètres par tâche", "Paramètres → NovaBird est classé par thème : Accueil, Apparence, Recherche, IA, Helper et partage, Outils, Général."],
        look: ["Un Thunderbird plus clair", "Liste des messages, volet agenda, aperçu des pièces jointes, thèmes et paramètres plus lisibles."],
      },
      movedH: "Qu’est-ce qui a changé de place ?", movedLead: "Tous les paramètres ont été repris, seul leur emplacement a changé. Ce qui vous concerne est signalé.",
      mine: "vous concerne", show: "Afficher",
      mv: {
        tabs: ["Un onglet par module", "Par thème : Accueil · Apparence · Recherche · IA · Helper et partage · Outils · Général"],
        ai: ["Résumé IA dans l’onglet de l’Extension", "Onglet propre « Assistant IA »"],
        theme: ["Modules de thème Sand, Cobalt, Springlight", "Apparence → Couleurs et police → Thème"],
        search: ["NovaBird-Search et NovaBird-DB", "Un onglet « Recherche » avec les sous-onglets Recherche et Index"],
      },
      searchWhat: "La recherche par le sens trouve les messages selon ce qu’ils veulent dire, pas selon le mot exact. Pour cela, NovaBird calcule une fois une « empreinte » du sens de chaque message. La recherche par mots reste toujours disponible.",
      searchCost: "Le modèle de langue pour la recherche est téléchargé une fois ($1). Pendant le calcul, Thunderbird utilise environ $2 de mémoire en plus ; le calcul se fait quand le PC n’est pas utilisé.",
      searchYes: "Configurer et mesurer", searchNo: "Non, recherche par mots seulement", searchNoSet: "Seule la recherche par mots est activée.", searchUndo: "Configurer quand même",
      searchMissing: "NovaBird-Search n’est pas installé – cette étape est sans objet.",
      dl: "Téléchargement du modèle de langue … $1 sur $2",
      waitIndex: "L’index de recherche est en cours de construction. La mesure démarre dès qu’il est prêt – vous pouvez continuer ; le résultat apparaîtra ensuite ici, sous « Accueil ».",
      measuring: "Mesure de la vitesse sur $1 de vos messages les plus récents …", measureErr: "Mesure impossible : $1", again: "Mesurer à nouveau", measure: "Mesurer la vitesse",
      statRate: "messages par seconde", statMails: "messages au total", statTime: "temps de calcul (estimé)", statDone: "déjà fait",
      engine: { addon: "Calculé dans le module (processeur, $1 cœurs).", helper: "Calculé dans le NovaBird Helper.", server: "Calculé sur votre propre serveur." },
      timeNote: "Temps de calcul pur : NovaBird ne calcule que lorsque le PC n’est pas utilisé, Thunderbird reste utilisable. Les nouveaux messages sont ajoutés tout de suite.",
      allDone: "Tous les messages ont déjà leur empreinte.",
      recOk: "Parfait : ce PC s’en sort seul.", recRemote: "Tourne déjà sur la carte graphique ou votre propre serveur.",
      recGpu: "À partir de $1, la carte graphique vaut le coup : avec le NovaBird Helper, c’est en général fait en une fraction du temps.",
      recGpuOther: "À partir de $1, un serveur avec puce graphique vaut le coup (p. ex. Ollama sur un Mac) : Recherche → Recherche par le sens → Où calculer ?",
      recGpuMac: "À partir de $1, la puce graphique vaut le coup : sur Mac, Ollama calcule la recherche – Recherche → Recherche par le sens → « Ollama sur ce Mac ».",
      qMulti: "Utilisez-vous NovaBird sur plusieurs PC ou sur un portable ?", qOn: "L’un d’eux est-il allumé la plupart du temps ?", yes: "Oui", no: "Non",
      recMultiOn: "Le NovaBird Helper vaut alors le coup sur le PC qui reste allumé : il calcule pour tous, les autres PC et portables reçoivent les résultats et économisent temps et batterie.",
      recMultiOff: "Chaque PC calcule alors lui-même. Avec le Helper, les résultats peuvent être synchronisés via un dossier partagé, chaque message n’est calculé qu’une fois.",
      helperRec: "Recommandé pour vous.", whyTime: "La recherche par le sens prendrait environ $1 sur ce PC.", whyMulti: "Vous utilisez plusieurs PC et l’un d’eux reste allumé.",
      helperWhatH: "Que fait le Helper ?",
      helperWhat: [
        "Calcule la recherche par le sens sur la carte graphique – en général bien plus vite que le processeur.",
        "Fournit un modèle de langue à l’assistant IA et lit les messages à voix haute.",
        "Calcule pour tous les PC du réseau ; les résultats sont partagés chiffrés, chaque message n’est calculé qu’une fois.",
        "Ne stocke aucun texte de message, seulement des résultats chiffrés. S’installe sans droits d’administrateur ; choisit lui-même la carte graphique et un modèle adapté.",
      ],
      helperHowH: "Comment faire",
      helperHow: [
        "Télécharger le Helper et l’installer sur le PC qui reste allumé – idéalement avec une carte graphique.",
        "Son interface web affiche l’adresse et le code d’appairage sous « Connexion ».",
        "Saisir les deux dans l’onglet « NovaBird Helper » et cliquer sur « Connecter ». Ce qu’il a détecté s’affiche ensuite ici.",
      ],
      download: "Télécharger le Helper", openHelperTab: "Ouvrir l’onglet « NovaBird Helper »",
      helperOk: "Connecté à $1", helperOkSub: "Appareil : $1 · Modèle de langue : $2", noModel: "aucun choisi",
      helperFail: "Configuré, mais injoignable pour le moment : $1",
      helperOther: "Le Helper n’existe que pour Windows. Sans lui, la recherche calcule dans le module ; pour l’IA et une recherche plus rapide, un serveur comme Ollama convient (utilise la puce graphique sur un Mac). Un Helper sur un PC Windows du réseau peut tout de même être connecté.",
      helperOptional: "Facultatif : tout fonctionne sans le Helper – la recherche calcule alors sur le processeur, l’IA a besoin de votre propre serveur.",
      aiWhat: "L’assistant IA résume les messages, traduit, repère rendez-vous et échéances, aide à rédiger et prépare « Quoi de neuf ? ». Les textes des messages ne vont qu’à l’IA configurée ici.",
      aiReady: "Configuré : $1", aiOff: "Configuré, mais désactivé (onglet « Assistant IA »).", aiViaHelper: "$1 dans le NovaBird Helper", aiViaOwn: "$1 sur $2",
      aiUseHelper: "Utiliser l’IA via le Helper ($1)", aiHelperReady: "Le Helper connecté a un modèle de langue : $1.",
      aiHelperNoModel: "Le Helper est connecté mais n’a pas encore de modèle de langue. En choisir un dans son interface web sous « Modèle de langue » – il en propose un adapté à la carte graphique.",
      aiOllama: "Ollama trouvé sur ce PC (modèles : $1). Choisir un modèle dans l’onglet « Assistant IA ».",
      aiNone: "Aucune IA trouvée. Possible : le NovaBird Helper (choisir un modèle dans son interface web) ou votre propre Ollama ou un serveur compatible OpenAI.",
      openAiTab: "Ouvrir l’onglet « Assistant IA »", featH: "Fonctions",
      feat: { summary: "Résumé", translate: "Traduire", events: "Rendez-vous et tâches", deadlines: "Échéances", overview: "Quoi de neuf ?", speech: "Lecture à voix haute (Helper uniquement)", compose: "Rédiger", phish: "Contrôle anti-hameçonnage (pour NovaBird Protection anti-hameçonnage, chaque nouveau message)" },
      doneH: "Terminé", doneLead: "Voici comment NovaBird est configuré. Ce qui reste peut être fait à tout moment ici, sous « Accueil ».",
      ovIntroUp: "Ce qui est nouveau et où se trouvent les paramètres.", ovIntroNew: "Ce que fait NovaBird.",
      sOff: "Désactivée – recherche par mots seulement.", sMissing: "NovaBird-Search n’est pas installé.", sOpen: "Pas encore configurée.", sDl: "Téléchargement du modèle ($1 %).",
      sWait: "En attente de l’index de recherche.", sRun: "$1 sur $2 messages ($3 %)", sEta: " · encore environ $1", sDone: "Terminé : $1 messages.", sErr: "Erreur : $1",
      hOk: "Connecté : $1", hOpen: "Non connecté.", hRec: "Non connecté – recommandé pour vous.", hOther: "Windows uniquement – inutile ici.",
      aOpen: "Pas encore configuré.",
      lookTitle: "Apparence", lookLead: "Voici l’aspect de la liste des messages. Chaque choix s’applique tout de suite dans la fenêtre principale – il suffit d’essayer.", lookStyleH: "Style", styles: {"default": ["Standard de Betterbird", "Inchangé : expéditeur, objet et date sur deux à trois lignes."], "soft": ["Doux", "Cartes arrondies avec avatar et ligne d’aperçu."], "clear": ["Net", "Une ligne plate par message, dense et claire."], "thread": ["Fil", "Chronologie : date à gauche, cartes avec aperçu."]}, lookDenH: "Densité", dens: {"airy": ["Aérée", "Avatar, aperçu, espacements généreux."], "normal": ["Normale", "Deux lignes, environ 40 % de messages en plus."], "compact": ["Compacte", "Une ligne par message comme un tableau."]}, lookDenNote: "La densité vaut pour Doux, Net et Fil, pas pour le standard de Betterbird.", lookThemeH: "Thème", themes: {"": ["Thunderbird", "Couleurs du thème du gestionnaire de modules."], "sand": ["Sand", "Calme, gris chauds, le bleu seulement en accent."], "cobalt": ["Cobalt", "Compact, bleu intense, contrastes marqués."], "springlight": ["Springlight", "Clair et neutre au bleu frais, graphite en mode sombre."]}, lookMore: "Autres réglages d’apparence", lookNow: "Style : $1 · Thème : $2", aiPathH: "Où l’IA doit-elle calculer ?", paths: {"helper": ["NovaBird Helper", "Sur un PC avec carte graphique, pour tous les PC de la maison ou du bureau (Windows)."], "ollama": ["Ollama sur ce PC", "Programme gratuit, calcule ici sur cet ordinateur."], "own": ["Serveur à vous", "Ollama sur un autre PC ou un service compatible OpenAI."], "none": ["Sans IA", "Tout le reste de NovaBird fonctionne aussi sans."]}, aiHelperNotConn: "Aucun NovaBird Helper connecté. Connectez-le d’abord (adresse et code d’appairage dans son interface web, « Connexion ») – puis continuez ici.", aiHelperConnect: "Connecter le Helper", aiOllamaModels: "Ollama tourne sur ce PC. Quel modèle de langage ?", aiOllamaNoModel: "Ollama tourne mais n’a pas encore de modèle. Conseillé : taper « ollama pull gemma3:12b » dans l’invite de commandes, puis « Chercher à nouveau ».", aiOllamaMissing: "Ollama est introuvable sur ce PC. Après l’installation, cliquer sur « Chercher à nouveau ».", aiOllamaGet: "Télécharger Ollama", aiRescan: "Chercher à nouveau", aiUse: "Utiliser", aiTesting: "Vérification de la connexion …", aiTestOk: "Configuré : $1 répond.", aiTestFail: "Cela n’a pas marché : $1", aiOwnType: "Type", aiOwnUrl: "Adresse", aiOwnKey: "Clé API (facultatif)", aiOwnModel: "Modèle de langage", aiOwnLoad: "Charger les modèles", aiOwnHint: "Exemples : http://192.168.1.20:11434 (Ollama sur un autre PC) ou https://serveur/v1 (compatible OpenAI). Les textes des messages ne vont qu’à cette adresse.", aiNoneSet: "L’IA reste désactivée. Elle peut être configurée à tout moment ici sous « Accueil » ou sous « IA ».", aiOther: "Choisir une autre voie", aiErr: {"permission": "Thunderbird n’a pas autorisé l’accès à cette adresse.", "url": "L’adresse n’est pas valide.", "nomodel": "Le Helper n’a pas encore de modèle de langage.", "model": "Ce modèle n’existe pas à cet endroit.", "nomodels": "Il n’y a aucun modèle de langage à cet endroit."},
      searchWhereH: "Où la recherche par le sens doit-elle calculer ?", recommended: "recommandé", where: {"helper": ["NovaBird Helper", "Sur un PC avec carte graphique – en général bien plus rapide, calcule pour tous les PC de la maison ou du bureau. Le Helper fonctionne sous Windows."], "here": ["Sur ce PC", "Sans programme supplémentaire : calcule dans le module sur le processeur quand le PC n’est pas utilisé."], "none": ["Recherche par mots seulement", "Pas de recherche par le sens – la recherche par mots trouve toujours tout avec les mots exacts."]}, searchHelperOn: "La recherche par le sens calcule dans le NovaBird Helper ($1).", searchHelperUse: "Calculer avec ce Helper", searchHelperConn: "Connecté au Helper $1.", searchHelperChecking: "Vérification du Helper avec des textes de test …", searchHelperFail: "Le Helper ne calcule pas la recherche pour le moment : $1", searchToHere: "Calculer plutôt sur ce PC", searchToHelper: "Calculer avec le Helper", searchErr: {"permission": "Thunderbird n’a pas autorisé l’accès au Helper.", "url": "L’adresse du Helper n’est pas valide.", "probe": "Textes de test non réussis."}, pairHaveH: "Le NovaBird Helper tourne-t-il déjà sur un PC du réseau ?", pairHaveYes: "Oui, il tourne", pairHaveNo: "Pas encore – guide", pairInstallH: "Installer le Helper", pairInstall: ["Cliquez sur « Télécharger le Helper » et lancez le fichier sur le PC qui est le plus souvent allumé – idéalement avec une carte graphique. Pas besoin de droits administrateur.", "Au premier démarrage, sa configuration s’ouvre dans le navigateur : créez un groupe ; il propose lui-même un modèle de langage adapté.", "Pour finir, cliquez là-bas sur « Démarrer le mode appairage » – puis continuez ici."], pairInstallOther: "Le Helper n’existe que pour Windows : installez-le sur un PC Windows du réseau – ce PC s’y connecte ensuite.", pairReady: "Le Helper tourne – passer à l’appairage", pairFindH: "Appairer avec le Helper", pairFindText: "Sur le PC du Helper, dans l’interface web sous « PC », cliquez sur « Démarrer le mode appairage » (dure 5 minutes). Puis cherchez ici.", pairFind: "Chercher un Helper sur le réseau", pairFinding: "Recherche sur le réseau …", pairNone: "Aucun Helper en mode appairage trouvé. Le mode appairage est-il lancé sur le Helper ? Alors cherchez à nouveau.", pairWith: "Appairer", pairSasText: "Comparez ce nombre avec celui du Helper. Seulement s’ils sont identiques : cliquez là-bas sur « Autoriser » et ici sur « Le nombre correspond ».", pairConfirm: "Le nombre correspond", pairCancel: "Annuler", pairStarting: "Connexion au Helper …", pairWait: "En attente de « Autoriser » sur le Helper …", pairConfirmNow: "Autorisé sur le Helper – veuillez confirmer que le nombre est identique.", pairErr: {"off": "Le Helper n’est pas (plus) en mode appairage.", "old": "Ce Helper est trop ancien – mettez-le à jour vers la version 0.5.7 ou plus récente.", "denied": "Refusé sur le Helper.", "expired": "Expiré – veuillez appairer à nouveau.", "net": "Le Helper ne répond pas. Tourne-t-il (version 0.5.7 ou plus récente) ?"}, pairAgain: "Chercher à nouveau", pairManual: "Saisir l’adresse et le code à la main", pairNotInstalled: "Helper pas encore installé ?", pairDone: "Appairé avec $1.", offerTitle: "L’utiliser tout de suite pour :", offerSearch: "Recherche par le sens", offerAi: "Assistant IA ($1)", offerApply: "Appliquer", helperUsing: "Utilisé pour : $1", helperUnused: "Pas encore utilisé – choisissez ci-dessous.", useSearchShort: "recherche par le sens", useAiShort: "assistant IA ($1)", helperMore: "Calendriers d’équipe, carnets d’adresses et plus",
      lt1: "moins d’une minute", about: "environ $1",
    },
    es: {
      titleUp: "Bienvenido a NovaBird 2.0", titleNew: "Bienvenido a NovaBird", titleOverview: "Configuración",
      leadWizard: "En unos minutos está todo configurado. Cada paso se puede omitir y hacer más tarde aquí, en «Inicio».",
      leadOverview: "Qué está configurado en este PC y qué falta todavía.",
      steps: { intro: "Novedades", moved: "Cambios de lugar", search: "Búsqueda por significado", helper: "NovaBird Helper", ai: "Asistente IA", done: "Listo" },
      back: "Atrás", next: "Siguiente", finish: "Listo", toOverview: "Resumen", restart: "Iniciar el asistente de nuevo", setUp: "Configurar", view: "Ver",
      pill: { done: "Hecho", open: "Pendiente", run: "En curso", none: "Opcional" },
      introUpH: "Novedades de la 2.0", introNewH: "Qué hace NovaBird",
      f: {
        semantic: ["Búsqueda por significado (beta)", "Encuentra correos por su sentido: «reunión de padres» también encuentra «tutoría de padres». La búsqueda por palabras sigue igual."],
        ai: ["Asistente IA", "Resumir, traducir, detectar citas y plazos, redactar respuestas, «¿Qué hay de nuevo?» y lectura en voz alta, con una IA en su propio PC o red."],
        helper: ["NovaBird Helper (opcional)", "Calcula la búsqueda y la IA en la tarjeta gráfica, para todos los PC de la familia o la oficina. Para Windows."],
        four: ["Cuatro complementos en vez de ocho", "Los diseños forman parte de la Extension; barra de búsqueda e índice son un solo complemento: NovaBird-Search."],
        tabs: ["Ajustes por tareas", "Ajustes → NovaBird se ordena por temas: Inicio, Apariencia, Búsqueda, IA, Helper y compartir, Herramientas, General."],
        look: ["Un Thunderbird más ordenado", "Lista de mensajes, panel de calendario, vista previa de adjuntos, diseños y ajustes más claros."],
      },
      movedH: "¿Qué ha cambiado de lugar?", movedLead: "Se han conservado todos los ajustes; solo ha cambiado su lugar. Está marcado lo que le afecta.",
      mine: "le afecta", show: "Mostrar",
      mv: {
        tabs: ["Una pestaña por complemento", "Por temas: Inicio · Apariencia · Búsqueda · IA · Helper y compartir · Herramientas · General"],
        ai: ["Resumen IA en la pestaña de la Extension", "Pestaña propia «Asistente IA»"],
        theme: ["Complementos de tema Sand, Cobalt, Springlight", "Apariencia → Colores y fuentes → Diseño"],
        search: ["NovaBird-Search y NovaBird-DB", "Una pestaña «Búsqueda» con las subpestañas Búsqueda e Índice"],
      },
      searchWhat: "La búsqueda por significado encuentra correos por lo que quieren decir y no por la palabra exacta. Para ello NovaBird calcula una vez una «huella» del significado de cada correo. La búsqueda por palabras siempre sigue disponible.",
      searchCost: "El modelo de lenguaje para la búsqueda se descarga una vez ($1). Mientras calcula, Thunderbird necesita unos $2 más de memoria; calcula cuando el PC no se está usando.",
      searchYes: "Configurar y medir", searchNo: "No, solo búsqueda por palabras", searchNoSet: "Solo está activada la búsqueda por palabras.", searchUndo: "Configurar de todos modos",
      searchMissing: "NovaBird-Search no está instalado; este paso no aplica.",
      dl: "Descargando el modelo de lenguaje … $1 de $2",
      waitIndex: "El índice de búsqueda se está creando. La medición empieza en cuanto esté listo; puede continuar y el resultado aparecerá luego aquí, en «Inicio».",
      measuring: "Midiendo la velocidad con $1 de sus correos más recientes …", measureErr: "No se pudo medir: $1", again: "Medir de nuevo", measure: "Medir la velocidad",
      statRate: "correos por segundo", statMails: "correos en total", statTime: "tiempo de cálculo (estimado)", statDone: "ya hecho",
      engine: { addon: "Calculado en el complemento (procesador, $1 núcleos).", helper: "Calculado en el NovaBird Helper.", server: "Calculado en su propio servidor." },
      timeNote: "Tiempo de cálculo puro: NovaBird solo calcula cuando el PC no se usa y Thunderbird sigue disponible. Los correos nuevos se añaden enseguida.",
      allDone: "Todos los correos ya tienen su huella.",
      recOk: "Perfecto: este PC puede solo.", recRemote: "Ya se ejecuta en la tarjeta gráfica o en su propio servidor.",
      recGpu: "A partir de $1 compensa la tarjeta gráfica: con el NovaBird Helper suele estar listo en una fracción del tiempo.",
      recGpuOther: "A partir de $1 compensa un servidor propio con chip gráfico (p. ej. Ollama en un Mac): Búsqueda → Búsqueda por significado → ¿Dónde calcular?",
      recGpuMac: "A partir de $1 compensa el chip gráfico: en un Mac, Ollama calcula la búsqueda – Búsqueda → Búsqueda por significado → «Ollama en este Mac».",
      qMulti: "¿Usan NovaBird en varios PC o en un portátil?", qOn: "¿Uno de ellos está encendido casi siempre?", yes: "Sí", no: "No",
      recMultiOn: "Entonces compensa el NovaBird Helper en el PC que suele estar encendido: calcula para todos, los demás PC y portátiles reciben los resultados y ahorran tiempo y batería.",
      recMultiOff: "Entonces cada PC calcula por su cuenta. Con el Helper los resultados se pueden sincronizar mediante una carpeta compartida, así cada correo se calcula una sola vez.",
      helperRec: "Recomendado para usted.", whyTime: "La búsqueda por significado tardaría unos $1 en este PC.", whyMulti: "Usan varios PC y uno suele estar encendido.",
      helperWhatH: "¿Qué hace el Helper?",
      helperWhat: [
        "Calcula la búsqueda por significado en la tarjeta gráfica, normalmente mucho más rápido que el procesador.",
        "Ofrece un modelo de lenguaje al asistente IA y lee correos en voz alta.",
        "Calcula para todos los PC de la red; los resultados se comparten cifrados, así cada correo se calcula una sola vez.",
        "No guarda textos de correos, solo resultados cifrados. Se instala sin derechos de administrador; elige él mismo la tarjeta gráfica y un modelo adecuado.",
      ],
      helperHowH: "Cómo se hace",
      helperHow: [
        "Descargar el Helper e instalarlo en el PC que suele estar encendido, idealmente uno con tarjeta gráfica.",
        "Su interfaz web muestra la dirección y el código de emparejamiento en «Conexión».",
        "Introducir ambos en la pestaña «NovaBird Helper» y pulsar «Conectar». Lo que detectó aparece luego aquí.",
      ],
      download: "Descargar el Helper", openHelperTab: "Abrir la pestaña «NovaBird Helper»",
      helperOk: "Conectado a $1", helperOkSub: "Dispositivo: $1 · Modelo de lenguaje: $2", noModel: "ninguno elegido",
      helperFail: "Configurado, pero ahora no accesible: $1",
      helperOther: "El Helper solo existe para Windows. Sin él, la búsqueda calcula en el complemento; para la IA y una búsqueda más rápida sirve un servidor propio como Ollama (en un Mac usa el chip gráfico). Aun así se puede conectar un Helper en un PC con Windows de la red.",
      helperOptional: "Opcional: todo funciona sin el Helper; la búsqueda calcula entonces en el procesador y la IA necesita su propio servidor.",
      aiWhat: "El asistente IA resume correos, traduce, detecta citas y plazos, ayuda a redactar y prepara «¿Qué hay de nuevo?». Los textos de los correos solo van a la IA configurada aquí.",
      aiReady: "Configurado: $1", aiOff: "Configurado, pero desactivado (pestaña «Asistente IA»).", aiViaHelper: "$1 en el NovaBird Helper", aiViaOwn: "$1 en $2",
      aiUseHelper: "Usar la IA del Helper ($1)", aiHelperReady: "El Helper conectado tiene un modelo de lenguaje: $1.",
      aiHelperNoModel: "El Helper está conectado pero aún no tiene modelo de lenguaje. Elija uno en su interfaz web, en «Modelo de lenguaje»; él propone uno adecuado a la tarjeta gráfica.",
      aiOllama: "Ollama encontrado en este PC (modelos: $1). Elija un modelo en la pestaña «Asistente IA».",
      aiNone: "No se encontró ninguna IA. Opciones: el NovaBird Helper (elegir un modelo en su interfaz web) o su propio Ollama o un servidor compatible con OpenAI.",
      openAiTab: "Abrir la pestaña «Asistente IA»", featH: "Funciones",
      feat: { summary: "Resumen", translate: "Traducir", events: "Citas y tareas", deadlines: "Plazos", overview: "¿Qué hay de nuevo?", speech: "Lectura en voz alta (solo con Helper)", compose: "Redactar", phish: "Control antiphishing (para NovaBird Protección antiphishing, cada correo nuevo)" },
      doneH: "Listo", doneLead: "Así está configurado NovaBird ahora. Lo pendiente se puede hacer en cualquier momento aquí, en «Inicio».",
      ovIntroUp: "Qué hay de nuevo y dónde están ahora los ajustes.", ovIntroNew: "Qué hace NovaBird.",
      sOff: "Desactivada: solo búsqueda por palabras.", sMissing: "NovaBird-Search no está instalado.", sOpen: "Aún no configurada.", sDl: "Descargando el modelo ($1 %).",
      sWait: "Esperando al índice de búsqueda.", sRun: "$1 de $2 correos ($3 %)", sEta: " · faltan unos $1", sDone: "Listo: $1 correos.", sErr: "Error: $1",
      hOk: "Conectado: $1", hOpen: "Sin conectar.", hRec: "Sin conectar: recomendado para usted.", hOther: "Solo Windows: aquí no hace falta.",
      aOpen: "Aún no configurado.",
      lookTitle: "Apariencia", lookLead: "Así se ve la lista de mensajes. Cada elección se aplica al momento en la ventana principal: basta con probar.", lookStyleH: "Estilo", styles: {"default": ["Estándar de Betterbird", "Sin cambios: remitente, asunto y fecha en dos o tres líneas."], "soft": ["Suave", "Tarjetas redondeadas con avatar y línea de vista previa."], "clear": ["Claro", "Una fila plana por mensaje, densa y clara."], "thread": ["Hilo", "Línea de tiempo: fecha a la izquierda, tarjetas con vista previa."]}, lookDenH: "Densidad", dens: {"airy": ["Amplia", "Avatar, vista previa, espacios generosos."], "normal": ["Normal", "Dos líneas, un 40 % más de mensajes visibles."], "compact": ["Compacta", "Una fila por mensaje como una tabla."]}, lookDenNote: "La densidad vale para Suave, Claro e Hilo, no para el estándar de Betterbird.", lookThemeH: "Diseño", themes: {"": ["Thunderbird", "Colores del tema del administrador de complementos."], "sand": ["Sand", "Tranquilo, grises cálidos, azul solo como acento."], "cobalt": ["Cobalt", "Compacto, azul intenso, mucho contraste."], "springlight": ["Springlight", "Claro y neutro con azul fresco, grafito en modo oscuro."]}, lookMore: "Más ajustes de apariencia", lookNow: "Estilo: $1 · Diseño: $2", aiPathH: "¿Dónde debe calcular la IA?", paths: {"helper": ["NovaBird Helper", "En un PC con tarjeta gráfica, para todos los PC de casa o de la oficina (Windows)."], "ollama": ["Ollama en este PC", "Programa gratuito, calcula aquí en este equipo."], "own": ["Servidor propio", "Ollama en otro PC o un servicio compatible con OpenAI."], "none": ["Sin IA", "Todo lo demás de NovaBird funciona también sin ella."]}, aiHelperNotConn: "Aún no hay ningún NovaBird Helper conectado. Conéctelo primero (dirección y código de emparejamiento en su interfaz web, «Conexión») y luego siga aquí.", aiHelperConnect: "Conectar el Helper", aiOllamaModels: "Ollama está en marcha en este PC. ¿Qué modelo de lenguaje?", aiOllamaNoModel: "Ollama está en marcha pero aún no tiene modelo. Recomendado: escribir «ollama pull gemma3:12b» en el símbolo del sistema y luego «Buscar de nuevo».", aiOllamaMissing: "No se encontró Ollama en este PC. Tras instalarlo, pulse «Buscar de nuevo».", aiOllamaGet: "Descargar Ollama", aiRescan: "Buscar de nuevo", aiUse: "Usar", aiTesting: "Comprobando la conexión …", aiTestOk: "Configurado: $1 responde.", aiTestFail: "No funcionó: $1", aiOwnType: "Tipo", aiOwnUrl: "Dirección", aiOwnKey: "Clave API (opcional)", aiOwnModel: "Modelo de lenguaje", aiOwnLoad: "Cargar modelos", aiOwnHint: "Ejemplos: http://192.168.1.20:11434 (Ollama en otro PC) o https://servidor/v1 (compatible con OpenAI). Los textos de los correos solo van a esta dirección.", aiNoneSet: "La IA queda desactivada. Se puede configurar en cualquier momento aquí en «Inicio» o en «IA».", aiOther: "Elegir otra vía", aiErr: {"permission": "Thunderbird no permitió el acceso a esta dirección.", "url": "La dirección no es válida.", "nomodel": "El Helper aún no tiene modelo de lenguaje.", "model": "Ese modelo de lenguaje no existe allí.", "nomodels": "Allí no hay ningún modelo de lenguaje."},
      searchWhereH: "¿Dónde debe calcular la búsqueda por significado?", recommended: "recomendado", where: {"helper": ["NovaBird Helper", "En un PC con tarjeta gráfica: suele ser mucho más rápido y calcula para todos los PC de casa o de la oficina. El Helper funciona en Windows."], "here": ["En este PC", "Sin programa adicional: calcula en el complemento con el procesador cuando el PC no se usa."], "none": ["Solo búsqueda por palabras", "Sin búsqueda por significado: la búsqueda por palabras sigue encontrando todo con las palabras exactas."]}, searchHelperOn: "La búsqueda por significado calcula en el NovaBird Helper ($1).", searchHelperUse: "Calcular con este Helper", searchHelperConn: "Conectado al Helper $1.", searchHelperChecking: "Comprobando el Helper con textos de prueba …", searchHelperFail: "El Helper no calcula la búsqueda ahora mismo: $1", searchToHere: "Calcular en este PC", searchToHelper: "Calcular con el Helper", searchErr: {"permission": "Thunderbird no permitió el acceso al Helper.", "url": "La dirección del Helper no es válida.", "probe": "No superó los textos de prueba."}, pairHaveH: "¿Ya funciona el NovaBird Helper en un PC de la red?", pairHaveYes: "Sí, funciona", pairHaveNo: "Todavía no – guía", pairInstallH: "Instalar el Helper", pairInstall: ["Pulse «Descargar el Helper» e inicie el archivo en el PC que suele estar encendido, idealmente uno con tarjeta gráfica. No hacen falta derechos de administrador.", "Al iniciarse por primera vez se abre su configuración en el navegador: cree un grupo; él mismo propone un modelo de lenguaje adecuado.", "Para terminar, pulse allí «Iniciar modo de emparejamiento» y siga aquí."], pairInstallOther: "El Helper solo existe para Windows: instálelo en un PC con Windows de la red; este PC se conecta luego a él.", pairReady: "El Helper funciona – ir al emparejamiento", pairFindH: "Emparejar con el Helper", pairFindText: "En el PC del Helper, en la interfaz web, en «PC», pulse «Iniciar modo de emparejamiento» (dura 5 minutos). Luego busque aquí.", pairFind: "Buscar un Helper en la red", pairFinding: "Buscando en la red …", pairNone: "No se encontró ningún Helper en modo de emparejamiento. ¿Está activo el modo de emparejamiento en el Helper? Entonces busque de nuevo.", pairWith: "Emparejar", pairSasText: "Compare este número con el del Helper. Solo si coinciden: pulse allí «Permitir» y aquí «El número coincide».", pairConfirm: "El número coincide", pairCancel: "Cancelar", pairStarting: "Conectando con el Helper …", pairWait: "Esperando «Permitir» en el Helper …", pairConfirmNow: "Permitido en el Helper: confirme que el número es el mismo.", pairErr: {"off": "El Helper no está (o ya no está) en modo de emparejamiento.", "old": "Este Helper es demasiado antiguo: actualícelo a la versión 0.5.7 o posterior.", "denied": "Rechazado en el Helper.", "expired": "Caducado: vuelva a emparejar.", "net": "El Helper no responde. ¿Está en marcha (versión 0.5.7 o posterior)?"}, pairAgain: "Buscar de nuevo", pairManual: "Introducir dirección y código a mano", pairNotInstalled: "¿Aún no ha instalado el Helper?", pairDone: "Emparejado con $1.", offerTitle: "Usarlo ya para:", offerSearch: "Búsqueda por significado", offerAi: "Asistente IA ($1)", offerApply: "Aplicar", helperUsing: "Se usa para: $1", helperUnused: "Aún no se usa para nada: elija abajo.", useSearchShort: "búsqueda por significado", useAiShort: "asistente IA ($1)", helperMore: "Calendarios de equipo, libretas de direcciones y más",
      lt1: "menos de un minuto", about: "unos $1",
    },
  };
  const lang = (messenger.i18n.getUILanguage() || "en").slice(0, 2).toLowerCase();
  const t = T[lang] || T.en;
  t.steps = { ...t.steps, look: t.lookTitle };
  const fill = (s, ...a) => a.reduce((x, v, i) => x.replace("$" + (i + 1), v), s);
  const $ = id => document.getElementById(id);
  const num = (n, digits = 0) => new Intl.NumberFormat(lang, { maximumFractionDigits: digits }).format(n);
  const unit = (n, u, digits = 0) => new Intl.NumberFormat(lang, { style: "unit", unit: u, unitDisplay: u === "megabyte" || u === "gigabyte" ? "short" : "long", maximumFractionDigits: digits }).format(n);
  const mb = bytes => unit(Math.round(bytes / 1e6), "megabyte");
  function duration(minutes) {
    if (minutes < 1) return t.lt1;
    if (minutes < 90) return fill(t.about, unit(Math.round(minutes), "minute"));
    if (minutes < 48 * 60) return fill(t.about, unit(Math.round(minutes / 30) / 2, "hour", 1));
    return fill(t.about, unit(Math.round(minutes / 60 / 24), "day"));
  }

  // Kleines DOM-Werkzeug: h("p", {className: "x"}, "Text", kind, …); null/false-Kinder fallen weg
  function h(tag, props, ...kids) {
    const e = Object.assign(document.createElement(tag), props || {});
    e.append(...kids.flat().filter(k => k !== null && k !== undefined && k !== false));
    return e;
  }
  const btn = (text, onclick, primary = false) => h("button", { type: "button", textContent: text, className: primary ? "primary" : "", onclick });
  const row = (...kids) => h("div", { className: "row" }, ...kids);
  const note = (kind, ...kids) => h("div", { className: "note " + kind }, h("span", { className: "sym", textContent: kind === "ok" ? "✓" : kind === "warn" ? "!" : "i", ariaHidden: "true" }), h("div", null, ...kids.map(k => (typeof k === "string" ? h("p", { textContent: k }) : k))));
  const bar = frac => h("div", { className: "progress" }, h("div", { style: `width: ${Math.max(0, Math.min(100, frac * 100)).toFixed(1)}%` }));
  const spinner = () => h("span", { className: "spin", ariaHidden: "true" });
  // im Hub eingebettet fehlt das Experiment settingsRedesign: dann über den Hintergrund (background.js „nb:openHub“)
  const openHub = key => (messenger.settingsRedesign?.openHub ? messenger.settingsRedesign.openHub(key) : messenger.runtime.sendMessage({ type: "nb:openHub", key })).catch(() => {});

  // Symbole (24×24, Strich)
  const ICONS = {
    semantic: ["M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14z", "M20 20l-4-4", "M8.5 11h5"],
    ai: ["M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z", "M18.5 15l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"],
    helper: ["M7 7h10v10H7z", "M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"],
    four: ["M4 4h7v7H4z", "M13 4h7v7h-7z", "M4 13h7v7H4z", "M13 13h7v7h-7z"],
    tabs: ["M4 6h16", "M4 12h16", "M4 18h10"],
    look: ["M3 5h18v14H3z", "M3 9h18", "M9 9v10"],
    moved: ["M4 12h14", "M13 7l5 5-5 5"],
  };
  function icon(name) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    for (const d of ICONS[name] || []) {
      const p = document.createElementNS(NS, "path");
      p.setAttribute("d", d);
      svg.append(p);
    }
    return h("span", { className: "icon", ariaHidden: "true" }, svg);
  }
  const STEP_ICON = { intro: "four", moved: "moved", look: "look", search: "semantic", helper: "helper", ai: "ai" };
  const OLLAMA_URL = "https://ollama.com/download";
  const STYLES = ["default", "soft", "clear", "thread"];
  const DENSITIES = ["airy", "normal", "compact"];
  const THEMES = ["", "sand", "cobalt", "springlight"];
  // Farbmuster der Designs (Leiste, Liste, Akzent) – nur für die Vorschau im Assistenten
  const SWATCH = { "": ["#f0f0f4", "#ffffff", "#0060df"], sand: ["#e3e1dd", "#f9f6f2", "#3a6ea5"], cobalt: ["#dde3ee", "#f5f7fb", "#2559b8"], springlight: ["#eef0f2", "#ffffff", "#419bf9"] };

  // ---- Zustand --------------------------------------------------------------------------------------------------------
  let setup = null; // storage.local „setup“
  let search = null; // Antwort von NovaBird-Search auf setup:state; null = nicht installiert
  let conn = null; // Verbindung zum Helper (storage.local „helperConn“)
  let info = null; // Antwort des Helpers auf „hello“
  let helperErr = null;
  let ai = null; // KI-Einstellungen
  let ollama = null; // Modelle eines Ollama auf diesem PC (nur wenn die KI noch nicht eingerichtet ist)
  let platform = "win";
  let uiTheme = "";
  let folderTotal = null; // Mails laut Thunderbird (ohne Papierkorb und Spam), solange der Suchindex noch nicht zählt
  let measuring = false;
  let measureErr = null;
  let current = null; // Schritt im Assistenten; null = Übersicht
  let look = null; // Stil, Dichte, Design der Nachrichtenliste (wie Reiter „Nachrichtenliste“ / „Farben und Schrift“)
  let aiPath = null; // im KI-Schritt gewählter Weg: helper | ollama | own (nur auf dieser Seite, bis er eingerichtet ist)
  let aiMsg = null; // { kind, text } Ergebnis des letzten Einrichtens
  let aiBusy = false;
  const own = { aiType: "ollama", aiUrl: "", aiKey: "", aiModel: "", models: [] }; // Formular „Eigener Server“
  // Kopplung mit dem Helper direkt im Assistenten (Suche, Helper, KI). Liegt außerhalb der Ansicht, weil die Seite oft neu
  // gezeichnet wird (Fortschritt der Suche, Änderungen aus anderen Reitern). stage: ask | install | find | sas | allowed
  const pairing = { stage: "ask", found: null, finding: false, sas: "", confirmed: false, run: 0, msg: null, busy: false };
  let helperUse = null; // { kind, text } Ergebnis „Suche/KI über den Helper“
  let helperBusy = false;

  const save = () => messenger.storage.local.set({ setup });
  const steps = () => ["intro", setup.mode === "upgrade" ? "moved" : null, "look", "search", "helper", "ai", "done"].filter(Boolean);
  const STEP_KEYS = ["intro", "moved", "look", "search", "helper", "ai", "done"];
  async function loadLook() {
    look = await messenger.storage.local.get({ listStyle: NBX_DEFAULTS.listStyle, listDensity: NBX_DEFAULTS.listDensity, uiTheme: "" });
  }
  // Ollama auf diesem PC: Liste der Modelle, [] = läuft ohne Modell, null = nicht gefunden
  async function scanOllama() {
    ollama = await nbAI.listModels({ ...nbAI.DEFAULTS, aiType: "ollama", aiUrl: nbAI.DEFAULTS.aiUrl }).catch(() => null);
  }

  async function loadSearch() {
    try {
      search = (await messenger.runtime.sendMessage(SEARCH_ID, { type: "setup:state" })) || null;
    } catch {
      search = null;
    }
  }
  async function loadHelper() {
    const { helperConn } = await messenger.storage.local.get({ helperConn: null });
    conn = helperConn?.url ? helperConn : null;
    info = null;
    helperErr = null;
    if (!conn) return;
    try {
      info = await nbAI.helperHello(conn.url, conn.code, conn.label);
    } catch (e) {
      helperErr = String(e?.message || e);
    }
  }
  const aiReady = () => Boolean(ai.aiUrl && (ai.aiModel || ai.aiType === "nbhelper") && (ai.aiType !== "nbhelper" || ai.aiKey));
  async function loadAi() {
    ai = await messenger.storage.local.get(nbAI.DEFAULTS);
    ollama = null;
    if (!aiReady()) {
      ollama = await nbAI.listModels({ ...nbAI.DEFAULTS, aiType: "ollama", aiUrl: ai.aiType === "ollama" && ai.aiUrl ? ai.aiUrl : nbAI.DEFAULTS.aiUrl }).catch(() => null);
    }
  }
  async function countFolders() {
    let n = 0;
    const walk = async folders => {
      for (const f of folders || []) {
        const use = f.specialUse || [];
        if (!use.includes("trash") && !use.includes("junk") && f.type !== "trash" && f.type !== "junk") {
          n += (await messenger.folders.getFolderInfo(f).catch(() => null))?.totalMessageCount || 0;
        }
        await walk(f.subFolders);
      }
    };
    for (const a of await messenger.accounts.list(true)) await walk(a.folders);
    return n;
  }

  // ---- Schätzung und Empfehlung ---------------------------------------------------------------------------------------
  const totalMails = () => Math.max(search?.done || 0, search?.wordIndex && search.total ? search.total : folderTotal || 0);
  function minutesLeft() {
    const rate = setup.measure?.rate;
    if (!rate || !search) return null;
    return Math.max(0, totalMails() - (search.done || 0)) / rate / 60;
  }
  const needsGpu = () => setup.measure?.rate && setup.measure.engine === "addon" && minutesLeft() >= GPU_MINUTES;
  const multiOn = () => setup.answers.multi === "yes" && setup.answers.alwaysOn === "yes";
  const helperReasons = () => [needsGpu() ? fill(t.whyTime, duration(minutesLeft())) : null, multiOn() ? t.whyMulti : null].filter(Boolean);

  // Stand je Bereich: pill done | open | run | none, Text, Fortschritt (0..1)
  function status(key) {
    if (key === "intro" || key === "moved") {
      return { pill: setup.steps.intro || setup.steps.moved ? "done" : "open", text: setup.mode === "upgrade" ? t.ovIntroUp : t.ovIntroNew };
    }
    if (key === "search") {
      const s = search;
      if (!s) return { pill: "none", text: t.sMissing };
      if (!s.enabled) return setup.answers.semantic === "no" ? { pill: "none", text: t.sOff } : { pill: "open", text: t.sOpen };
      if (s.phase === "downloading") {
        const d = s.download || {};
        return { pill: "run", text: fill(t.sDl, num(d.total ? (100 * d.done) / d.total : 0)), frac: d.total ? d.done / d.total : 0 };
      }
      if (s.phase === "waiting-index" || !s.wordIndex) return { pill: "run", text: t.sWait };
      if (s.phase === "error" && s.error) return { pill: "open", text: fill(t.sErr, s.error) };
      const total = totalMails();
      const frac = total ? Math.min(1, s.done / total) : 0;
      if (s.phase === "done" || (total && s.done >= total)) return { pill: "done", text: fill(t.sDone, num(s.done)), frac: 1 };
      const left = minutesLeft();
      return { pill: "run", text: fill(t.sRun, num(s.done), num(total), num(frac * 100)) + (left !== null ? fill(t.sEta, duration(left)) : ""), frac };
    }
    if (key === "helper") {
      if (info) return { pill: "done", text: fill(t.hOk, info.deviceName || info.device || conn.label || new URL(conn.url).hostname) };
      if (conn && helperErr) return { pill: "open", text: fill(t.helperFail, helperErr) };
      if (helperReasons().length) return { pill: "open", text: t.hRec };
      return { pill: "none", text: platform === "win" ? t.hOpen : t.hOther };
    }
    if (key === "ai") {
      if (aiReady()) return { pill: ai.aiEnabled ? "done" : "open", text: ai.aiEnabled ? aiLabel() : t.aiOff };
      if (setup.answers.ai === "no") return { pill: "none", text: t.aiNoneSet };
      return { pill: "open", text: t.aOpen };
    }
    if (key === "look") {
      const style = (t.styles[look.listStyle] || t.styles.default)[0];
      const theme = (t.themes[THEMES.includes(look.uiTheme) ? look.uiTheme : ""] || t.themes[""])[0];
      return { pill: setup.steps.look ? "done" : "none", text: fill(t.lookNow, style, theme) };
    }
    return { pill: "none", text: "" };
  }
  const aiLabel = () =>
    ai.aiType === "nbhelper"
      ? fill(t.aiViaHelper, (info?.chatModel || "").replace(/^ollama:/, "") || "–")
      : fill(t.aiViaOwn, ai.aiModel, (() => { try { return new URL(ai.aiUrl).host; } catch { return ai.aiUrl; } })());

  // ---- Schritte ---------------------------------------------------------------------------------------------------------
  function featureCard(key) {
    const [title, text] = t.f[key];
    const ic = { semantic: "semantic", ai: "ai", helper: "helper", four: "four", tabs: "tabs", look: "look" }[key];
    return h("div", { className: "feature" }, icon(ic), h("div", null, h("h3", { textContent: title }), h("p", { textContent: text })));
  }
  function introView() {
    const keys = setup.mode === "upgrade" ? ["semantic", "ai", "helper", "four", "tabs"] : ["semantic", "ai", "helper", "look"];
    return [h("h2", { textContent: setup.mode === "upgrade" ? t.introUpH : t.introNewH }), h("div", { className: "features" }, keys.map(featureCard))];
  }

  function movedView() {
    const rows = [
      { k: "ai", hub: "ai", mine: Boolean(ai.aiEnabled || ai.aiModel) },
      { k: "theme", hub: "colors", mine: ["sand", "cobalt", "springlight"].includes(uiTheme) },
      { k: "search", hub: search ? "db" : null, mine: Boolean(search?.migrated) },
      { k: "tabs", hub: "extension", mine: false },
    ].sort((a, b) => Number(b.mine) - Number(a.mine));
    return [
      h("h2", { textContent: t.movedH }),
      h("p", { className: "muted", textContent: t.movedLead }),
      h("div", { className: "card" }, h("table", { className: "moves" }, h("tbody", null, rows.map(r =>
        h("tr", null,
          h("td", { className: "was", textContent: t.mv[r.k][0] }),
          h("td", { className: "arrow", textContent: "→" }),
          h("td", null, t.mv[r.k][1], r.mine ? h("span", { className: "tag", textContent: t.mine }) : null),
          h("td", { className: "go" }, r.hub ? btn(t.show, () => openHub(r.hub)) : null)))))),
    ];
  }

  // ---- Schritt „Bedeutungssuche“: erst wo gerechnet wird (Helper empfohlen, dieser PC, nur Wortsuche), dann gleich hier einrichten –
  // beim Helper mit Anleitung und Kopplung, ohne den Reiter zu wechseln
  const helperName = () => (conn ? new URL(conn.url).hostname : "");
  const searchPath = () => (setup.answers.semantic === "no" ? "none" : setup.answers.semanticPath || null);
  function wherePicks() {
    const sel = search?.enabled ? (search.netHelper ? "helper" : "here") : searchPath();
    return h("div", { className: "picks wide" }, ["helper", "here", "none"].map(k =>
      pick(sel === k, k === "helper" ? [t.where[k][0], h("span", { className: "tag", textContent: t.recommended })] : t.where[k][0], t.where[k][1], () => chooseWhere(k))));
  }
  async function chooseWhere(k) {
    helperUse = null;
    setup.answers.semantic = k === "none" ? "no" : "yes";
    setup.answers.semanticPath = k === "none" ? null : k;
    await save();
    refresh();
    if (k === "helper" && info) await useHelperSearch(); // schon verbunden: ein Klick genügt
  }

  function searchBody() {
    const s = search;
    if (!s) return [note("info", t.searchMissing)];
    const out = [h("p", { textContent: t.searchWhat })];
    if (!s.enabled) {
      out.push(h("h3", { textContent: t.searchWhereH }), wherePicks());
      const path = searchPath();
      if (path === "none") {
        out.push(note("info", t.searchNoSet));
      } else if (path === "here") {
        out.push(h("p", { className: "muted", textContent: fill(t.searchCost, mb(s.bytes), unit(s.ramMB / 1024, "gigabyte", 1)) }));
        out.push(row(btn(t.searchYes, enableSearch, true)));
      } else if (path === "helper") {
        out.push(...helperSearchPart());
      }
      return out;
    }
    if (s.netHelper) {
      const st = status("search");
      if (helperBusy) out.push(h("p", null, spinner(), t.searchHelperChecking));
      else if (helperUse?.kind === "warn") out.push(note("warn", helperUse.text));
      else out.push(note("ok", fill(t.searchHelperOn, helperName())));
      out.push(h("p", { className: "muted small", textContent: st.text }), st.pill === "run" && st.frac !== undefined ? bar(st.frac) : null);
      out.push(row(btn(t.searchToHere, switchToHere)));
      return out.filter(Boolean);
    }
    if (s.phase === "downloading") {
      const d = s.download || {};
      out.push(h("p", null, spinner(), fill(t.dl, mb(d.done || 0), mb(d.total || s.bytes))), bar(d.total ? d.done / d.total : 0));
    } else if (s.phase === "waiting-index" || !s.wordIndex) {
      out.push(note("info", t.waitIndex));
    } else if (measuring) {
      out.push(h("p", null, spinner(), fill(t.measuring, num(MEASURE_MAILS))));
    } else {
      if (measureErr) out.push(note("warn", fill(t.measureErr, measureErr)));
      if (setup.measure) {
        out.push(...resultView());
      } else {
        // schon vorher eingeschaltet (oder Messen ging nicht): Stand zeigen, Messen auf Knopfdruck
        const st = status("search");
        out.push(note(st.pill === "done" ? "ok" : "info", st.text), st.pill === "run" && st.frac !== undefined ? bar(st.frac) : null, st.pill === "done" ? null : row(btn(t.measure, runMeasure, true)));
      }
    }
    // rechnet auf diesem PC: jederzeit auf den Helper umstellen (dann hier mit Anleitung und Kopplung)
    if (searchPath() === "helper") out.push(h("h3", { textContent: t.where.helper[0] }), ...helperSearchPart());
    else out.push(row(btn(t.searchToHelper, () => chooseWhere("helper"))));
    return out.filter(Boolean);
  }

  // Helper gewählt: verbunden → ein Klick; sonst Anleitung und Kopplung (danach rechnet die Suche gleich im Helper)
  function helperSearchPart() {
    const out = [];
    if (info) {
      out.push(note("info", fill(t.searchHelperConn, helperName())));
      if (helperBusy) out.push(h("p", null, spinner(), t.searchHelperChecking));
      else out.push(row(btn(t.searchHelperUse, useHelperSearch, true)));
    } else {
      if (conn && helperErr) out.push(note("warn", fill(t.helperFail, helperErr)));
      out.push(...pairPanel("search"));
    }
    if (helperUse && !helperBusy) {
      out.push(note(helperUse.kind, helperUse.text));
      if (helperUse.kind === "warn") out.push(row(btn(t.searchToHere, () => chooseWhere("here"))));
    }
    return out;
  }

  // Suche über den verbundenen Helper: Zugriff für NovaBird-Search erteilen, umstellen; NovaBird-Search prüft ihn mit Probetexten
  async function useHelperSearch() {
    if (!conn) return;
    helperBusy = true;
    helperUse = null;
    refresh();
    try {
      await nbPairing.exp("grantSearchOrigin", conn.url).catch(() => {});
      const res = await messenger.runtime.sendMessage(SEARCH_ID, { type: "helper:useForSearch", use: true, url: conn.url, code: conn.code, label: conn.label || "" });
      if (res?.error) throw new Error(res.error);
      setup.answers.semantic = "yes";
      setup.answers.semanticPath = "helper";
      await save();
      helperUse = { kind: "ok", text: fill(t.searchHelperOn, helperName()) };
    } catch (e) {
      const m = String(e?.message || e);
      helperUse = { kind: "warn", text: fill(t.searchHelperFail, t.searchErr[m] || m) };
    }
    helperBusy = false;
    await loadSearch();
    refresh();
  }
  // Doch auf diesem PC: Helper für die Suche abwählen und lokal einschalten (lädt das Sprachmodell, falls es fehlt)
  async function switchToHere() {
    helperUse = null;
    await messenger.runtime.sendMessage(SEARCH_ID, { type: "helper:useForSearch", use: false }).catch(() => {});
    setup.answers.semanticPath = "here";
    await enableSearch();
  }

  // ---- Kopplung mit dem Helper (Suche, Helper, KI): läuft er schon? sonst Anleitung; dann im Netz suchen, Zahl vergleichen ---
  const linkBtn = (text, onclick) => h("button", { type: "button", className: "link", textContent: text, onclick });
  function setPair(patch) {
    Object.assign(pairing, patch);
    refresh();
  }
  function pairPanel(intent) {
    pairing.intent = intent;
    const out = [];
    const st = pairing.stage;
    if (st === "ask") {
      out.push(h("h3", { textContent: t.pairHaveH }), row(btn(t.pairHaveYes, () => setPair({ stage: "find", msg: null }), true), btn(t.pairHaveNo, () => setPair({ stage: "install", msg: null }))));
    } else if (st === "install") {
      out.push(h("h3", { textContent: t.pairInstallH }));
      if (platform !== "win") out.push(note("info", t.pairInstallOther));
      out.push(h("ol", { className: "how" }, t.pairInstall.map(x => h("li", { textContent: x }))));
      out.push(row(btn(t.download, () => messenger.windows.openDefaultBrowser(HELPER_URL)), btn(t.pairReady, () => setPair({ stage: "find", msg: null }), true)));
    } else if (st === "find") {
      out.push(h("h3", { textContent: t.pairFindH }), h("p", { textContent: t.pairFindText }));
      if (pairing.finding) {
        out.push(h("p", null, spinner(), t.pairFinding));
      } else {
        const found = pairing.found || [];
        if (found.length) {
          out.push(h("ul", { className: "found" }, found.map(f => h("li", null,
            h("span", { textContent: `${f.name || f.address} (${f.address}:${f.port}${f.version ? " · Helper " + f.version : ""})` }),
            btn(t.pairWith, () => startPair(f.url), true)))));
        } else if (pairing.found) {
          out.push(note("warn", t.pairNone));
        }
        out.push(row(btn(pairing.found ? t.pairAgain : t.pairFind, findHelpers, !found.length)));
      }
      out.push(h("p", { className: "small" }, linkBtn(t.pairNotInstalled, () => setPair({ stage: "install", msg: null })), " · ", linkBtn(t.pairManual, () => openHub("helper"))));
    } else {
      out.push(h("h3", { textContent: t.pairFindH }), h("p", { textContent: t.pairSasText }), h("div", { className: "sas", textContent: pairing.sas || "··· ···" }));
      out.push(h("p", null, spinner(), !pairing.sas ? t.pairStarting : st === "allowed" && !pairing.confirmed ? t.pairConfirmNow : t.pairWait));
      const ok = btn(t.pairConfirm, () => setPair({ confirmed: true }), true);
      ok.disabled = pairing.confirmed || !pairing.sas;
      out.push(row(ok, btn(t.pairCancel, cancelPair)));
    }
    if (pairing.msg) out.push(note(pairing.msg.kind, pairing.msg.text));
    return out;
  }
  async function findHelpers() {
    setPair({ finding: true, msg: null });
    const found = await nbPairing.discover(1500).catch(() => []);
    setPair({ finding: false, found });
  }
  function cancelPair() {
    pairing.run++;
    setPair({ stage: "find", sas: "", confirmed: false });
  }
  // Koppeln; nach „Zahl stimmt“ und „Zulassen“ am Helper übernehmen und gleich für das nutzen, wofür gekoppelt wurde
  async function startPair(url) {
    const run = ++pairing.run;
    const intent = pairing.intent;
    setPair({ stage: "sas", sas: "", confirmed: false, msg: null });
    try {
      const res = await nbPairing.pair(url, {
        onSas: sas => run === pairing.run && setPair({ sas }),
        onAllowed: () => run === pairing.run && setPair({ stage: "allowed" }),
        confirmed: () => pairing.confirmed,
        cancelled: () => run !== pairing.run,
      });
      if (run !== pairing.run || res.error === "cancel") return;
      if (res.error) {
        setPair({ stage: "find", found: null, sas: "", msg: { kind: "warn", text: t.pairErr[res.error] || res.error } });
        return;
      }
      await nbPairing.adopt(url, res.code, "");
      await loadHelper();
      Object.assign(pairing, { stage: "ask", found: null, sas: "", confirmed: false, msg: null });
      helperUse = info ? { kind: "ok", text: fill(t.pairDone, helperName()) } : { kind: "warn", text: fill(t.helperFail, helperErr || "?") };
      if (info && intent === "search") {
        await useHelperSearch();
      } else if (info && intent === "ai" && info.chatModel) {
        await useHelperAi();
        aiMsg = { kind: "ok", text: fill(t.aiTestOk, info.chatModel.replace(/^ollama:/, "")) };
        aiPath = null;
      }
      await loadAi();
      refresh();
    } catch (e) {
      if (run !== pairing.run) return;
      const m = String(e?.message || e);
      setPair({ stage: "find", found: null, sas: "", msg: { kind: "warn", text: /NetworkError|Failed to fetch|NS_ERROR/i.test(m) ? t.pairErr.net : m } });
    }
  }
  // KI über den verbundenen Helper (wie das Häkchen im Reiter „Helper & Teilen“)
  async function useHelperAi() {
    if (!conn) return;
    await messenger.storage.local.set({ aiEnabled: true, aiType: "nbhelper", aiUrl: conn.url, aiKey: conn.code });
    setup.answers.ai = "yes";
    await save();
    await loadAi();
  }

  function resultView() {
    const m = setup.measure;
    const s = search;
    const out = [];
    if (m.allDone || !m.rate) {
      out.push(note("ok", t.allDone));
      return out;
    }
    const total = totalMails();
    const left = minutesLeft();
    out.push(h("div", { className: "stats" },
      h("div", { className: "stat" }, h("b", { textContent: num(m.rate, m.rate < 10 ? 1 : 0) }), h("span", { textContent: t.statRate })),
      h("div", { className: "stat" }, h("b", { textContent: num(total) }), h("span", { textContent: t.statMails })),
      h("div", { className: "stat" }, h("b", { textContent: duration(left) }), h("span", { textContent: t.statTime })),
      h("div", { className: "stat" }, h("b", { textContent: num(total ? (100 * s.done) / total : 0) + " %" }), h("span", { textContent: t.statDone }))));
    out.push(bar(total ? s.done / total : 0));
    out.push(h("p", { className: "muted small", textContent: fill(t.engine[m.engine] || t.engine.addon, num(s.cores || 0)) + " " + t.timeNote }));
    if (m.engine !== "addon") out.push(note("ok", t.recRemote));
    else if (left < GPU_MINUTES) out.push(note("ok", t.recOk));
    else out.push(note("warn", fill(platform === "win" ? t.recGpu : platform === "mac" ? t.recGpuMac : t.recGpuOther, duration(GPU_MINUTES))));
    out.push(row(btn(t.again, runMeasure)));
    return out;
  }

  function searchView() {
    return [h("h2", { textContent: t.steps.search }), h("div", { id: "searchLive" }, searchBody())];
  }

  async function enableSearch() {
    setup.answers.semantic = "yes";
    await save();
    await messenger.runtime.sendMessage(SEARCH_ID, { type: "setup:enable" }).catch(e => (measureErr = String(e?.message || e)));
    await loadSearch();
    refresh();
    maybeMeasure();
  }

  // Gemessen wird, sobald das Modell bereit und der Suchindex nutzbar ist – auch später in der Übersicht
  function maybeMeasure() {
    const s = search;
    if (!s?.enabled || s.netHelper || measuring || setup.measure || setup.answers.semantic !== "yes" || !s.wordIndex) return;
    if (s.phase === "downloading" || s.phase === "no-model" || s.phase === "off") return;
    if (!s.modelReady && !["indexing", "waiting-idle", "done"].includes(s.phase)) return;
    runMeasure();
  }

  async function runMeasure() {
    measuring = true;
    measureErr = null;
    refresh();
    try {
      const r = await messenger.runtime.sendMessage(SEARCH_ID, { type: "setup:measure" });
      if (r?.rate) setup.measure = { rate: r.rate, engine: r.engine || "addon", at: Date.now() };
      else if (r?.phase === "done") setup.measure = { rate: null, engine: r.engine || "addon", at: Date.now(), allDone: true };
      else if (r?.phase !== "waiting-index") measureErr = r?.error || r?.phase || "?";
      await save();
    } catch (e) {
      measureErr = String(e?.message || e);
    }
    measuring = false;
    await loadSearch();
    refresh();
  }

  // Gleich mitnutzen (Schritt „Helper“): was noch nicht über den Helper läuft, vorausgewählt; Auswahl übersteht das Neuzeichnen
  const offerSel = { search: true, ai: null };
  const aiOnHelper = () => Boolean(ai?.aiEnabled && ai.aiType === "nbhelper");
  function offerPart() {
    const items = [];
    if (search && !search.netHelper) items.push(["search", t.offerSearch]);
    if (info?.chatModel && !aiOnHelper()) items.push(["ai", fill(t.offerAi, info.chatModel.replace(/^ollama:/, ""))]);
    if (!items.length) return [];
    if (offerSel.ai === null) offerSel.ai = !ai?.aiEnabled; // eine schon eingerichtete andere KI nicht vorauswählen
    const boxes = items.map(([k, text]) => {
      const box = h("input", { type: "checkbox", checked: Boolean(offerSel[k]) });
      box.addEventListener("change", () => (offerSel[k] = box.checked));
      return h("label", null, box, h("span", { textContent: text }));
    });
    return [h("h3", { textContent: t.offerTitle }), h("div", { className: "checks" }, boxes), row(btn(t.offerApply, async () => {
      if (offerSel.ai && items.some(([k]) => k === "ai")) await useHelperAi();
      if (offerSel.search && items.some(([k]) => k === "search")) await useHelperSearch();
      refresh();
    }, true))];
  }

  function helperView() {
    const out = [h("h2", { textContent: "NovaBird Helper" })];
    const why = helperReasons();
    if (info) {
      out.push(note("ok", h("p", null, h("b", { textContent: fill(t.helperOk, helperName()) })),
        fill(t.helperOkSub, info.deviceName || info.device || "–", info.chatModel ? info.chatModel.replace(/^ollama:/, "") : t.noModel)));
      const used = [search?.netHelper ? t.useSearchShort : null, aiOnHelper() ? fill(t.useAiShort, (ai.aiHelperModel || info.chatModel || "–").replace(/^ollama:/, "")) : null].filter(Boolean);
      out.push(h("p", { textContent: used.length ? fill(t.helperUsing, used.join(", ")) : t.helperUnused }));
      if (helperBusy) out.push(h("p", null, spinner(), t.searchHelperChecking));
      else out.push(...offerPart());
      if (helperUse && !helperBusy) out.push(note(helperUse.kind, helperUse.text));
      out.push(row(btn(t.helperMore, () => openHub("helper"))));
      return out;
    }
    if (why.length) out.push(note("warn", h("p", null, h("b", { textContent: t.helperRec })), why.join(" ")));
    if (conn && helperErr) out.push(note("warn", fill(t.helperFail, helperErr)));
    out.push(h("div", { className: "card flat" }, h("h3", { textContent: t.helperWhatH }), h("ul", { className: "plain" }, t.helperWhat.map(x => h("li", { textContent: x })))));
    out.push(...pairPanel("helper"));
    if (!why.length) out.push(h("p", { className: "muted small", textContent: t.helperOptional }));
    return out;
  }

  // ---- Schritt „Aussehen“: Stil, Dichte und Design der Nachrichtenliste; jede Wahl wirkt sofort ----------------------------
  const svg = markup => {
    const e = h("span", { ariaHidden: "true" });
    e.innerHTML = markup; // eigene Skizzen aus options/sketches.js, keine fremden Daten
    return e;
  };
  function pick(active, title, text, onclick, ...extra) {
    const b = h("button", { type: "button", className: "pick", onclick }, ...extra, h("b", null, title), text ? h("small", { textContent: text }) : null);
    b.setAttribute("aria-pressed", String(active));
    return b;
  }
  async function setLook(patch) {
    Object.assign(look, patch);
    await messenger.storage.local.set(patch);
    refresh();
  }
  function lookView() {
    const out = [h("h2", { textContent: t.lookTitle }), h("p", { className: "muted", textContent: t.lookLead })];
    out.push(h("h3", { textContent: t.lookStyleH }), h("div", { className: "picks" }, STYLES.map(k =>
      pick(look.listStyle === k, t.styles[k][0], t.styles[k][1], () => setLook({ listStyle: k }), svg(listSvg(k))))));
    out.push(h("h3", { textContent: t.lookDenH }));
    if (look.listStyle === "default") out.push(h("p", { className: "muted small", textContent: t.lookDenNote }));
    else out.push(h("div", { className: "picks" }, DENSITIES.map(k => pick(look.listDensity === k, t.dens[k][0], t.dens[k][1], () => setLook({ listDensity: k }), svg(denSvg(k))))));
    out.push(h("h3", { textContent: t.lookThemeH }), h("div", { className: "picks" }, THEMES.map(k =>
      pick((THEMES.includes(look.uiTheme) ? look.uiTheme : "") === k, t.themes[k][0], t.themes[k][1], () => setLook({ uiTheme: k }),
        h("span", { className: "swatch", ariaHidden: "true" }, SWATCH[k].map(c => h("span", { style: `background: ${c}` })))))));
    out.push(row(btn(t.lookMore, () => openHub("list"))));
    return out;
  }

  // ---- Schritt „KI-Assistent“: erst der Weg (Helper, Ollama hier, eigener Server, ohne), dann gleich hier einrichten -------
  const aiError = e => {
    const m = String(e?.message || e);
    return t.aiErr[m] || m;
  };
  function aiView() {
    const out = [h("h2", { textContent: t.steps.ai }), h("p", { textContent: t.aiWhat })];
    if (aiReady() && !aiPath) {
      out.push(note(ai.aiEnabled ? "ok" : "info", ai.aiEnabled ? fill(t.aiReady, aiLabel()) : t.aiOff));
      if (aiMsg?.kind === "ok") out.push(note("ok", aiMsg.text));
      out.push(h("h3", { textContent: t.featH }), h("div", { className: "checks" }, nbAI.FEATURES.map(f => {
        const box = h("input", { type: "checkbox", checked: nbAI.feature(ai, f) });
        box.addEventListener("change", async () => {
          ai.aiFeatures = { ...(ai.aiFeatures || {}), [f]: box.checked };
          await messenger.storage.local.set({ aiFeatures: ai.aiFeatures });
        });
        return h("label", null, box, h("span", { textContent: t.feat[f] || f }));
      })));
      out.push(row(btn(t.openAiTab, () => openHub("ai")), btn(t.aiOther, () => choosePath(ai.aiType === "nbhelper" ? "helper" : "own"))));
      return out;
    }
    if (setup.answers.ai === "no" && !aiPath) {
      out.push(note("info", t.aiNoneSet), row(btn(t.aiOther, () => choosePath("helper"))));
      return out;
    }
    // Helper verbunden und mit Sprachmodell: diesen Weg vorschlagen (ein Klick)
    if (!aiPath && info?.chatModel) aiPath = "helper";
    out.push(h("h3", { textContent: t.aiPathH }), h("div", { className: "picks wide" }, ["helper", "ollama", "own", "none"].map(k =>
      pick(aiPath === k, t.paths[k][0], t.paths[k][1], () => choosePath(k)))));
    if (aiPath === "helper") out.push(...helperPath());
    else if (aiPath === "ollama") out.push(...ollamaPath());
    else if (aiPath === "own") out.push(...ownPath());
    if (aiBusy) out.push(h("p", null, spinner(), t.aiTesting));
    else if (aiMsg) out.push(note(aiMsg.kind, aiMsg.text));
    return out;
  }
  async function choosePath(k) {
    aiMsg = null;
    if (k === "none") {
      setup.answers.ai = "no";
      aiPath = null;
      await save();
      refresh();
      return;
    }
    setup.answers.ai = "yes";
    aiPath = k;
    if (k === "ollama") await scanOllama();
    if (k === "own" && !own.aiUrl) Object.assign(own, ai.aiType === "nbhelper" ? {} : { aiType: ai.aiType === "openai" ? "openai" : "ollama", aiUrl: ai.aiUrl || "", aiKey: ai.aiKey || "", aiModel: ai.aiModel || "" });
    await save();
    refresh();
  }
  function helperPath() {
    const out = [];
    if (info?.chatModel) {
      const model = info.chatModel.replace(/^ollama:/, "");
      out.push(note("info", fill(t.aiHelperReady, model)), row(btn(fill(t.aiUseHelper, model), async () => {
        await useHelperAi();
        aiMsg = { kind: "ok", text: fill(t.aiTestOk, model) };
        aiPath = null;
        refresh();
      }, true)));
    } else if (info) {
      out.push(note("warn", t.aiHelperNoModel));
    } else {
      // noch kein Helper: gleich hier koppeln; danach nutzt die KI sein Sprachmodell
      out.push(...pairPanel("ai"));
    }
    return out;
  }
  function ollamaPath() {
    if (ollama === null) {
      return [note("warn", t.aiOllamaMissing), row(btn(t.aiOllamaGet, () => messenger.windows.openDefaultBrowser(OLLAMA_URL), true), btn(t.aiRescan, () => choosePath("ollama")))];
    }
    if (!ollama.length) return [note("warn", t.aiOllamaNoModel), row(btn(t.aiRescan, () => choosePath("ollama")))];
    const sel = h("select", null, ollama.map(m => h("option", { value: m, textContent: m })));
    return [h("p", { textContent: t.aiOllamaModels }), row(sel, btn(t.aiUse, () => applyAi({ aiType: "ollama", aiUrl: nbAI.DEFAULTS.aiUrl, aiModel: sel.value, aiUser: "", aiKey: "" }), true), btn(t.aiRescan, () => choosePath("ollama")))];
  }
  function ownPath() {
    const type = h("select", { onchange: () => (own.aiType = type.value) }, h("option", { value: "ollama", textContent: "Ollama" }), h("option", { value: "openai", textContent: "OpenAI-API" }));
    type.value = own.aiType;
    const url = h("input", { type: "text", value: own.aiUrl, spellcheck: false, placeholder: "http://192.168.1.20:11434", oninput: () => (own.aiUrl = url.value.trim()) });
    const key = h("input", { type: "password", value: own.aiKey, autocomplete: "off", oninput: () => (own.aiKey = key.value.trim()) });
    const list = h("datalist", { id: "ownModels" }, own.models.map(m => h("option", { value: m })));
    const model = h("input", { type: "text", value: own.aiModel, spellcheck: false, oninput: () => (own.aiModel = model.value.trim()) });
    model.setAttribute("list", "ownModels");
    const cfg = () => ({ aiType: own.aiType, aiUrl: own.aiUrl, aiKey: own.aiKey, aiUser: "", aiModel: own.aiModel });
    return [
      h("div", { className: "form" },
        h("label", { textContent: t.aiOwnType }), type,
        h("label", { textContent: t.aiOwnUrl }), url,
        h("label", { textContent: t.aiOwnKey }), key,
        h("label", { textContent: t.aiOwnModel }), h("div", null, model, list)),
      h("p", { className: "muted small", textContent: t.aiOwnHint }),
      row(btn(t.aiOwnLoad, () => loadOwnModels(cfg())), btn(t.aiUse, () => applyAi(cfg()), true)),
    ];
  }
  // Zugriff auf eine Adresse außerhalb dieses PCs erst nach Erlaubnis (muss direkt aus dem Klick kommen)
  async function allow(url) {
    if (!/^https?:\/\//i.test(url)) throw new Error("url");
    if (!nbAI.needsPermission(url)) return;
    // eingebettet im Hub fehlt permissions.request: Rückfrage über den Hintergrund (Experiment requestOrigin)
    const asked = messenger.permissions?.request ? messenger.permissions.request({ origins: [nbAI.origin(url)] }) : nbPairing.exp("requestOrigin", url);
    if (!(await asked)) throw new Error("permission");
  }
  async function loadOwnModels(cfg) {
    aiMsg = null;
    try {
      await allow(cfg.aiUrl);
      own.models = await nbAI.listModels({ ...nbAI.DEFAULTS, ...cfg });
      if (!own.models.length) throw new Error("nomodels");
      if (!own.aiModel) own.aiModel = own.models[0];
    } catch (e) {
      aiMsg = { kind: "warn", text: fill(t.aiTestFail, aiError(e)) };
    }
    refresh();
  }
  // Einrichten: erreichbar? Modell vorhanden? Dann speichern und einschalten
  async function applyAi(cfg) {
    aiMsg = null;
    try {
      await allow(cfg.aiUrl);
      aiBusy = true;
      refresh();
      const models = await nbAI.listModels({ ...nbAI.DEFAULTS, ...cfg });
      if (!cfg.aiModel) cfg.aiModel = models[0] || "";
      if (!cfg.aiModel) throw new Error("nomodels");
      if (!models.includes(cfg.aiModel)) throw new Error("model");
      await messenger.storage.local.set({ ...cfg, aiEnabled: true });
      setup.answers.ai = "yes";
      await save();
      await loadAi();
      aiMsg = { kind: "ok", text: fill(t.aiTestOk, cfg.aiModel) };
      aiPath = null;
    } catch (e) {
      aiMsg = { kind: "warn", text: fill(t.aiTestFail, aiError(e)) };
    } finally {
      aiBusy = false;
    }
    refresh();
  }

  function item(key) {
    const st = status(key);
    const title = key === "intro" ? (setup.mode === "upgrade" ? t.introUpH : t.introNewH) : t.steps[key];
    return h("div", { className: "item", id: "ov-" + key },
      h("div", { className: "head" }, icon(STEP_ICON[key]), h("h3", { textContent: title }), h("span", { className: "pill " + st.pill, textContent: t.pill[st.pill] })),
      h("p", { textContent: st.text }),
      st.frac !== undefined && st.pill === "run" ? bar(st.frac) : null,
      h("div", { className: "actions" }, btn(st.pill === "done" || key === "intro" ? t.view : t.setUp, () => go(key))));
  }
  const overviewGrid = () => h("div", { className: "overview" }, ["look", "search", "helper", "ai", "intro"].map(item));
  const doneView = () => [h("h2", { textContent: t.doneH }), h("p", { className: "muted", textContent: t.doneLead }), overviewGrid()];

  const VIEWS = { intro: introView, moved: movedView, look: lookView, search: searchView, helper: helperView, ai: aiView, done: doneView };

  // ---- Darstellung --------------------------------------------------------------------------------------------------------
  function go(key) {
    leaveStep(key);
    current = key;
    render();
    window.scrollTo(0, 0);
  }

  // Schritt wechseln: eine laufende Kopplung abbrechen (sie wartet sonst auf „Zahl stimmt“ in einer Ansicht, die nicht mehr da ist)
  function leaveStep(key) {
    if (key !== current && (pairing.stage === "sas" || pairing.stage === "allowed")) {
      pairing.run++;
      Object.assign(pairing, { stage: "find", sas: "", confirmed: false });
    }
    if (key !== current) helperUse = null;
  }

  async function next() {
    setup.steps[current] = "seen";
    const list = steps();
    const i = list.indexOf(current);
    const to = i >= list.length - 1 ? null : list[i + 1];
    leaveStep(to);
    if (to === null) setup.wizard = false;
    current = to;
    await save();
    render();
    window.scrollTo(0, 0);
  }

  function render() {
    const wizard = current !== null;
    $("title").textContent = wizard ? (setup.mode === "upgrade" ? t.titleUp : t.titleNew) : t.titleOverview;
    $("lead").textContent = wizard ? t.leadWizard : t.leadOverview;
    const stepper = $("stepper");
    stepper.hidden = !wizard;
    stepper.replaceChildren(...(wizard ? steps().map((k, i) => {
      const b = h("button", { type: "button", onclick: () => go(k) }, h("span", { className: "num", textContent: setup.steps[k] && k !== current ? "✓" : String(i + 1) }), t.steps[k]);
      if (setup.steps[k]) b.className = "done";
      if (k === current) b.setAttribute("aria-current", "step");
      return b;
    }) : []));
    $("view").replaceChildren(...(wizard ? VIEWS[current]() : [overviewGrid()]));
    const list = steps();
    const last = current === list[list.length - 1];
    $("bar").replaceChildren(...(wizard
      ? [list.indexOf(current) > 0 ? btn(t.back, () => go(list[list.indexOf(current) - 1])) : null, h("span", { className: "space" }),
        setup.wizard ? null : btn(t.toOverview, () => go(null)), btn(last ? t.finish : t.next, next, true)].filter(Boolean)
      : [h("span", { className: "space" }), btn(t.restart, () => go(steps()[0]))]));
  }

  // Nur die Teile neu zeichnen, die sich ändern (Fortschritt der Suche, Antworten) – Knöpfe der Leiste bleiben
  function refresh() {
    const live = $("searchLive");
    if (current === "search" && live) {
      live.replaceChildren(...searchBody());
    } else if (current === null || current === "done") {
      $("view").replaceChildren(...(current === null ? [overviewGrid()] : doneView()));
    } else if (current === "helper" || current === "ai" || current === "look") {
      $("view").replaceChildren(...VIEWS[current]());
    }
  }

  // Suche nachsehen: oft, solange etwas läuft und die Seite sichtbar ist; sonst selten
  let pollTimer = null;
  function poll() {
    clearTimeout(pollTimer);
    const busy = measuring || (search?.enabled && !["done", "off"].includes(search.phase));
    pollTimer = setTimeout(async () => {
      if (search && !document.hidden) {
        await loadSearch();
        if (setup.answers.semantic === "yes" && !totalMails()) folderTotal = await countFolders().catch(() => null);
        maybeMeasure();
        if (!measuring && (current === "search" || current === null || current === "done")) refresh();
      }
      poll();
    }, busy ? 1500 : 10000);
  }

  // Sprung von einer Einstellungsseite („Einrichten“): {step, at}; gilt 30 s, danach ist es ein alter Wunsch
  function wantedStep(goto) {
    return goto && STEP_KEYS.includes(goto.step) && Date.now() - (goto.at || 0) < 30_000 ? goto.step : null;
  }
  async function takeGoto(goto) {
    const step = wantedStep(goto);
    if (!step) return false;
    await messenger.storage.local.remove("setupGoto");
    if (step === "ai" && !aiReady()) {
      aiPath = null;
      aiMsg = null;
    }
    go(step === "moved" && setup.mode !== "upgrade" ? "intro" : step);
    return true;
  }

  // Verbindet jemand den Helper oder richtet die KI ein (anderer Reiter), steht das hier gleich
  messenger.storage.onChanged.addListener(async (changes, area) => {
    if (area !== "local") return;
    if (changes.setupGoto?.newValue && setup) await takeGoto(changes.setupGoto.newValue);
    if (changes.listStyle || changes.listDensity || changes.uiTheme) {
      await loadLook();
      if (current === null || current === "look") refresh();
    }
    if (changes.helperConn) await loadHelper();
    // nur KI-Einstellungen, nicht der Vorrat der vorbereiteten Mails (aiDigests ändert sich mit jeder neuen Mail)
    if (changes.helperConn || Object.keys(changes).some(k => k in nbAI.DEFAULTS)) {
      await loadAi();
      refresh();
    }
  });

  (async () => {
    const stored = await messenger.storage.local.get({ setup: null, uiTheme: "", setupGoto: null });
    setup = { mode: "new", wizard: false, steps: {}, answers: {}, ...(stored.setup || {}) };
    uiTheme = stored.uiTheme;
    // runtime.getPlatformInfo fehlt der Seite im Hub (eingebettet wie eine Optionsseite)
    platform = /^Win/.test(navigator.platform) ? "win" : /^Mac/.test(navigator.platform) ? "mac" : "linux";
    // Erst die schnellen, lokalen Werte; was über Netz oder andere Add-ons kommt (Suche während eines Neuaufbaus, ein Helper unter
    // einer falschen Adresse, Ollama), höchstens 2,5 s abwarten – sonst blieb die Seite leer, bis alles geantwortet hatte (oder nie).
    // Was später kommt, wird nachgetragen.
    ai = { ...nbAI.DEFAULTS, ...(await messenger.storage.local.get(nbAI.DEFAULTS)) };
    await loadLook();
    const slow = Promise.all([
      loadSearch().catch(() => {}),
      loadHelper().catch(() => {}),
      loadAi().catch(() => {}),
    ]);
    await Promise.race([slow, new Promise(r => setTimeout(r, 2500))]);
    slow.then(() => {
      maybeMeasure();
      refresh();
    });
    if (search?.enabled && !(search.wordIndex && search.total)) countFolders().then(n => ((folderTotal = n), refresh())).catch(() => {});
    current = setup.wizard ? steps()[0] : null;
    // direkt auf einen Schritt: setup.html?step=ai (Tests, Verweise) oder „Einrichten“ auf einer Einstellungsseite
    const param = new URLSearchParams(location.search).get("step");
    if (STEP_KEYS.includes(param)) current = param;
    render();
    if (stored.setupGoto) await takeGoto(stored.setupGoto);
    maybeMeasure();
    poll();
  })();
})();
