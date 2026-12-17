# Application Android — résultats du lot 0 (essai de faisabilité)

Spec : `2026-12-17-application-android-design.md` ; plan : `../plans/2026-12-17-application-android-plan.md`.

## Verdict provisoire : GO, sous réserve de la mesure sur le téléphone de référence

Le backend AstroPlan **tel quel** (roue `astroplan-0.36.2`, `create_app()` inchangé) tourne dans
Pyodide 314.0.8 (Python 3.14, astropy 7.2, numpy 2.4.6), dans Node, dans Chromium et dans la
WebView d'Android 16 (émulateur), avec quatre parades seulement, toutes hors du code AstroPlan.

## Mesures

| Étape | PC natif | Pyodide / Node | Pyodide / Chromium | Pyodide / WebView Android 16 (émulateur x86_64) |
| :--- | ---: | ---: | ---: | ---: |
| Démarrage complet (Python + paquets + `create_app`) | 0,5 s | 4,4 s | 4,4 s | **5,7 à 5,9 s** |
| `/api/catalog/tonight` (846 cibles), 1er / 2e appel | 0,43 / 0,18 s | 0,77 / 0,35 s | 0,77 / 0,34 s | **1,06 / 0,42 s** |
| Plan de 2 cibles | 0,30 s | 0,64 s | 0,61 s | 0,79 s |
| Plan de 4 cibles | 0,38 s | 0,81 s | 0,77 s | **1,0 s** |
| Fiche M31 | 0,15 s | 0,29 s | 0,27 s | 0,32 s |
| Saison (12 mois, tout le catalogue) | 0,81 s | 1,55 s | 1,40 s | 1,56 s |

- **Mémoire WebAssembly** : 224 Mo. **APK de debug** : 30 Mo (dont ReportLab, inutile).
- **Exactitude** : sur les mêmes requêtes, plans de 2 et 4 cibles, fiche M31, saisons, recherche
  et sites sont **identiques au PC**. Seuls diffèrent : les horodatages (≈ 0,19 s, astropy 7.2 contre
  8.0.3, sans effet) et 2 séparations lunaires arrondies à 0,1° près sur 846 cibles.
- **Persistance** : SQLite dans `/data` monté sur IDBFS, `syncfs` après écriture ; les données
  survivent au rechargement et à un « forcer l'arrêt » Android. Le mode WAL fonctionne.
- **Réseau** : photo Wikimedia et miniatures de M31 et Melotte 15 OK dans la WebView, puis
  servies depuis le cache disque persistant.

L'émulateur tourne sur un processeur de PC : **ces chiffres ne valent pas mesure sur téléphone**.
Seuils go à vérifier sur le téléphone de référence : démarrage ≤ 10 s, `tonight` ≤ 5 s, plan de
4 cibles ≤ 5 s.

## Les quatre parades (à reprendre au lot 2, dans une config mobile)

1. **Pas de threads en WebAssembly** (`RuntimeError: can't start new thread`) : FastAPI exécute
   les routes `def` via `anyio.to_thread.run_sync`, et le code appelle `asyncio.to_thread`.
   Parade : remplacer `anyio.to_thread.run_sync`, `starlette.concurrency.run_in_threadpool`,
   `fastapi.routing.run_in_threadpool` et `asyncio.to_thread` par une exécution directe
   (le Worker n'a qu'un fil).
2. **`timezonefinder` 9.2 inutilisable** : extension cffi compilée, et le repli pur Python casse
   en 32 bits (`np.repeat`, `np.minimum.reduceat` : int64 → int32 refusé, au moins 3 endroits).
   Parade : module `timezonefinder` de substitution qui appelle `@photostructure/tz-lookup`
   (JS, 96 Ko) via `pyodide.registerJsModule`. Résultats identiques sur les points testés.
3. **Réseau** : `httpx` n'a pas de sockets. Parade : transport `httpx.AsyncBaseTransport` qui
   appelle `pyodide.http.pyfetch`, injecté par défaut dans `httpx.AsyncClient`.
4. **CORS MediaWiki** : l'API Wikipedia/Commons refuse le navigateur sans `origin=*`.
   Parade : ajouter `origin=*` à tout appel `…/api.php` (inoffensif côté PC : à faire
   directement dans `services/target_image.py`). L'en-tête `User-Agent` est interdit dans un
   navigateur : prévoir `Api-User-Agent`.

## Constats pour l'empaquetage (lot 2)

- Pyodide 314 n'accepte que les **Workers module** (`new Worker(url, { type: "module" })`) ;
  l'écouteur de messages doit être posé avant tout `await` de haut niveau.
- `sqlite3` fait partie de la bibliothèque standard de Pyodide (ce n'est plus un paquet séparé).
- Paquets du dépôt Pyodide (`loadPackage`, locaux) : micropip, numpy, astropy (+ astropy-iers-data,
  pyyaml), pydantic, pillow, pyerfa, fastapi (+ starlette, anyio…), httpx, charset-normalizer,
  packaging. Hors dépôt : la roue `reportlab` seule (PyPI, sans dépendances), et `astroplan`.
  Le tout pèse **28 Mo**, sans aucun CDN.
- **ReportLab** (dernière version) exige Pillow 13 ; Pyodide fournit Pillow 12 → installé sans
  dépendances. À terme : importer ReportLab **seulement dans la route d'export**, pour ne pas
  l'embarquer sur mobile.
- `timezonefinder` est importé en tête de `storage/repositories.py` : le rendre injectable
  (résolveur de fuseau dans `AppConfig`) plutôt que de substituer le module.
- Outillage : Capacitor 9.2 (CLI exige **Node ≥ 24**), compileSdk/targetSdk 37, minSdk 26,
  JDK 21 complet (avec `javac`), Gradle 9.8.

## Reste à faire pour clore le lot 0

- Mesure sur le **téléphone de référence**, en mode avion puis avec réseau (APK d'essai
  `fr.astroplan.essai`, écran unique « Démarrer la mesure »).
- Miniature de repli par relevé (hips2fits, objet sans photo Wikimedia) dans la WebView : non testée.
