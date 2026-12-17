# Application Android — résultats du lot 0 (essai de faisabilité)

Spec : `2026-12-17-application-android-design.md` ; plan : `../plans/2026-12-17-application-android-plan.md`.

## Verdict : GO (mesuré sur le téléphone de référence le 17/12/2026)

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

## Mesure sur le téléphone de référence (Android 10, WebView, APK `fr.astroplan.essai`)

Deux lancements successifs : d'abord en **mode avion**, puis **avec réseau**.

| Étape (s) | Mode avion | Avec réseau | Seuil go |
| :--- | ---: | ---: | ---: |
| 1 noyau Python | 1,27 | 1,08 | |
| 2 paquets | 0,61 | 0,61 | |
| 3 roues locales | 0,28 | 0,28 | |
| 4 lecture IndexedDB | 0,03 | 0,01 | |
| 5 parades | 0,81 | 0,81 | |
| 6 `create_app` | 2,58 | 2,58 | |
| **Démarrage total** | **5,58** | **5,37** | ≤ 10 |
| `tonight` 1er / 2e appel | **1,24** / 0,58 | **1,21** / 0,55 | ≤ 5 |
| Plan de 2 cibles | 1,01 | 0,99 | |
| **Plan de 4 cibles** | **1,30** | **1,28** | ≤ 5 |
| Fiche M31 | 0,48 | 0,45 | |
| Saison (12 mois) | 2,60 | 2,42 | |
| Fuseau (44,5 N 6 E) | Europe/Paris | Europe/Paris | |
| Sites en base | 2 | 3 | +1 par lancement |
| Mémoire WebAssembly | 224 Mo | 224 Mo | |
| Photos et miniatures M31, Melotte 15 | `AbortError` (attendu) | 200, Wikimedia, 0,0 à 0,3 s | |
| Terminé depuis l'ouverture | 49,9 s | 15,9 s | |

- **Tous les seuils go sont tenus** avec une marge d'un facteur 2 à 4 : le téléphone est
  seulement 1,1 à 1,7 fois plus lent que l'émulateur. APK 30 Mo ≤ 80 Mo.
- **Hors ligne : le calcul fonctionne entièrement** ; la persistance est confirmée sur l'appareil
  (2 sites puis 3, IndexedDB relue).
- Le téléphone est sous **Android 10**, en dessous de la cible de la spec (Android 11+) : la cible
  pourrait être abaissée à Android 10 (minSdk 26 déjà prévu).
- **À corriger au lot 2 — l'attente réseau hors ligne** : en mode avion, les 4 appels photo ont
  coûté ≈ 34 s (49,9 − 15,9) avant `AbortError`, soit ≈ 8,5 s chacun. L'application ne doit ni
  attendre ni bloquer l'affichage : tester `navigator.onLine` avant tout appel, délai court,
  et photos chargées en arrière-plan, après le plan.
- Le temps « depuis l'ouverture » (15,9 s) inclut ≈ 3 s de chargement de la page et de la WebView
  hors Python, et l'enchaînement de toutes les mesures : ce n'est pas l'attente réelle d'un
  utilisateur, qui verrait le premier écran après ≈ 8 s (page + démarrage).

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

## Reste ouvert (sans effet sur le go)

- Miniature de repli par relevé (hips2fits, objet sans photo Wikimedia) dans la WebView : non testée.
