# AstroPlan

**Planificateur local de sessions d'astrophotographie en ciel profond** — pensé pour fonctionner **100 % hors-ligne sur le terrain**, du débutant en smartscope à l'astrophotographe aguerri en setup équatorial.

> **Dépôt officiel** : https://github.com/jpokinter87/AstroPlan  
> **Stack** : Python 3.12+ (**FastAPI** + **Astropy** + **SQLite** + **ReportLab**) & **React / TypeScript / Vite**  
> **Interface locale** : http://127.0.0.1:8765 (aucun compte, aucun cloud obligatoire, données 100 % locales)

---

## Sommaire

> 📘 **Première utilisation ?** Suivez le [manuel d'utilisation](docs/manuel-utilisation.md) ([version PDF imprimable](docs/manuel-utilisation.pdf)) : installation, premier site, première soirée, pas à pas.

1. [Niveau 1 — L'essentiel en un coup d'œil](#niveau-1--lessentiel-en-un-coup-dœil)
2. [Niveau 2 — Guide détaillé des fonctionnalités](#niveau-2--guide-détaillé-des-fonctionnalités)
3. [Installation & démarrage rapide](#installation--démarrage-rapide)
4. [Application Android](#application-android)
5. [Guide des testeurs : remonter un bug (`↓ Logs`)](#guide-des-testeurs--remonter-un-bug--logs)
6. [Développement, tests & versionning](#développement-tests--versionning)
7. [Confidentialité et accès réseau](#confidentialité-et-accès-réseau)
8. [Crédits données astronomiques](#crédits-données-astronomiques)

---

## Niveau 1 — L'essentiel en un coup d'œil

| Domaine | Ce que fait AstroPlan |
| :--- | :--- |
| **100 % hors-ligne** | Tous les calculs astronomiques (`Astropy`) et le catalogue (**1 285 cibles curatées en français** + **3 887 objets OpenNGC**, soit **5 172 objets**) fonctionnent sans connexion Internet. |
| **Horizon réel de votre site** | Dessinez votre horizon d'obstacles à la souris ou importez un fichier `.hrz` (Stellarium / N.I.N.A. / KStars) ou un relevé en tableur (`.csv`, `.xlsx`) : AstroPlan ne propose que ce qui passe réellement au-dessus de vos murs et arbres. |
| **Matériel & smartscopes** | Lunettes, Newtons, SCT, caméras/APN **et** smartscopes (**Seestar S50 / S50 Pro / S30 / S30 Pro, Dwarf 3, DWARFLAB Draco / Draco SHO, Vespera II**) avec calcul FOV, échantillonnage et mosaïques. |
| **Est-ce que je sors ce soir ?** | Vue des **7 prochaines nuits** (nuages, Lune, heures sans Lune, meilleure nuit), **météo heure par heure** avec la **fenêtre la plus dégagée**, et **synthèse lunaire** de la nuit (frise nuit noire / Lune levée, filtres adaptés, types d'objets conseillés). |
| **Planning de nuit (1 à 4 cibles)** | Génère automatiquement le meilleur enchaînement de la soirée (avec 3 alternatives), tient compte de la Lune, de votre horizon, de vos filtres et permet d'ajuster manuellement chaque créneau. |
| **Bien choisir ses cibles** | Pour chaque cible : **ciel minimum** (Ville → Ciel noir), **temps de pose conseillé** pour votre matériel et votre ciel avec le **créneau à y consacrer cette nuit**, **saison favorable** (mois idéal), direction où elle culmine. Filtres « Adaptées à mon ciel », « Débutant », « Saison », « Direction » et « Constellation », tris « Le plus loin de la Lune » et « Pose réalisable cette nuit ». |
| **Aperçu ciel & mosaïque** | Visualisation sur image ciel réel (DSS2) avec **zoom à la molette**, bascule **Mosaïque / Champ natif 1×1**, coordonnées J2000 des panneaux et rotation capteur (selon matériel). |
| **Météo & filtres** | Prévisions horaires Open-Meteo (nuages, vent, alerte buée) et conseils de filtres adaptés à votre ciel (Bortle), la Lune et vos filtres possédés. |
| **Journal & Exports** | Suivi de vos projets multi-nuits (`À faire` / `En cours` / `Terminé`) et export en **PDF imprimable**, **JSON** ou **CSV**. |
| **Ergonomie terrain** | 4 thèmes (**Auto / Nuit rouge pur / Crépuscule / Jour**), mises à jour en 1 clic (`↻ MAJ`) et export diagnostic **`↓ Logs`** (`logs.zip`) pour le support. |

---

## Niveau 2 — Guide détaillé des fonctionnalités

<details open>
<summary><strong>1. Sites d'observation & masque d'occultation d'horizon</strong></summary>

- **Multi-sites** : enregistrez autant de lieux que souhaité (jardin, balcon, site nomade) avec latitude, longitude, altitude, fuseau horaire détecté automatiquement, classe de pollution lumineuse (**Bortle 1 à 9**) et **plancher d'altitude minimale utile** (ex. `20°`).
- **Création facile d'un site** : bouton **« Ma position »** (GPS du navigateur), **recherche de ville** (nom → coordonnées et altitude), **choix sur une carte** OpenStreetMap, et qualité du ciel **décrite en mots** (Ville, Périurbain, Campagne, Ciel noir) qui règle la classe de Bortle. Un nouveau site part sans coordonnées (enregistrement refusé tant que la position manque) et avec un horizon vide, sur le PC comme sur le téléphone.
- **Site / horizon par défaut** : choisissez votre site par défaut en un clic et copiez l'horizon d'un site existant vers un autre.
- **Éditeur SVG interactif** : cliquez sur le profil `0°–360°` pour ajouter un obstacle, glissez un point pour l'ajuster, clic droit pour le supprimer, ou éditez les couples `(azimut, hauteur)` au degré près dans le tableau.
- **Extraction automatique depuis un panorama 360°** *(bouton « Depuis photo 360° »)* : importez une **Photo Sphère 360°×180°** (lecture automatique des métadonnées XMP `GPano`) ou un **panorama 360° smartphone** (projection cylindrique : l'échelle verticale est déduite du tour complet, sans réglage d'objectif ; recalage possible sur 1 point de hauteur connue ; **recadrage automatique à 360°** quand le panorama boucle au-delà d'un tour, ajustable à la main ; alerte si des obstacles dépassent le haut de la photo), importez de préférence la **photo originale** (une copie passée par WhatsApp ou une messagerie est recompressée et perd ses métadonnées), calez le Nord (ou S/E/O) en un clic, ajustez la détection automatique ciel/obstacles (ou retouchez directement à la souris sur la photo) et générez un profil simplifié avec marge de sécurité — traitement **100 % local dans le navigateur**, aucune photo envoyée ni stockée.
- **Simplifier un horizon** *(bouton « Simplifier », sur le PC et le téléphone)* : efface les petits pics isolés (tremblement de la main, bruit d'une photo) sans adoucir les vraies marches, puis retire les points superflus ; finesse au choix (Haute précision, Équilibrée, Compacte), à enregistrer ensuite.
- **Import / Export `.hrz`** : compatible directement avec les fichiers d'horizon de **Stellarium**, **N.I.N.A.** et **KStars**.
- **Import d'un relevé en tableur** (`.csv`, `.xlsx`) : azimuts et hauteurs en lignes ou en colonnes, avec ou sans titres, virgule décimale acceptée.
- **Échanger la configuration** *(page Sites, « Exporter… » / « Importer… »)* : un fichier `astroplan-config-AAAAMMJJ.json` emporte vos sites (horizons compris), votre matériel, les orientations du capteur mémorisées et vos choix par défaut vers un autre AstroPlan (autre PC, téléphone Android). L'import affiche d'abord ce qui sera ajouté ou modifié et demande confirmation ; il fusionne par identifiant et **ne supprime rien**.
- **Visibilité multi-intervalles réelle** : une cible qui passe derrière un immeuble ou un arbre puis réapparaît est découpée en plusieurs plages horaires réelles, jamais surestimée.

</details>

<details>
<summary><strong>2. Matériel optique (rigs classiques & smartscopes)</strong></summary>

- **Préréglages prêts à l'emploi et entièrement modifiables** :
  - *Optiques classiques* : lunettes apochromatiques, Newtons, Schmidt-Cassegrain (avec facteur de réducteur/correcteur).
  - *Caméras & APN* : IMX533, IMX571, IMX585, IMX294, APS-C, Plein Format (OSC ou Monochrome).
  - *Smartscopes tout-en-un* : **ZWO Seestar S50**, **S50 Pro**, **S30**, **S30 Pro** (avec leur capteur natif en **portrait 9:16**), **Dwarflab Dwarf 3**, **DWARFLAB Draco**, **DWARFLAB Draco SHO** et **Vaonis Vespera II**.
- **Calculs optiques en temps réel** : focale effective, rapport `F/D`, champ de vision (`FOV largeur × hauteur`), diagonale et échantillonnage (`"/px`).
- **Spécificités smartscopes gérées automatiquement** :
  - Désactivation des rappels et icônes de **retournement de méridien** (*meridian flip*) pour les télescopes intelligents (remplacés par l'heure de *culmination*).
  - Verrouillage de l'**angle de cadrage (`0°`)** pour les smartscopes sans rotateur ; rotation capteur activée pour le **DWARFLAB Draco / Draco SHO** et les rigs classiques.
- **Filtres possédés** : renseignez votre roue/tiroir à filtres (`UV/IR Cut`, `Dual Hα/OIII`, `Dual SII/OIII`, `Anti-PL`, `LRGB`, `Hα`, `OIII`, `SII`) pour des recommandations personnalisées.
- **Seuil de vent maximal par matériel** *(optionnel)* : configurez la tolérance au vent/rafales (`km/h`) propre à chaque tube/monture (ex. `15–20 km/h` pour un Newton ou SCT longue focale, `25–30 km/h` pour une lunette courte) pour adapter les alertes météo et la coloration de la grille horaire.
- **Changement rapide** : basculez d'un télescope à l'autre directement depuis **Planifier**, **Catalogue** ou **Matériel** (avec recalcul automatique immédiat).

</details>

<details>
<summary><strong>3. Catalogue DSO embarqué & aperçu de cadrage / mosaïque</strong></summary>

- **Double catalogue embarqué (hors-ligne, 5 172 objets)** :
  - **1 285 cibles curatées en français** couvrant tous les niveaux : grands classiques (Messier, Caldwell, NGC/IC) **et** catalogues spécialisés pour astrophotographes aguerris (**Sharpless Sh2**, nébuleuses par réflexion **VdB**, nébuleuses obscures **Barnard / LDN**, nébuleuses brillantes **LBN / Cederblad**, nébuleuses planétaires **Abell**, rémanents **SNR**, bulles **Wolf-Rayet**, galaxies particulières **Arp** et groupes compacts **Hickson HCG**).
  - **3 887 objets OpenNGC** complémentaires accessibles instantanément via la recherche dès qu'on tape un identifiant ou qu'on décoche le filtre curaté.
  - **Catalogue étendu Stellarium (6 956 objets hors sélection)** : toutes les nébuleuses et tous les amas des catalogues Lynds (LDN/LBN), Barnard, Sharpless, VdB, RCW, Cederblad, DWB, Collinder, Melotte, Trumpler, Stock, Ruprecht, VdBH, planétaires PK/PN G, rémanents SNR, Arp et Hickson absents de la sélection (ex. `LDN 1221`). Trouvables par la recherche texte, marqués **Hors sélection**, épinglables pour la nuit, jamais proposés automatiquement.
  - **Cibles personnalisées** *(onglet Catalogue → « Mes cibles »)* : créez, modifiez et sauvegardez vos propres cibles par coordonnées J2000 (saisie en degrés décimaux ou sexagésimal `HH:MM:SS` / `±DD°MM'SS"`), taille angulaire, type et notes — utilisables dans toute l'application (cadrage DSS2, vue Ciel entier 360°, Planifier, Journal, exports).
  - **Comètes brillantes (MPC `Soft00Cmt.txt`)** *(onglet Catalogue → « ☄ Comètes »)* : importez en un clic les éléments orbitaux officiels du Minor Planet Center (ou collez / chargez un fichier local en mode hors-ligne), puis calculez **100 % hors-ligne** pour n'importe quelle nuit leur position J2000 (orbites elliptiques, paraboliques et hyperboliques), magnitude estimée, distances `r`/`Δ`, élongation solaire, vitesse apparente (`"/min`), visibilité hors-horizon et cadrage DSS2 ; épinglez-les en un clic pour les planifier comme un objet DSO.
- **Filtrage intelligent** : par texte (nom français ou identifiant Messier/NGC/IC/Sh2), type d'objet, **cumulable** (`HII`, `SNR`, `Galaxie`, `PN`, `RN`, `DN`, amas… : par ex. nébuleuses par réflexion + obscures), **constellation** (cumulable : par ex. Céphée + Cassiopée), visibilité réelle hors-horizon pour la nuit choisie, cadrage (champ unique ou mosaïque), **saison** (favorables ce mois-ci ou un mois choisi), **direction** où la cible culmine (N, NE, E…), **« Débutant »** (cibles faciles) et **« Adaptées à mon ciel »** (avec le nombre de cibles accessibles sous un ciel plus noir). Tri **« Le plus loin de la Lune »** : la distance à la Lune s'affiche sur chaque ligne. Tri **« Pose réalisable cette nuit »** : d'abord les cibles dont le temps de pose conseillé tient dans la nuit, puis par part réalisable décroissante.
- **Ce qu'il faut pour chaque cible** : ciel minimum sur l'échelle Ville → Ciel noir (compatible ou non avec votre site), filtres.
- **Temps de pose conseillé** (total, toutes nuits et tous filtres confondus) : durée de référence de l'objet par champ (Bortle 6, Seestar S50 Pro, sans Lune ; brillance de surface et taille pour les galaxies, type et difficulté pour les autres), **calée sur les temps réels d'une bibliothèque d'images Seestar**, corrigée par votre matériel (diamètre et échantillonnage), votre ciel et vos filtres, la Lune, la hauteur de l'objet et le nombre de panneaux. La fiche détaille ces facteurs, déduit les heures du Journal, propose le **créneau le plus favorable de la nuit** (au plus haut, sans Lune si possible) et le nombre de nuits à prévoir. C'est un ordre de grandeur, pas une mesure ; la durée sans Lune sert d'objectif avec le bouton « + Journal ».
- **Saison favorable** : barre des 12 mois (mois favorables, mois idéal, mois courant) et conseil du type « Meilleure période : maintenant » ou « Revenir en mars », calculés depuis votre site et votre horizon.
- **Badge « ☾ Lune »** sur les cibles gênées par la Lune ce soir, et repères cardinaux (N, NE, E…) le long de la courbe d'altitude de la fiche.
- **Aperçu ciel réel (DSS2) & cadrage interactif** :
  - Fond de ciel réel téléchargé via CDS `hips2fits` et **mis en cache sur disque** (repli schématique propre en mode hors-ligne).
  - **Zoom à la molette (`1×` à `8×`)**, déplacement au cliquer-glisser, double-clic pour réinitialiser.
  - **Bascule `Mosaïque R×C` / `Champ natif`** : désactivez instantanément la mosaïque proposée pour vérifier visuellement ce que donne le champ natif `1×1` de votre capteur.
  - **Objets voisins dans le champ & décentrage libre** : repère automatiquement les objets du catalogue situés dans ou près du champ (ex. M81 + M82, Flamme + Tête de Cheval) avec marqueurs sur le relevé DSS2, badge *Dans le champ* et bouton **« Centrer duo »**. Le mode **« ✥ Décentrer »** permet aussi de déplacer librement le cadre à la souris (y compris sur smartscope sans rotateur) : le centre J2000 choisi est **mémorisé par couple rig + cible**, copiable en un clic et repris dans le plan et les exports CSV/PDF (**« Recentrer »** revient sur la cible).
  - **Orientation du capteur par cible** (rigs perso et DWARFLAB Draco / Draco SHO) : boutons **`Auto` / `Paysage` / `Portrait`** et curseur d'angle, exprimé **comme l'affiche l'ASIAIR** (angle du haut du capteur − 90°, à 180° près). Le choix est **mémorisé pour le couple rig + cible** et repris dans le catalogue, le plan (automatique ou ajusté), les sessions sauvegardées et les exports ; `Auto` revient à l'angle optimal calculé.
  - **Tableau des coordonnées J2000** (`AD` / `Déc`) de chaque panneau de mosaïque.
  - **Comparateur « Quel matériel choisir ? »** *(fiche Catalogue, dès 2 rigs enregistrés)* : compare d'un coup d'œil tous vos rigs pour la cible (champ, cadrage/mosaïque, taille en pixels, temps de pose conseillé, filtres, badge **Conseillé**) et permet d'activer le rig choisi en un clic.
  - **Miniatures des objets** (*Planifier* : coin supérieur droit de chaque cible planifiée ; *Catalogue* : à gauche de chaque ligne) : petite photo Wikimedia de l'objet si elle existe, sinon vignette du relevé du ciel recommandé (Pan-STARRS1 ou DSS2) ; mises en cache sur disque, un clic ouvre la visionneuse Photo HD.
  - **Visionneuse Photo HD** (bouton **« Photo HD »** dans *Planifier* et *Catalogue*) : affiche en plein écran une **photo libre de droits** (Wikimedia Commons / NASA / ESA / ESO, avec crédit auteur et licence) et/ou un **relevé du ciel haute résolution** (**Pan-STARRS1**, **DESI Legacy Survey DR10**, **DSS2 couleur**) avec zoom interactif, cache disque hors ligne et lien vers l'original et Aladin Lite. Liste **« Cadres des rigs »** : superpose sur le relevé le champ exact d'une pose de zéro, un ou plusieurs rigs (une couleur et une légende par rig, « mosaïque R×C » si nécessaire), dans l'orientation retenue pour la cible (0° pour les smartscopes sans rotateur, utilisés en mode équatorial) ; non disponible sur la photo libre (échelle et orientation inconnues).

</details>

<details>
<summary><strong>4. Planificateur de soirée intelligent (1 à 4 cibles)</strong></summary>

- **Éphémérides 100 % hors-ligne** (`Astropy`, `iers.conf.auto_download = False`, éphémérides planétaires intégrées) : crépuscules **astronomique (-18°)**, **nautique (-12°)** ou **civil (-6°)**, lever/coucher et illumination de la Lune, séparation angulaire cible-Lune, culmination / transit au méridien.
- **Optimisation transparente sur 5 critères** : durée visible utile, hauteur moyenne, cadrage optique, séparation lunaire & adéquation spectrale, et statut dans votre journal (les objets `En cours` sont encouragés, les `Terminés` peuvent être masqués).
- **Contrôle complet** :
  - Choisissez **1, 2, 3 ou 4 cibles**, la durée minimale par cible, le temps de transition entre cibles (**5 min** par défaut) et l'autorisation des mosaïques.
  - Limitez le programme à une ou plusieurs **constellations** (les cibles épinglées restent acceptées).
  - **« Le plus loin possible de la Lune »** : privilégie les cibles les plus éloignées de la Lune, utile autour de la Pleine Lune. Ce critère oriente le choix des cibles sans changer leur score affiché.
  - **« Pose réalisable dans la nuit »** : privilégie les cibles dont le temps de pose conseillé tient dans leur créneau. Chaque cible planifiée indique la part que couvre son créneau, avec ou sans ce critère. Le score affiché ne change pas.
  - **« Stratégie mixte Lune / sans-Lune »** : sur une nuit à Lune partielle (premier/dernier quartier), aligne les nébuleuses en émission / amas sur les heures lunaires et réserve les heures sans Lune aux galaxies et objets faibles ; chaque cible affiche aussi une **répartition conseillée par filtre** (`Ha / OIII / SII`, `L / R / G / B`, `Dual-Band + UV/IR Cut`…) couplée aux heures déjà consignées au Journal (signalant la couche en retard).
  - **Épinglez** une ou plusieurs cibles prioritaires pour les imposer au planning, ou **excluez / remplacez** directement une cible depuis sa carte (**« ↻ Remplacer »** garde les autres cibles du soir, **« ✕ Exclure »** l'écarte pour la soirée avec badge réversible) ; boutons directs **« ★ Épingler »** et **« + Journal »** sur chaque fiche du plan.
  - **Recalcul automatique & raccourcis de date** : tout réglage relance automatiquement le calcul ; boutons rapides **`◀` · `Ce soir` · `▶` · `🌑 Nouvelle Lune`** (calculée 100 % hors-ligne) pour naviguer entre les nuits.
  - Comparez **3 plans alternatifs** diversifiés et ajustez les créneaux directement à la souris en faisant glisser les séparateurs entre deux sessions (ou les bords externes) sur la frise (avec surlignage de la fenêtre dégagée), avec réévaluation instantanée du score.
- **Mode « En direct » & graphique d'altitude interactif** :
  - **Pendant la nuit en cours** : bandeau temps réel indiquant la cible active (ou la transition) et le **prochain événement** (méridien / culmination, changement de cible, lever/coucher de Lune, fin de nuit), avec curseur vertical **« Maintenant »** sur la frise et la courbe d'altitude (ou compte à rebours avant le début de la nuit).
  - Silhouette continue de **votre horizon réel** sur toute la nuit (y compris pendant les transitions), accompagnée des **plages d'azimut/cap** au-dessus de chaque créneau (`NE 56° → N 9°`, `NO 321° → NO 313°`…) et d'un **ruban nuageux horaire** (vert / orange / rouge) sous l'axe du temps.
  - **Survol à la souris** : curseur vertical et infobulle en direct affichant l'heure locale, l'azimut/cap, la hauteur de la cible, la hauteur exacte de l'obstacle à cet azimut (avec la marge disponible), la hauteur de la Lune et la nébulosité horaire prévue.
  - **Vue « Ciel entier 360° »** *(carte polaire Zénith–Horizon, dans Planifier et Catalogue)* : affiche le masque d'horizon réel complet sur 360°, le plancher utile, le méridien, les trajectoires des cibles et de la Lune, un **curseur horaire** (avec **animation ▶/⏸** et bouton **Maintenant**) et le récapitulatif instantané hauteur / azimut / marge au-dessus des obstacles. Bascule **Courbe d'altitude / Ciel entier 360° / Les deux**.
- **Les 7 prochaines nuits** : pour chaque nuit, couverture nuageuse moyenne, illumination de la Lune, heures de nuit noire sans Lune et alerte vent si la nuit dépasse le seuil configuré sur le matériel actif ; la meilleure nuit est mise en avant et un clic la sélectionne.
- **Synthèse lunaire** : bandeau « nuit noire / Lune partielle / nuit lunaire », frise de la nuit (crépuscule, nuit noire, Lune levée), verdict par famille de filtres, types d'objets conseillés ou déconseillés, et **plan en deux phases** sur les nuits mixtes (bouton direct « Appliquer au plan »).
- **Météo astronomique nocturne heure par heure (optionnelle, mise en cache)** : nuages bas, moyens, hauts et total, température et **amplitude thermique nocturne `ΔT`** (alerte de dérive de mise au point dès `ΔT ≥ 4 °C`), écart au point de rosée (**alerte buée** dès `T - T_rosée < 3 °C`), visibilité, rafales (colorées selon le **seuil de vent max du matériel actif**), risque de pluie, **jet-stream en altitude (250–300 hPa)** comme indicateur simple de *seeing* (avec rappel à longue focale), et option **« Aérosols / poussières (CAMS, J+5) »** via Open-Meteo Air Quality (épaisseur optique AOD et poussières en `µg/m³`, repli hors-ligne transparent). **Fenêtre la plus dégagée** de la nuit, **indicateur de fiabilité** comparant 5 modèles (Météo-France, ECMWF, ICON, GFS, UKMO) et option **« Planifier sur la fenêtre dégagée »**. **Hors ligne**, la dernière prévision téléchargée reste utilisée (y compris les jours suivants, pour les nuits qu'elle couvre) au lieu de « Météo indisponible ».
- **Sessions sauvegardées** : enregistrez vos soirées planifiées dans la base SQLite locale, puis **Rouvrez**-les : le programme sauvegardé s'affiche tel quel (créneaux, courbes, détail des cibles) sur sa nuit, son site et son matériel, avec **« Recalculer avec ces cibles »** pour repartir de ses cibles épinglées.

</details>

<details>
<summary><strong>5. Journal d'observations multi-nuits & exports terrain</strong></summary>

- **Suivi de projets & alertes « Fin de saison »** : ajoutez n'importe quelle cible au journal (`À faire`, `En cours`, `Terminé`) avec **autocomplétion catalogue**, fixez un objectif d'intégration (ex. `6 h`) et consignez vos poses par nuit, filtre, temps unitaire et nombre d'images. AstroPlan détecte automatiquement les projets `En cours` qui entrent dans leur **dernier mois favorable** (ou fin de saison proche) depuis votre site et votre horizon, et propose de les **épingler pour ce soir** en un clic (dans *Journal* et dans *Planifier*).
- **Collections & challenges reliés au Journal** *(onglet Journal → « Collections & challenges »)* : suivez automatiquement votre avancement sur 5 parcours (**Débutant — Grands classiques**, **Catalogue Messier**, **Catalogue Caldwell**, **Galaxies incontournables**, **Nébuleuses Sharpless**), filtrez les cibles restantes **visibles ce soir**, et ajoutez-les au Journal ou épinglez-les en un clic.
- **Pont Planifier → Journal** : consignez directement une cible (**« Logger »** sur sa fiche du programme) ou toute une soirée sauvegardée (**« Consigner »** dans *Sessions sauvegardées*) avec date, site, matériel et filtre pré-remplis (et enchaînement automatique sur les sessions multi-cibles).
- **Import FITS rapide** *(bouton « Importer FITS… »)* : sélectionnez des fichiers `.fit`/`.fits`/`.fts`, un dossier entier ou glissez-déposez vos images ; seuls les **en-têtes FITS** sont lus localement (rapide même sur 500 brutes, compatible Raspberry Pi/LAN). Reconnaît les brutes **et** les masters empilés Seestar / Siril (`STACKCNT`/`NCOMBINE`), ignore automatiquement les darks / flats / bias, regroupe par cible, nuit astronomique, filtre et pose unitaire dans un aperçu modifiable avant enregistrement.
- **Export PDF imprimable** : fiche de soirée structurée avec résumé site/matériel/Lune/météo, **graphique vectoriel d'altitude**, paramètres de chaque créneau, filtres recommandés et tableau complet des panneaux de mosaïque.
- **Exports JSON & CSV** : exploitables directement dans un tableur ou des scripts d'automatisation.

</details>

<details>
<summary><strong>6. Thèmes de terrain, mises à jour & diagnostic (`logs.zip`)</strong></summary>

- **4 modes visuels** (alignés sur DriftApp) :
  - **Auto** : bascule automatiquement entre *Jour*, *Crépuscule* et *Nuit* selon la hauteur du Soleil sur votre site.
  - **Nuit** : rouge pur (`G = B = 0`) avec filtre SVG `#night-red` appliqué aux aperçus ciel pour préserver la vision scotopique.
  - **Crép.** *(défaut)* : bois sombre ambré reposant pour les yeux.
  - **Jour** : carnet d'observation clair haute lisibilité.
- **Polices auto-hébergées** (`IBM Plex Sans` & `JetBrains Mono`) : rendu identique même sans Internet.
- **Mises à jour intégrées (`↻ MAJ`)** : détecte les nouvelles releases GitHub et permet de mettre à jour en un clic (lorsque l'installation provient d'un clone Git).
- **Diagnostic en un clic (`↓ Logs`)** : enregistre en continu (avec rotation disque limitée) les requêtes API, les erreurs serveur, les actions UI et les erreurs navigateur, et génère une archive `astroplan-logs-YYYYMMDD-HHMMSS.zip` prête à partager.

</details>

---

## Installation & démarrage rapide

### 1. Installer les trois outils nécessaires (une seule fois)

| Outil | Windows | macOS | Linux (Debian/Ubuntu) |
|---|---|---|---|
| **Git** | [git-scm.com](https://git-scm.com/download/win) | `xcode-select --install` | `sudo apt install git` |
| **[uv](https://docs.astral.sh/uv/getting-started/installation/)** | `powershell -c "irm https://astral.sh/uv/install.ps1 \| iex"` | `curl -LsSf https://astral.sh/uv/install.sh \| sh` | `curl -LsSf https://astral.sh/uv/install.sh \| sh` |
| **Node.js 20+** | [nodejs.org](https://nodejs.org) (version LTS) | [nodejs.org](https://nodejs.org) ou `brew install node` | [nodejs.org](https://nodejs.org) |

Inutile d'installer Python : `uv` télécharge automatiquement la bonne version (3.12+).
Fermez puis rouvrez le terminal après ces installations.

### 2. Installer AstroPlan

Dans un terminal (PowerShell sous Windows) :

```bash
git clone https://github.com/jpokinter87/AstroPlan.git
cd AstroPlan
uv sync
cd frontend
npm ci
npm run build
cd ..
```

> Utilisez bien `npm ci` (et non `npm install`) : il ne modifie pas `package-lock.json`, sans quoi le dépôt serait « modifié localement » et le bouton **↻ MAJ** refuserait la mise à jour.

### 3. Lancer AstroPlan

```bash
uv run astroplan
```

Le navigateur s'ouvre sur **http://127.0.0.1:8765**. Pour arrêter : `Ctrl+C` dans le terminal.
Les fois suivantes, il suffit de se placer dans le dossier `AstroPlan` et de relancer `uv run astroplan`.

#### Raccourci sur le bureau avec icône (macOS, Linux, Windows)

Pour lancer AstroPlan d'un double-clic, exécutez **une seule fois**, depuis le dossier `AstroPlan` :

- **macOS** (`AstroPlan.command` sur le Bureau avec icône) :
  ```bash
  bash scripts/creer_raccourci_macos.sh
  ```
- **Linux** (`AstroPlan.desktop` sur le Bureau + menu d'applications avec icône) :
  ```bash
  bash scripts/creer_raccourci_linux.sh
  ```
- **Windows** (`AstroPlan.lnk` sur le Bureau + menu Démarrer avec icône, dans PowerShell) :
  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts\creer_raccourci_windows.ps1
  ```

Double-cliquez sur l'icône **AstroPlan** : le terminal s'ouvre, lance AstroPlan puis le navigateur. Fermer cette fenêtre de terminal arrête AstroPlan. Si AstroPlan tourne déjà, le raccourci ouvre simplement le navigateur. Si vous déplacez le dossier `AstroPlan`, relancez la commande ci-dessus.

**AstroPlan installé sur un Raspberry Pi** (service permanent, par ex. via DriftApp) :

- **Sur le bureau du Pi** : `bash ~/AstroPlan/scripts/creer_raccourci_linux.sh`. Le service tournant déjà, le raccourci ouvre AstroPlan dans sa propre fenêtre (Chromium en mode application, sinon une instance Firefox séparée), sans toucher au kiosque DriftApp.
- **Sur un Mac du réseau** : depuis le dossier `AstroPlan` du Mac, `bash scripts/creer_raccourci_macos.sh <adresse du Pi>` (ex. `192.168.1.71`) crée `AstroPlan.webloc` sur le Bureau, avec l'icône : un double-clic ouvre AstroPlan du Pi dans le navigateur. Variante sans script (macOS 14 ou plus) : ouvrir `http://<adresse du Pi>:8765` dans Safari, puis **Fichier → Ajouter au Dock**.

### 4. Mettre à jour

Cliquez sur **↻ MAJ** dans l'application, puis **arrêtez AstroPlan (`Ctrl+C`) et relancez `uv run astroplan`** : tant que le serveur n'est pas relancé, l'interface affiche « Redémarrage d'AstroPlan nécessaire ».
Vos données (sites, matériel, journal) restent dans `AstroPlan/data/` et ne sont pas touchées.

#### AstroPlan installé en service (démarrage automatique)

Sur une machine qui tourne en permanence (par exemple le Raspberry Pi d'un observatoire),
AstroPlan peut être lancé par un service (systemd avec `Restart=always`). Définir alors
`ASTROPLAN_RESTART_AFTER_UPDATE=1` dans l'environnement du service : après **↻ MAJ**,
AstroPlan s'arrête proprement, le service le relance dans la nouvelle version et la page se
recharge toute seule. Sans cette variable, rien ne change (relance manuelle).

### Options de lancement utiles

```bash
# Changer le port ou le dossier des données locales, sans ouvrir le navigateur
uv run astroplan --host 127.0.0.1 --port 8765 --data-dir ./data --no-browser
```

```bash
# Ouvrir AstroPlan depuis une tablette ou un autre appareil du réseau local
uv run astroplan --host 0.0.0.0
# Adresse IP locale et nom de la machine acceptés d'office ; pour une autre adresse :
uv run astroplan --host 0.0.0.0 --allowed-host 192.168.1.20 --allowed-host monpc.local
```

> ⚠️ Sur le réseau local, AstroPlan n'a pas d'authentification : n'utilisez `--host 0.0.0.0` que sur un réseau de confiance.

> Toutes vos données (base SQLite `astroplan.db`, cache DSS/météo et journaux rotatifs) sont stockées localement dans `./data/`.
> Note : AstroPlan est distribué sous forme de dépôt Git (`uv run astroplan` après `npm run build` dans `frontend/`), et non sous forme de wheel PyPI autonome (les fichiers statiques `frontend/dist` ne sont pas embarqués dans la wheel).

---

## Application Android

AstroPlan existe aussi en application Android, **autonome** : le même moteur de calcul tourne
sur le téléphone, sans PC ni Internet sur le terrain.

| Onglet | Ce qu'on y trouve |
| :--- | :--- |
| **Ce soir** | Programme de 1 à 4 cibles (3 alternatives), actions directes sur chaque cible (**★ Épingler**, **↻ Remplacer**, **✕ Exclure** avec puces réversibles), raccourci **🌑 Nouvelle Lune** dans la date, **mode « En direct »** (bandeau temps réel + curseur « Maintenant » sur la frise et la courbe), **ruban nuageux horaire** sous la courbe d'altitude au doigt, options (constellations, le plus loin possible de la Lune, pose réalisable dans la nuit…), frise ajustable ; **météo** de la nuit (bandeau, détail heure par heure, 7 prochaines nuits) et bouton **« ☁ Fenêtre dégagée »** ; bouton **« Sessions »** pour sauvegarder et rouvrir un programme. |
| **Cibles** | Catalogue complet avec recherche, filtres (Visibles, Débutant, Mon ciel, Saison, type, constellation, direction…), tri par distance à la Lune ou par pose réalisable cette nuit, fiche (temps de pose et créneau conseillés), photo plein écran et **aperçu de cadrage** (bouton « Cadrage » de la fiche, aussi depuis *Ce soir*). |
| **Réglages** | Sites (GPS, horizon au doigt, importé ou **relevé au viseur**), matériel, échange de configuration avec le PC, thème, journaux. |

**Météo sans réseau** : chaque ouverture avec Internet télécharge la prévision des 7 nuits du
site ; sur le terrain sans réseau, la dernière prévision reste affichée avec son heure
(« Prévision de 14:10, il y a 4 h · hors ligne »).

**Sessions sauvegardées** : le programme affiché se garde dans le téléphone (nom proposé,
modifiable) ; **Rouvrir** le réaffiche tel quel, même hors ligne et même si la date ou les
options ont changé entre-temps, et **« Recalculer avec ces cibles »** repart de ses cibles.
Les sessions du téléphone et celles du PC restent séparées.

**Cadrage et mosaïque** : le bouton **« Cadrage »** de la fiche d'une cible montre, sur l'image
du ciel DSS2, le champ du matériel choisi et les panneaux de la mosaïque (bascule Mosaïque /
Champ natif, pincer pour zoomer), avec les coordonnées J2000 des panneaux. L'orientation du
capteur se règle (Auto, Paysage, Portrait ou angle ASIAIR) et reste mémorisée pour ce matériel
et cette cible ; le programme de *Ce soir* la reprend. Les images du ciel des cibles du programme
sont téléchargées dès qu'il est calculé avec Internet : sur le terrain, le cadrage s'affiche
hors ligne.

**Relever l'horizon au viseur** : dans la fiche d'un site, **« Relever au viseur »** ouvre la
caméra du téléphone en plein écran, depuis l'emplacement du trépied. On cale d'abord l'azimut
sur une référence (son ombre de jour, la Lune ou la Polaire de nuit, un repère dont on connaît
l'azimut par temps couvert), puis on vise un point de départ net, on touche **« Démarrer le
tracé »** et l'on suit avec la croix le haut des toits et des arbres en tournant sur soi,
jusqu'à **« Arrêter le tracé »**. Le gyroscope suit la rotation, l'inclinaison donne la
hauteur ; **« Refermer »** (en revisant le point de départ du tracé, sans astre) mesure et
corrige la dérive du tour : les relevés refermés concordent à 1 ou 2° près en azimut. Les astres sont calculés depuis la position GPS
du téléphone, reprise dans la fiche si le site n'en avait pas ou en est loin. Le relevé est lissé (les à-coups de la main sont effacés). Seuls les azimuts parcourus remplacent l'horizon
de la fiche, à vérifier puis enregistrer. Sans gyroscope, la boussole prend le relais (précision
réduite, environ 3°).

Pas encore sur le téléphone : journal, exports.

### Installer l'application

Android 8 ou plus récent. L'application n'est pas sur le Play Store : on l'installe depuis
GitHub.

1. Sur le téléphone, ouvrir **https://github.com/jpokinter87/AstroPlan/releases/latest** et
   toucher le fichier **`astroplan-X.Y.Z.apk`** pour le télécharger.
2. Ouvrir le fichier téléchargé. Android demande la première fois d'**autoriser le navigateur
   à installer des applications** (*sources inconnues*) : accepter, puis revenir et
   **Installer**. Si Play Protect avertit d'une application inconnue, choisir **Installer
   quand même**.
3. Au premier lancement, le moteur démarre en quelques secondes. Un site et un matériel
   d'exemple sont prêts.

Pour retrouver ses sites et son matériel du PC : sur le PC, page **Sites → Exporter…** ;
envoyer le fichier au téléphone (mail, messagerie…) ; sur le téléphone, **Réglages →
Configuration → Importer**.

### Mettre à jour

Quand une nouvelle version est publiée, une bannière la propose au lancement (téléphone
connecté) : **Télécharger**, puis installer le fichier par-dessus. Sites et matériel sont
conservés.

> Une version d'essai antérieure à la 0.47.0 ne se met pas à jour par-dessus (signature
> différente) : exporter la configuration, désinstaller, installer la nouvelle version,
> réimporter.

### Remonter un bug

**Réglages → Assistance → Partager les journaux…** : même archive que `↓ Logs` sur PC
(voir ci-dessous), à envoyer par mail ou messagerie.

---

## Guide des testeurs : remonter un bug (`↓ Logs`)

Si vous rencontrez un comportement inattendu, un cadrage bizarre ou une erreur pendant vos tests :

1. Cliquez simplement sur le bouton **`↓ Logs`** en haut à droite de l'interface (juste à côté de `↻ MAJ`).
2. Un fichier **`astroplan-logs-YYYYMMDD-HHMMSS.zip`** est immédiatement téléchargé.
3. Transmettez ce fichier `.zip` accompagné de 2 ou 3 lignes expliquant ce que vous faisiez (et éventuellement une capture d'écran).

**Que contient cette archive ?**
- `environment.json` : version d'AstroPlan, OS, Python, état du cache.
- `state_snapshot.json` : vos sites (coordonnées GPS arrondies à 0,1° pour la confidentialité), horizons et configurations matériel (pour reproduire exactement votre cadrage et vos calculs).
- `logs/backend.jsonl` & `logs/frontend.jsonl` : historique technique récent des requêtes, actions UI et erreurs éventuelles (coordonnées également arrondies à 0,1°, villes recherchées masquées).
- Aucun mot de passe ni aucun fichier personnel hors AstroPlan n'est inclus.

---

## Développement, tests & versionning

### Mode développement (hot-reload)

```bash
# Terminal 1 : API FastAPI sur le port 8765
uv run astroplan --no-browser

# Terminal 2 : serveur Vite (proxy /api -> :8765)
cd frontend && npm run dev
```

### Qualité & suite de tests

```bash
uv sync --extra dev
uv run --extra dev ruff format --check src tests scripts
uv run --extra dev ruff check src tests scripts
uv run --extra dev mypy src
uv run --extra dev pytest
cd frontend && npm run build && npm test
```

### API d'intégration : cibles libres par AD/Déc (DriftApp)

`POST /api/planner/plan` accepte, en plus de `pinned_target_ids`, jusqu'à 4 cibles
**hors catalogue** données par leurs coordonnées J2000 :

```json
"pinned_free_targets": [
  {"name": "PN MWP 1", "ra_deg": 319.283, "dec_deg": 46.717,
   "object_type": "PN", "major_axis_arcmin": 10.0}
]
```

- `object_type` (défaut `MIX`) et `major_axis_arcmin` (défaut 10′, au plus 720′) sont facultatifs.
- Un nom connu du catalogue reprend sa fiche **si** elle se trouve à moins de max(1°, grand axe)
  des coordonnées données ; un simple alias d'un objet éloigné reste une cible libre, et
  l'identifiant exact d'une fiche éloignée est refusé (`400`), comme deux cibles libres
  différentes portant le même nom.
- Pour réajuster un tel plan, `POST /api/planner/evaluate` accepte les mêmes cibles dans
  `free_targets`.
- Les champs de l'API lus par DriftApp sont figés par `tests/api/test_contrat_driftapp.py` :
  s'il échoue, garder l'ancien champ ou adapter DriftApp d'abord.

### Manuel d'utilisation en PDF

Après toute modification de `docs/manuel-utilisation.md`, régénérez la version PDF :

```bash
uv run --with fpdf2 python scripts/manuel_pdf.py
```

### Versionning automatique (SemVer)

Le dépôt inclut un hook Git `.githooks/post-commit` (`git config core.hooksPath .githooks`) et un workflow GitHub Actions (`.github/workflows/release.yml`) :
- `fix:` / `perf:` / `refactor:` → incrémente `PATCH` (`vX.Y.Z+1`)
- `feat:` → incrémente `MINOR` (`vX.Y+1.0`)
- `feat!:` ou `BREAKING CHANGE` → incrémente `MAJOR` (`vX+1.0.0`)
- Mise à jour automatique de `pyproject.toml`, `frontend/package.json`, `CHANGELOG.md` et `uv.lock` en local ; le tag Git et la publication de la release GitHub sont créés par `.github/workflows/release.yml` au `git push`.

---

## Confidentialité et accès réseau

Tous les calculs restent locaux. Les seuls appels réseau sont optionnels, et le repli hors ligne est propre :

- **Météo** (Open-Meteo, et Open-Meteo Air Quality uniquement si l'option *Aérosols / poussières* est cochée) : coordonnées du site, à 4 décimales.
- **Éléments orbitaux des comètes** (Minor Planet Center `Soft00Cmt.txt`) : téléchargés uniquement lorsque vous cliquez sur « Importer / MAJ depuis MPC » (aucune donnée personnelle envoyée) ; tous les calculs de position, magnitude et visibilité sont ensuite 100 % hors-ligne.
- **Aperçus du ciel réel & relevés HD** (CDS `hips2fits` : DSS2, Pan-STARRS1, DESI Legacy Survey) : coordonnées de la cible, jamais celles du site ; mis en cache sur disque.
- **Photos libres de droits** (Wikipédia / Wikimedia Commons) : uniquement l'identifiant de la cible, à l'affichage de sa miniature (*Planifier*, *Catalogue*) ou au clic sur « Photo HD » ; l'image et ses métadonnées (auteur, licence) sont mises en cache localement, et une cible déjà affichée n'est plus redemandée.
- **Recherche de ville** (géocodage Open-Meteo, page Sites) : uniquement le texte saisi, et seulement quand vous cliquez sur « Chercher ».
- **Carte** (tuiles OpenStreetMap, page Sites) : chargée uniquement quand vous ouvrez « Choisir sur la carte » ; aucune tuile n'est demandée sinon.
- **« Ma position »** : géolocalisation du navigateur, lue localement et jamais transmise.
- **Application Android** : mêmes services que ci-dessus (miniatures, photos, recherche de
  ville ; position GPS lue sur le téléphone et jamais transmise), plus, au lancement, la
  lecture de la dernière version publiée sur GitHub (aucune donnée envoyée). Sites,
  matériel et journaux restent dans le téléphone.

---

## Crédits données astronomiques

- **Catalogue DSO** : [OpenNGC](https://github.com/mattiaverga/OpenNGC) (CC-BY-SA-4.0) et catalogue DSO [Stellarium](https://github.com/Stellarium/stellarium) v3.23, enrichis d'une sélection curatée de 1 285 objets en français.
- **Aperçus ciel réel & relevés HD** *(en ligne, optionnel)* : CDS Strasbourg — service `hips2fits` (DSS2 color, Pan-STARRS1 DR1, DESI Legacy Surveys DR10).
- **Photos HD libres de droits** *(en ligne, optionnel)* : [Wikimedia Commons](https://commons.wikimedia.org/) / Wikipédia (licences libres CC-BY, CC-BY-SA et domaine public NASA/ESA/ESO, crédit affiché sous chaque photo).
- **Météo nocturne** *(en ligne, optionnel)* : [Open-Meteo](https://open-meteo.com/).
- **Recherche de ville** *(en ligne, optionnel)* : [Open-Meteo Geocoding](https://open-meteo.com/en/docs/geocoding-api) (données GeoNames).
- **Carte** *(en ligne, optionnel)* : [Leaflet](https://leafletjs.com/) et tuiles © [contributeurs OpenStreetMap](https://www.openstreetmap.org/copyright).

Licences des données et ressources embarquées (OpenNGC, Stellarium, polices DejaVu) : voir [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md).
