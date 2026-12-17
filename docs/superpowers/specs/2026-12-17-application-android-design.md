# Application Android AstroPlan — design

## Besoin

Disposer d'AstroPlan sur un téléphone Android, **autonome** (sans PC) et **100 % hors-ligne** pour
le calcul, avec une interface repensée pour le petit écran : l'affichage PC est trop touffu.

## Décisions (interview du 17/12/2026)

| Sujet | Décision |
| :--- | :--- |
| Rôle du téléphone | **Autonome complet** : sites, matériel, catalogue et plans calculés sur le téléphone. |
| Réseau | **Calcul 100 % hors-ligne** ; seules les photos (Photo HD, miniatures) et la recherche de ville utilisent le réseau. |
| Diffusion | **Cercle restreint, APK** publié dans les Releases GitHub par la CI. Pas de Play Store. |
| iPhone | Pas livré, mais **pas exclu** : technologie web embarquée, portable sur iOS plus tard. |
| Moteur de calcul | **Le code Python du PC réutilisé** dans **Pyodide** (Python compilé en WebAssembly). |
| Dépôt | **Même dépôt**, dossier `mobile/` ; même numéro de version que le PC. |
| Appareils | Android récents (Android 11 ou plus, 4 Go de RAM ou plus). |
| Navigation | **3 onglets en bas** : *Ce soir*, *Cibles*, *Réglages* ; barre haute fixe site · rig · date. |
| Thèmes | **Les 4 du PC** : Auto, Nuit rouge, Crépuscule, Jour. |
| Échange avec le PC | **Import/export d'un fichier JSON** de configuration, dans les deux sens. |

### Périmètre fonctionnel

| Fonction | V1 | V2 | Hors mobile |
| :--- | :---: | :---: | :---: |
| Plan auto 1 à 4 cibles (épinglage, alternatives) | ✅ | | |
| Ajustement des créneaux au doigt | ✅ | | |
| Courbe d'altitude + horizon + synthèse lunaire | ✅ | | |
| Catalogue + filtres | ✅ | | |
| Fiche cible (ciel min., intégration, saison, Lune) | ✅ | | |
| Photo HD + miniatures (réseau, cache) | ✅ | | |
| Sites (GPS, recherche de ville, qualité du ciel) | ✅ | | |
| Horizon (tableau, import `.hrz` / `.csv` / `.xlsx`) | ✅ | | |
| Matériel (rigs, smartscopes, filtres, champ) | ✅ | | |
| Import/export de configuration | ✅ | | |
| Météo heure par heure + 7 prochaines nuits | | ✅ | |
| Cadrage / mosaïque DSS2 | | ✅ | |
| Horizon depuis photo 360° | | ✅ | |
| Journal d'observations | | | ✅ |
| Exports PDF / JSON / CSV d'une soirée | | | ✅ |
| Vérification de mise à jour au lancement (`↻ MAJ`) | ✅ | | |
| Partager les journaux (`↓ Logs`) | ✅ | | |
| Sessions sauvegardées | | ✅ | |
| Carte OpenStreetMap des sites | | | ✅ |

## Architecture

```
┌──────────────── APK Android (Capacitor) ────────────────┐
│  WebView                                                 │
│  ┌──────────── UI mobile (React 19 + TS) ─────────────┐  │
│  │ mobile/src : écrans tactiles, 3 onglets            │  │
│  │ réutilise frontend/src : types, client.ts, utils,  │  │
│  │ thèmes, composants de présentation                 │  │
│  └───────────────┬────────────────────────────────────┘  │
│                  │ request(method, path, body)            │
│                  ▼  (postMessage, aucun socket)           │
│  ┌──────────── Web Worker : Pyodide ──────────────────┐  │
│  │ numpy · astropy · pyerfa · pydantic · sqlite3      │  │
│  │ fastapi/starlette (roues pures, embarquées)        │  │
│  │ roue astroplan (src/astroplan + catalogue)         │  │
│  │ pont ASGI : appelle create_app() en mémoire        │  │
│  │ SQLite dans /data (IDBFS, persistant)              │  │
│  │ httpx → transport « pyfetch » (photos, géocodage)  │  │
│  └────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────┘
```

### Principes

1. **Un seul backend.** Le téléphone exécute la même application FastAPI (`create_app`) que le PC.
   Le pont ASGI construit un `scope` HTTP, appelle l'application et renvoie statut, en-têtes et
   corps. Routes, validation Pydantic, stockage et planificateur sont **strictement les mêmes**,
   donc aucune divergence de calcul possible entre PC et mobile.
2. **Un transport injectable côté client.** `frontend/src/api/client.ts` reçoit un transport
   (`fetch` sur PC, pont Pyodide sur mobile). Les ~40 appels de `api.*` restent inchangés.
3. **Tout est embarqué.** Pyodide, ses paquets et la roue `astroplan` sont livrés dans l'APK,
   sans aucun CDN : le premier lancement fonctionne en mode avion.
4. **Le Python ne sait pas qu'il est sur un téléphone**, sauf par une configuration
   `AppConfig` dédiée (dossier de données, mode SQLite sans WAL, transport HTTP).

### Points d'adaptation du backend (limités)

| Point | Problème dans Pyodide | Parade |
| :--- | :--- | :--- |
| `httpx` (photos, géocodage) | pas de sockets dans WebAssembly | transport `httpx.AsyncBaseTransport` basé sur `pyodide.http.pyfetch`, injecté par la config mobile |
| `timezonefinder` | extension compilée (cffi) | à tester : repli pur Python ; sinon recherche de fuseau en JS injectée |
| SQLite `PRAGMA journal_mode = WAL` | WAL non supporté sur le système de fichiers virtuel | `journal_mode = DELETE` en config mobile, puis `syncfs` vers IndexedDB après chaque écriture |
| `openpyxl` (`.xlsx`) | absent de Pyodide | roue pure Python embarquée, chargée à la demande |
| `uvicorn`, `reportlab`, `updater` | inutiles sur mobile | non chargés ; routes d'export et de mise à jour masquées dans l'UI |

### Échange de configuration (PC ⇄ téléphone)

- `GET /api/system/export-config` → fichier `astroplan-config-AAAAMMJJ.json` versionné
  (`format: 1`) : sites (horizon compris), rigs, orientations capteur par couple rig + cible,
  site par défaut.
- `POST /api/system/import-config` → fusion **par identifiant**, avec un aperçu préalable
  (« 2 sites nouveaux, 1 rig modifié ») et une confirmation. Rien n'est supprimé.
- Le même code sert sur le PC (bouton dans *Sites*) et sur le téléphone (*Réglages*, feuille de
  partage Android et sélecteur de fichier).

## Écrans mobiles

**Barre haute fixe** (toujours visible) : `📍 Jardin ▾` · `🔭 S50 ▾` · `◂ ven. 19 déc. ▸`.
Chacun ouvre une feuille depuis le bas ; tout changement recalcule l'écran courant.

**Ce soir**
- Sélecteur `1 2 3 4` cibles + bouton *Calculer* ; les options (durée min., transition,
  crépuscule, mosaïques, fenêtre) sont dans une feuille « Options ».
- Bandeau lunaire replié (nuit noire / Lune partielle / nuit lunaire), qui se déplie sur la frise.
- Créneaux en **cartes verticales** : heures, nom, miniature, hauteur max., cap, gêne lunaire.
- Courbe d'altitude pleine largeur ; un doigt posé et glissé affiche l'infobulle (heure, cap,
  hauteur, marge sur l'obstacle, Lune).
- Frise des créneaux avec des **poignées tactiles larges (≥ 44 px)** à faire glisser ; le score
  est recalculé au relâchement (`/api/planner/evaluate`).
- Alternatives : puces « Plan 1 · 2 · 3 · 4 » ou balayage horizontal.

**Cibles**
- Recherche + puces de filtres rapides (Visibles, Débutant, Mon ciel, Saison) ; feuille
  « Plus de filtres » (type, direction, mois, catalogue curaté ou complet).
- Liste virtualisée (≈ 850 cibles visibles) avec miniature de 48 px, hauteur max. et durée visible.
- Fiche plein écran : courbe de la nuit, barre des 12 mois, ciel minimum, intégration,
  badge Lune, boutons *Épingler pour ce soir* et *Photo HD* (plein écran, pincer pour zoomer).

**Réglages**
- Sites : liste, site par défaut, édition (« Ma position » par GPS, recherche de ville,
  ciel en mots → Bortle, plancher d'altitude).
- Horizon : tableau azimut/hauteur, profil en aperçu avec points à déplacer au doigt, import de
  fichier, copie depuis un autre site.
- Matériel : préréglages, création/édition, filtres possédés, champ calculé.
- Thème (4 modes), import/export de configuration, version.

**Thème Nuit rouge sur Android** : barre d'état et barre de navigation noires, aucune
notification système en blanc dans l'application ; c'est le minimum pour préserver la vision
nocturne.

## Risques

| Risque | Conséquence | Mesure |
| :--- | :--- | :--- |
| Démarrage à froid de Pyodide + Astropy trop long | attente à chaque ouverture | essai (lot 0) avec seuil go/no-go ; écran de chargement ; préchargement des paquets dès le lancement |
| Calculs trop lents en WebAssembly | plan ou catalogue lents | mesure dans l'essai ; mise en cache de `tonight` par (site, rig, date) |
| Mémoire WebView (Astropy + catalogue) | plantage sur petits appareils | cible Android 11+ / 4 Go ; mesure dans l'essai |
| Taille de l'APK | téléchargement lourd | n'embarquer que les paquets utiles ; seuil 80 Mo |
| CORS sur les services d'images (Wikimedia, CDS hips2fits) | photos indisponibles | essai ; repli sur `CapacitorHttp` côté JS |
| Persistance IndexedDB effacée par Android | perte des sites et rigs | export de configuration conseillé ; test « tuer l'application » |
| Couplage `mobile/` ↔ `frontend/src` | une évolution PC casse le mobile | build mobile et tests en CI à chaque push |

## Critères de succès (V1)

- En mode avion : lancement, choix site/rig/date, liste des cibles et plan de 4 cibles
  fonctionnent sur le téléphone de référence.
- Démarrage à froid ≤ 10 s ; liste des cibles ≤ 5 s ; plan de 4 cibles ≤ 5 s.
- Mêmes résultats que le PC pour les mêmes entrées (test croisé automatisé).
- Une configuration exportée du PC s'importe sur le téléphone et inversement, sans perte.
- L'APK signé est attaché automatiquement à chaque GitHub Release `vX.Y.Z`.

## Décisions complémentaires (17/12/2026)

1. **Mises à jour de l'APK** : vérification de la dernière Release GitHub **au lancement**
   (si réseau), avec proposition de téléchargement de l'APK (équivalent du `↻ MAJ`).
2. **Diagnostic** : équivalent de `↓ Logs` (« Partager les journaux » via la feuille de partage).
3. **Sessions sauvegardées** : pas en V1, prévues en **V2**.
