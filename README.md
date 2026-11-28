# AstroPlan

Planificateur local de sessions d'astrophotographie en ciel profond (Python **FastAPI** + **Astropy** + **SQLite** + **React / TypeScript**).

## Fonctionnalités

- **100 % utilisable hors-ligne sur le terrain** : calculs astronomiques `astropy` sans dépendance réseau (`iers.conf.auto_download = False`), catalogue embarqué de **370 cibles curatées en français** (Messier, NGC/IC, Sharpless, VdB, LDN, Barnard, Abell, Wolf-Rayet, Arp/Hickson) et **4 022 cibles OpenNGC** en complément.
- **Sites d'observation & occultation d'horizon** : gestion multi-sites (latitude, longitude, altitude, classe de Bortle, plancher d'altitude minimale utile), **éditeur SVG interactif d'horizon** (clic / glisser-déposer / suppression) et **import/export `.hrz`** compatible Stellarium / N.I.N.A. / KStars.
- **Matériel optique (multi-rigs) & mosaïques** : bibliothèque de préréglages modifiables (lunettes, Newtons, SCT, caméras/APN, télescopes intelligents Seestar/Dwarf/Vespera), calcul automatique du champ de vision (FOV) et de l'échantillonnage (`"/px`), analyse de cadrage, calcul de grille mosaïque `N×M` avec recouvrement, orientation capteur (PA) et coordonnées J2000 de chaque panneau.
- **Planificateur de nuit (1, 2 ou 3 objets)** : crépuscules (astronomique/nautique/civil), phase et séparation angulaire de la Lune, passage au méridien (*meridian flip*), recommandations de filtres adaptées (OSC vs Mono, Bortle, Lune et filtres possédés), cibles épinglables, plans alternatifs et ajustement manuel sur la timeline.
- **Aperçus ciel réel & météo** : vignettes DSS2 (CDS `hips2fits`) mises en cache sur disque avec repli schématique hors-ligne ; prévisions horaires Open-Meteo (nuages, vent, alerte risque de buée `T - T_dew < 3 °C`).
- **Journal d'observations multi-nuits** : suivi `À faire` / `En cours` / `Terminé`, objectif d'intégration en heures, cumul par filtre.
- **Mode Vision Nocturne Rouge** : bascule instantanée entre le thème sombre standard et le mode monochrome rouge pour préserver l'adaptation nocturne.
- **Exports** : fiche de soirée imprimable **PDF** (avec graphique vectoriel d'altitude et tableau des panneaux de mosaïque), **JSON** et **CSV**.

## Installation & Lancement

Prérequis : Python 3.12+, [`uv`](https://docs.astral.sh/uv/), Git et Node.js 20+ (pour compiler l'interface web).

```bash
# 1. Cloner le dépôt
git clone https://github.com/jpokinter87/AstroPlan.git
cd AstroPlan

# 2. Installer les dépendances Python
uv sync

# 3. Compiler l'interface web (une seule fois, ou après modification du frontend)
cd frontend && npm install && npm run build && cd ..

# 4. Démarrer AstroPlan (ouvre http://127.0.0.1:8765)
uv run astroplan
```

Options CLI utiles :

```bash
uv run astroplan --host 127.0.0.1 --port 8765 --data-dir ./data --no-browser
```

### Mode développement (hot-reload frontend)

```bash
# Terminal 1 : backend API
uv run astroplan --no-browser

# Terminal 2 : Vite dev server (proxy /api -> :8765)
cd frontend && npm run dev
```

## Qualité & Tests

```bash
uv run --extra dev ruff format --check src tests
uv run --extra dev ruff check src tests
uv run --extra dev mypy src
uv run --extra dev pytest
cd frontend && npm run build && npm test
```

## Crédits données astronomiques

- Données catalogue : [OpenNGC](https://github.com/mattiaverga/OpenNGC) (CC-BY-SA-4.0).
- Aperçus ciel (en ligne optionnel) : CDS Strasbourg `hips2fits` (DSS2 color).
- Météo nocturne (en ligne optionnel) : [Open-Meteo](https://open-meteo.com/).
