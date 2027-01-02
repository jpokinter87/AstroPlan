# Manuel d'utilisation d'AstroPlan

AstroPlan vous aide à répondre à deux questions avant une séance d'astrophotographie :

1. **Est-ce que ça vaut la peine de sortir ce soir ?** (nuages, Lune, meilleure nuit de la semaine)
2. **Quoi photographier, dans quel ordre et avec quels réglages ?** (cibles visibles au-dessus
   de *votre* horizon, adaptées à *votre* matériel et à *votre* ciel)

Tout fonctionne sur votre ordinateur (et sur votre téléphone Android) : pas de compte, pas d'abonnement, et les calculs se font
même sans Internet. Ce manuel vous guide pas à pas, de l'installation à votre première soirée.

> Ce manuel existe aussi en [version PDF imprimable](manuel-utilisation.pdf).

---

## Sommaire

1. [Installer AstroPlan (une seule fois)](#1-installer-astroplan-une-seule-fois)
2. [Lancer, arrêter, mettre à jour](#2-lancer-arrêter-mettre-à-jour)
3. [Découvrir l'écran](#3-découvrir-lécran)
4. [Étape 1 : déclarer votre site d'observation](#4-étape-1--déclarer-votre-site-dobservation)
5. [Étape 2 : déclarer votre matériel](#5-étape-2--déclarer-votre-matériel)
6. [Étape 3 : est-ce que je sors ce soir ?](#6-étape-3--est-ce-que-je-sors-ce-soir-)
7. [Étape 4 : préparer la soirée](#7-étape-4--préparer-la-soirée)
8. [Choisir ses cibles dans le Catalogue](#8-choisir-ses-cibles-dans-le-catalogue)
9. [Suivre ses projets dans le Journal](#9-suivre-ses-projets-dans-le-journal)
10. [Sur le terrain](#10-sur-le-terrain)
11. [AstroPlan sur le téléphone (Android)](#11-astroplan-sur-le-téléphone-android), dont [Relever l'horizon au viseur](#relever-lhorizon-au-viseur)
12. [En cas de problème](#12-en-cas-de-problème)
13. [Petit lexique](#13-petit-lexique)

---

## 1. Installer AstroPlan (une seule fois)

Il vous faut trois outils gratuits : **Git**, **uv** et **Node.js** (version 20 ou plus). Les liens
et commandes pour Windows, macOS et Linux sont dans le
[README, section Installation](../README.md#installation--démarrage-rapide). Python n'est pas
nécessaire : `uv` s'en charge.

Une fois ces outils installés, **fermez et rouvrez le terminal** (PowerShell sous Windows), puis
tapez :

```bash
git clone https://github.com/jpokinter87/AstroPlan.git
cd AstroPlan
uv sync
cd frontend
npm ci
npm run build
cd ..
```

> Tapez bien `npm ci`, pas `npm install` : sinon le bouton de mise à jour refusera plus tard de
> fonctionner.

### Créer un raccourci de lancement avec icône (recommandé)

Pour lancer AstroPlan d'un simple double-clic depuis votre bureau (sans avoir à rouvrir le terminal
et retaper la commande à chaque fois), exécutez **une seule fois** depuis le dossier `AstroPlan` la
commande correspondant à votre système :

- **macOS** (crée **AstroPlan.command** sur le Bureau avec l'icône AstroPlan) :

```bash
bash scripts/creer_raccourci_macos.sh
```

- **Linux** (crée **AstroPlan.desktop** sur le Bureau et dans le menu d'applications avec l'icône) :

```bash
bash scripts/creer_raccourci_linux.sh
```

- **Windows** (dans PowerShell — crée **AstroPlan.lnk** sur le Bureau et dans le menu Démarrer avec l'icône) :

```powershell
powershell -ExecutionPolicy Bypass -File scripts\creer_raccourci_windows.ps1
```

Au double-clic sur l'icône **AstroPlan**, le terminal s'ouvre, démarre le serveur local puis ouvre
automatiquement votre navigateur. Fermer cette fenêtre de terminal arrête AstroPlan. Si AstroPlan
tourne déjà, le raccourci ouvre simplement le navigateur.

> Sous Linux (GNOME / Ubuntu), lors du tout premier lancement depuis le bureau, faites un clic droit
> sur l'icône puis **Autoriser le lancement** si le système vous le demande. Si vous déplacez le
> dossier `AstroPlan`, relancez simplement le script ci-dessus.

**AstroPlan installé sur un Raspberry Pi** (il tourne en permanence, par exemple installé avec
DriftApp) :

- **Sur le bureau du Pi** : tapez une fois `bash ~/AstroPlan/scripts/creer_raccourci_linux.sh`.
  Comme AstroPlan tourne déjà, le raccourci ouvre AstroPlan dans sa propre fenêtre, à côté du
  tableau de bord DriftApp en plein écran.
- **Sur un Mac du réseau** : dans le Terminal, depuis le dossier `AstroPlan` du Mac, tapez une fois
  la commande suivie de l'adresse du Pi, par exemple
  `bash scripts/creer_raccourci_macos.sh 192.168.1.71`. Une icône **AstroPlan** apparaît sur le
  Bureau : un double-clic ouvre AstroPlan du Pi dans le navigateur, sans fenêtre de Terminal.
  Variante sans script (macOS 14 Sonoma ou plus) : ouvrez `http://192.168.1.71:8765` dans Safari,
  puis menu **Fichier → Ajouter au Dock**.

## 2. Lancer, arrêter, mettre à jour

| Je veux… | Je fais… |
|---|---|
| **Lancer** AstroPlan | Dans le dossier `AstroPlan`, tapez `uv run astroplan`. Le navigateur s'ouvre tout seul sur http://127.0.0.1:8765. |
| **Arrêter** AstroPlan | `Ctrl+C` dans le terminal où il tourne. |
| **Mettre à jour** | Cliquez sur **↻ MAJ** en haut à droite, puis **arrêtez et relancez** AstroPlan. |
| Un **raccourci** avec icône sur le bureau | Une seule fois depuis `AstroPlan` : **macOS** `bash scripts/creer_raccourci_macos.sh` · **Linux** `bash scripts/creer_raccourci_linux.sh` · **Windows** (PowerShell) `powershell -ExecutionPolicy Bypass -File scripts\creer_raccourci_windows.ps1`. |

Vos sites, votre matériel et votre journal sont conservés dans le dossier `AstroPlan/data/`. Les
mises à jour n'y touchent pas.

> **Important après une mise à jour :** tant que vous n'avez pas relancé AstroPlan, la page
> affiche « Redémarrage d'AstroPlan nécessaire ». C'est normal : arrêtez (`Ctrl+C`), relancez
> `uv run astroplan`, puis rechargez la page.

> **AstroPlan installé en service** (par exemple à demeure sur le Raspberry Pi d'un
> observatoire, avec la variable `ASTROPLAN_RESTART_AFTER_UPDATE=1`) : rien à relancer. Après
> **↻ MAJ**, AstroPlan redémarre tout seul et la page se recharge d'elle-même.

## 3. Découvrir l'écran

En haut de la page :

- **Les onglets** : *Planifier*, *Catalogue*, *Sites & Horizons*, *Matériel*, *Journal*.
- **Les thèmes** : *Auto*, *Nuit* (tout en rouge, pour préserver votre vision nocturne),
  *Crép.* (le thème par défaut, sombre et doux) et *Jour*. *Auto* change de thème selon la
  hauteur du Soleil.
- **↓ Logs** : télécharge un fichier de diagnostic à joindre si vous signalez un problème.
- **↻ MAJ** : met AstroPlan à jour quand une nouvelle version est disponible.

![L'écran d'AstroPlan : les onglets en haut, les thèmes et les boutons ↓ Logs et ↻ MAJ à droite](images/manuel/ecran-general.png)

Au premier lancement, AstroPlan crée un site d'exemple (« Mon jardin ») et un matériel d'exemple
(une lunette de 80 mm). Vous pouvez tester tout de suite avec eux, puis les remplacer par les
vôtres.

## 4. Étape 1 : déclarer votre site d'observation

Onglet **Sites & Horizons**, bouton **+ Nouveau**. Un nouveau site part **sans coordonnées et
avec un horizon vide** : renseignez sa position (ci-dessous), sinon **Enregistrer** est refusé
(« Position du site manquante »), puis donnez-lui son propre horizon.

![Sites & Horizons : coordonnées, recherche de ville, carte et qualité du ciel](images/manuel/site-configuration.png)

### Où êtes-vous ?

Trois façons de remplir latitude, longitude et altitude, au choix :

- **⌖ Ma position** : utilise la localisation de votre ordinateur ou tablette (le navigateur vous
  demandera l'autorisation).
- **Rechercher une ville** : tapez le nom, cliquez sur **Chercher**, puis choisissez la bonne
  ville dans la liste.
- **Choisir sur la carte** : ouvre une carte (la France entière tant que le site n'a pas de
  position) ; cliquez à l'endroit exact où vous installez votre matériel.

Le fuseau horaire est détecté automatiquement à l'enregistrement.

### Quelle qualité de ciel ?

Choisissez le mot qui décrit le mieux votre ciel :

| Choix | Votre ciel ressemble à… |
|---|---|
| **Ville** | centre-ville, éclairage public direct, Voie lactée invisible |
| **Périurbain** | banlieue ou bourg, halo lumineux, Voie lactée à peine devinée |
| **Campagne** | quelques halos à l'horizon, Voie lactée bien visible |
| **Ciel noir** | site isolé, aucune lumière, Voie lactée très contrastée |

Ce choix règle la **classe de Bortle**, une échelle de 1 (ciel parfait) à 9 (centre-ville). Si
vous connaissez la valeur exacte, vous pouvez l'ajuster dans le champ numérique.

### Quelle hauteur minimale ?

**Altitude minimale utile** : en dessous de cette hauteur, l'image est trop dégradée par
l'atmosphère. 20° est une bonne valeur de départ.

### Dessiner votre horizon (fortement conseillé)

C'est ce qui rend AstroPlan précis : il ne vous proposera que ce qui passe **au-dessus de vos
arbres, toits et murs**.

- **Le plus rapide — Depuis une photo panoramique 360°** : cliquez sur **Depuis photo 360°** et
  importez une photo panoramique prise de jour depuis l'emplacement de votre trépied.
  **Importez la photo originale** sortie de l'appareil (câble USB, Google Photos en qualité
  d'origine, partage de fichier) : une photo transmise par WhatsApp, Messenger ou un e-mail
  « réduit » est recompressée et perd ses métadonnées (projection, échelle, orientation).
  - **Photo Sphère 360°×180°** (recommandé : Google Photo Sphere, caméra 360°) : l'échelle
    verticale (`−90°` à `+90°`) est exacte et les métadonnées `XMP GPano` sont lues automatiquement ;
    il suffit d'indiquer un repère cardinal (Nord, Sud, Est ou Ouest).
  - **Panorama smartphone 360°** : placez la ligne d'horizon `0°` au niveau du téléphone (un
    repère lointain à cette hauteur doit tomber dessus). L'échelle verticale est **calculée
    automatiquement** à partir du tour complet, quel que soit l'objectif ; vous pouvez l'affiner
    en cliquant sur un sommet de hauteur connue.
  - **Panorama qui fait plus d'un tour** (même décor au début et à la fin) : AstroPlan le
    **recadre automatiquement à 360°** et l'annonce. Vérifiez ou ajustez avec l'outil
    **Recadrer 360°** (faites glisser les deux bords) ; **Photo entière** annule le recadrage.
    Recadrez avant de caler le Nord.
  - Si un obstacle (grand arbre…) **dépasse le haut de la photo**, un avertissement l'indique :
    sa hauteur réelle est supérieure au profil, rehaussez ce secteur à la main dans le masque.
  - Le Nord n'est pas enregistré dans les panoramas smartphone : calez-le avec **Caler un
    repère cardinal** (astuce : commencez le panorama face au Nord).
  - AstroPlan détecte automatiquement la limite ciel/obstacles (curseur de sensibilité, mode ciel
    bleu ou couvert), permet de **retoucher la courbe directement à la souris sur la photo**, puis
    génère un profil simplifié avec marge de sécurité (`+2°` par défaut). La photo est traitée
    uniquement dans votre navigateur (jamais envoyée ni stockée).
- **Sur place, avec le viseur du téléphone Android** : la caméra du téléphone suit le haut de vos
  obstacles pendant que vous tournez sur vous-même à l'emplacement du trépied, sans photo ni
  relevé à la main. Le pas à pas est au chapitre 11,
  [Relever l'horizon au viseur](#relever-lhorizon-au-viseur). Pour utiliser ensuite cet horizon
  sur le PC, exportez la configuration du téléphone et importez-la sur le PC (voir
  [Recopier sa configuration sur un autre appareil](#recopier-sa-configuration-sur-un-autre-appareil)).
- **Manuel sur le graphique** : **cliquez** pour ajouter un obstacle, **glissez** un point pour
  l'ajuster, **clic droit** pour le supprimer.
- **Importer un fichier** avec **Importer horizon** :
  - un fichier `.hrz` venu de Stellarium, N.I.N.A. ou KStars ;
  - un relevé noté dans un tableur, enregistré en `.xlsx` (Excel, LibreOffice) ou en `.csv`. Les
    azimuts et les hauteurs (en degrés) peuvent être en lignes (une ligne « Azimut », une ligne
    « Hauteur ») ou en colonnes (un point par ligne), avec ou sans titres. Les cases vides sont
    ignorées ; dans un `.csv`, la virgule décimale (`12,5`) est acceptée.
- **Simplifier** un horizon trop chargé en points (relevé au viseur, fichier importé) : choisissez
  la finesse (**Haute précision**, **Équilibrée** recommandée, **Compacte**) puis cliquez
  **Simplifier**. Les petits pics isolés de 1 ou 2° (tremblement, bruit) sont effacés, les vraies
  marches (toit, haie) sont gardées, et les points qui n'apportent rien sont retirés ; le message
  indique le nombre de points avant et après. Rien n'est changé tant que vous n'avez pas
  enregistré : pour annuler, n'enregistrez pas. Un obstacle très étroit (poteau de moins de 3°)
  peut disparaître : rehaussez-le à la main si besoin.

![Le masque d'horizon : chaque point est un obstacle ; la ligne pointillée est l'altitude minimale utile](images/manuel/site-horizon.png)

Astuce : debout à l'emplacement de votre trépied, repérez la hauteur des obstacles dans chaque
direction (N, NE, E…). Un poing tendu à bout de bras couvre environ 10°.

Cliquez sur **Enregistrer**. Cochez **Définir comme site par défaut** pour qu'AstroPlan
l'utilise d'office.

### Recopier sa configuration sur un autre appareil

Sous la liste des sites, **Échanger la configuration** :

- **Exporter…** enregistre un fichier `astroplan-config-AAAAMMJJ.json` qui contient vos sites
  (horizons compris), votre matériel, les orientations du capteur mémorisées et vos choix par
  défaut.
- **Importer…**, sur l'autre AstroPlan, lit ce fichier et affiche d'abord ce qui va changer
  (« Sites : 2 nouveaux… »). Rien n'est écrit avant d'avoir cliqué sur **Importer**.
- L'import **ne supprime jamais rien** : un site déjà importé une fois est mis à jour, vos
  autres sites restent. Supprimez à la main ceux qui ne servent plus (par exemple le site
  d'exemple).

## 5. Étape 2 : déclarer votre matériel

Onglet **Matériel**, bouton **+ Nouveau** (ou modifiez le matériel d'exemple).

1. **Préréglages rapides** : choisissez votre optique et votre caméra, **ou** directement votre
   smartscope (Seestar, Dwarf, Vespera, Draco). Tout se remplit tout seul.
2. Vérifiez les valeurs : focale, diamètre, réducteur éventuel, taille du capteur.
3. Cochez vos **filtres possédés** : AstroPlan s'en sert pour ses conseils.
4. *(Optionnel)* Indiquez un **Vent / rafales max (km/h)** propre à ce matériel (par exemple
   `15–20 km/h` pour un Newton ou un SCT à longue focale, `25–30 km/h` pour une lunette courte).
   Laissé vide, AstroPlan applique des seuils génériques.
5. **Enregistrer**.

![Matériel : préréglages rapides, paramètres optiques et filtres possédés](images/manuel/materiel.png)

AstroPlan affiche alors votre **champ de vision** et votre **échantillonnage**. Vous pouvez
enregistrer plusieurs configurations et passer de l'une à l'autre depuis n'importe quel onglet.

## 6. Étape 3 : est-ce que je sors ce soir ?

Onglet **Planifier**. Cliquez sur le bloc dépliable **Météo & conditions nocturnes** (replié par
défaut pour alléger l'écran, avec un résumé nuages / fenêtre dégagée / Lune toujours visible) : il
regroupe trois sous-blocs eux aussi repliables individuellement (votre choix ouvert/replié est
mémorisé automatiquement sur chaque bloc de l'application) :

![Météo & conditions nocturnes déplié : 7 nuits, bandeau de la Lune et météo heure par heure](images/manuel/meteo-conditions.png)

### Les 7 prochaines nuits

Pour chaque nuit : la couverture nuageuse prévue, l'illumination de la Lune, le nombre
d'**heures sans Lune** et, si vous avez défini une limite de vent sur votre matériel, un badge
signalant les nuits trop venteuses. La **meilleure nuit** est mise en avant. **Cliquez sur une
nuit** pour la sélectionner : tout le reste de la page se recalcule pour cette date.

Sans Internet, AstroPlan reprend la dernière prévision téléchargée, même de la veille. S'il n'en
a aucune, la météo est absente mais la Lune et la durée de nuit noire restent affichées.

### Le bandeau de la Lune

Il résume la nuit en une phrase, par exemple « Lune partielle : objets faibles pendant les heures
sans Lune, bande étroite sinon ». Cliquez sur **Détails** pour voir :

- la frise de la nuit (crépuscule, nuit noire, Lune levée) ;
- quels filtres conviennent ce soir (large bande, bi-bande, Hα, OIII) ;
- les types d'objets conseillés ou déconseillés ;
- sur une nuit à Lune partielle (premier ou dernier quartier), une **stratégie mixte en deux
  phases** (*Lune levée* → bande étroite / amas ; *sans Lune* → galaxies et objets faibles) avec
  un bouton **Appliquer au plan**.

### La météo heure par heure

Une grille colorée (vert = favorable, rouge = défavorable) : nuages bas, moyens et hauts,
température, écart au point de rosée (risque de **buée** s'il est faible), visibilité, rafales
de vent (colorées selon le **seuil de vent max** de votre matériel s'il est renseigné), risque
de pluie et **jet-stream en altitude (250–300 hPa)**. AstroPlan met aussi en évidence :

- la **fenêtre la plus dégagée** de la nuit ;
- l'**indicateur de *seeing*** déduit du jet-stream (calme ≤ 70 km/h, modéré ≤ 125 km/h,
  turbulent au-delà, avec un rappel si votre échantillonnage est fin à longue focale) ;
- l'**amplitude thermique nocturne (`ΔT`)** : dès `4 °C` d'écart dans la nuit, un badge conseille
  de **refaire la mise au point** en cours de séance ;
- en option (case **« Aérosols / poussières (CAMS, J+5) »**), l'**épaisseur optique des aérosols
  (AOD)** et les **poussières (`µg/m³`)** via Open-Meteo Air Quality, utiles pour repérer brumes
  d'altitude et poussières sahariennes (repli propre hors ligne ou au-delà de J+5).

### La prévision est-elle fiable ?

AstroPlan compare la couverture nuageuse de la nuit selon cinq modèles météo (Météo-France,
ECMWF, ICON, GFS, UKMO). Un badge l'indique dans l'encadré **Météo nocturne** et dans le résumé
du bloc **Météo & conditions nocturnes** :

- **Prévision fiable** (vert) : les modèles sont d'accord.
- **Prévision à confirmer** (orange) : ils le sont en partie, restez prudent.
- **Prévision incertaine** (rouge) : certains annoncent un ciel dégagé, d'autres un ciel couvert.
  C'est fréquent en hiver avec les nuages bas : regardez le ciel avant de sortir le matériel.

Le détail (couverture moyenne de la nuit selon chaque modèle) s'affiche à droite de la grille
heure par heure.

C'est aussi pourquoi deux applis météo astro peuvent annoncer des nuits très différentes : elles
ne s'appuient pas sur le même modèle.

## 7. Étape 4 : préparer la soirée

Toujours dans **Planifier** :

1. Vérifiez la **date** (des raccourcis **`◀` · `Ce soir` · `▶` · `🌑 Nouvelle Lune`** permettent de changer rapidement de nuit ou de sauter à la prochaine Nouvelle Lune), le **site** et le **matériel**.
2. Choisissez le **nombre d'objets** sur la nuit (1 à 4) et vos options : tout réglage recalcule le programme automatiquement (le bouton **Recalculer** reste disponible pour forcer un rafraîchissement). Pour débuter, 1 ou 2 objets : plus de temps de pose par objet, de meilleures images.
3. Options utiles :
   - **Crépuscule** : *Astronomique* pour une vraie nuit noire (conseillé).
   - **Min / objet** : durée minimale consacrée à chaque objet.
   - **Constellation** : limite le programme à une ou plusieurs constellations, par exemple
     Céphée et Cassiopée.
   - **Le plus loin possible de la Lune** : à cocher autour de la Pleine Lune ; AstroPlan
     privilégie les cibles les plus éloignées d'elle. Leur score affiché ne change pas.
   - **Pose réalisable dans la nuit** : AstroPlan privilégie les cibles que vous pouvez terminer
     dans leur créneau (voir le *temps de pose conseillé*, chapitre 8). Leur score affiché ne
     change pas.
   - **Stratégie mixte Lune / sans-Lune** : sur une nuit à Lune partielle (à partir de 2 objets),
     aligne les nébuleuses en émission et amas pendant que la Lune est levée et réserve les heures
     sans Lune aux galaxies et objets faibles. Chaque fiche affiche en outre une **répartition
     conseillée par filtre** (ex. `Ha 40 % · OIII 35 % · SII 25 %` ou `Dual Ha/OIII 85 % · UV/IR
     Cut 15 %`) et indique la couche en retard lorsque vous avez déjà consigné des poses au Journal.
   - **Autoriser mosaïques** : décochez si vous ne voulez pas assembler plusieurs images.
   - **Planifier sur la fenêtre dégagée** : limite le programme aux heures sans nuages prévues.

![Paramètres de la soirée : date, site, matériel, nombre d'objets et options](images/manuel/parametres-soiree.png)

AstroPlan propose un **Plan optimal** et des **alternatives** : comparez-les avec les boutons
au-dessus du programme. Pour chaque créneau, vous voyez l'heure de début et de fin, la hauteur
de la cible, les **filtres conseillés**, le cadrage et les alertes (retournement au méridien,
Lune proche…).

![Le programme de la nuit : frise des créneaux (poignées à glisser) et courbes d'altitude](images/manuel/programme-nuit.png)

Sous le programme, **Détails des cibles planifiées** présente une fiche par objet : créneau,
score, position, cadrage, filtres et **temps de pose conseillé**, avec la part que couvre le
créneau (« Ce créneau suffit » ou « Ce créneau en couvre 40 % »). La **miniature** en haut à droite montre l'objet ;
cliquez dessus (ou sur **Photo HD**) pour l'agrandir.

![Les fiches des cibles planifiées, avec la miniature de chaque objet](images/manuel/fiches-cibles.png)

Pour aller plus loin :

- **Imposer, écarter ou remplacer une cible** : tapez une cible dans **Épingler une cible** (ex. M31) ou cliquez sur **☆ Épingler** sur sa fiche pour la forcer dans le programme. Si une cible proposée ne vous convient pas, **↻ Remplacer** la remplace seule en conservant les autres cibles du soir, et **✕ Exclure** l'écarte pour la soirée (un badge réversible permet de la réintégrer). Le bouton **+ Journal** l'ajoute directement au suivi multi-nuits.
- **Mode « En direct » sur le terrain** : pendant la nuit en cours, un bandeau indique la cible active et le **prochain événement** (méridien / culmination, changement de cible, lever ou coucher de la Lune, fin de nuit), et un curseur vertical **Maintenant** avance sur la frise et sur la courbe d'altitude. Avant le crépuscule, le bandeau affiche le compte à rebours jusqu'au début de la nuit utile.
- **Ajuster les créneaux à la souris** : saisissez la poignée de séparation entre deux sessions sur la frise (la fenêtre dégagée y est soulignée en vert) et faites-la glisser vers la gauche ou la droite pour modifier simultanément les deux créneaux successifs (pas de 5 min, temps de transition conservé) ; vous pouvez aussi tirer le bord gauche ou droit de la frise. Le score est recalculé dès que vous relâchez la souris.
- **La courbe d'altitude et la vue « Ciel entier 360° »** : un **ruban nuageux horaire** (vert / orange / rouge) sous l'axe du temps permet de voir quelles cibles culminent sous les éclaircies. Passez la souris sur la courbe pour lire l'heure, la direction, la hauteur de la cible, celle de l'obstacle de votre horizon, la Lune et la couverture nuageuse prévue. Le sélecteur **Courbe d'altitude / Ciel entier 360° / Les deux** (également disponible sur la fiche Catalogue) affiche une **carte polaire Zénith–Horizon** montrant tout votre horizon d'obstacles sur 360°, les trajectoires des cibles et de la Lune, avec un curseur horaire animable (**▶ Animer** / **Maintenant**).
- **Garder le programme** : **Sauvegarder** (il apparaît dans *Sessions sauvegardées*, en bas
  de la page), ou **Export PDF** pour une fiche à imprimer ou à emporter sur le terrain.
- **Retrouver un programme sauvegardé** : dans *Sessions sauvegardées*, **Rouvrir** remet sa
  nuit, son site, son matériel et son nombre d'objets, et affiche le programme **tel qu'il a
  été sauvegardé**, sous un bandeau « Session : … ». **Recalculer avec ces cibles** les épingle
  et recalcule le programme ; **Fermer** revient au programme calculé. Changer la date, le site
  ou une option ferme aussi la session.

## 8. Choisir ses cibles dans le Catalogue

L'onglet **Catalogue** liste les cibles visibles cette nuit-là depuis votre site. Les filtres
les plus utiles pour débuter :

| Filtre | À quoi il sert |
|---|---|
| **Débutant (faciles)** | ne garde que les cibles faciles à réussir |
| **Adaptées à mon ciel** | masque les cibles qui demandent un ciel plus noir que le vôtre (le nombre masqué est indiqué) |
| **Saison** | cibles bien placées ce mois-ci, ou un mois de votre choix |
| **Direction** | cibles qui culminent dans une direction dégagée chez vous (ex. S) |
| **Type d'objet** | galaxies, nébuleuses, amas… ; plusieurs types peuvent être cochés ensemble |
| **Constellation** | une ou plusieurs constellations, par exemple Céphée et Cassiopée |
| **Trier par** | *Le plus loin de la Lune* met en tête les cibles les moins gênées ; leur distance à la Lune s'affiche. *Pose réalisable cette nuit* met en tête les cibles que vous pouvez terminer cette nuit |

Le badge **☾ Lune** signale une cible gênée par la Lune ce soir.

**Vous ne trouvez pas un objet ?** Tapez son identifiant dans la recherche (ex. `LDN 1221`,
`RCW 49`, `Ru 147`, `PN G 118.8-74.7`). En plus de sa sélection, AstroPlan connaît près de
7 000 objets des catalogues de nébuleuses et d'amas de Stellarium (Lynds, Barnard, Sharpless,
RCW, Collinder, Trumpler, planétaires…). Ils portent le badge **Hors sélection** : ils
n'apparaissent que par la recherche et ne sont jamais proposés automatiquement.
**Épinglez-les** pour qu'ils entrent dans le programme de la nuit.

![Le Catalogue : filtres, liste des cibles et fiche de la cible sélectionnée](images/manuel/catalogue.png)

Chaque ligne de la liste montre une **miniature** de l'objet : sa photo libre de droits
(Wikimedia Commons) quand elle existe, sinon un extrait du relevé du ciel. Cliquez sur la
miniature pour l'agrandir (visionneuse **Photo HD**), sur le reste de la ligne pour choisir la cible.
Les miniatures sont gardées sur le disque : elles restent visibles sans Internet une fois affichées.

Cliquez sur une cible pour ouvrir sa **fiche** :

- **Ce qu'il faut** : ciel minimum (Ville → Ciel noir), compatible ou non avec votre site, et
  filtres adaptés.
- **Temps de pose conseillé** : temps total à cumuler sur l'objet, tous filtres confondus, pour
  une image satisfaisante **avec votre matériel et sous votre ciel, cette nuit-là**. En dessous :
  - le **créneau conseillé** : les heures où l'objet est au plus haut, sans la Lune si possible ;
  - le **nombre de nuits** à prévoir si une seule ne suffit pas ;
  - la durée **sans Lune**, quand la Lune allonge la pose ;
  - le détail du calcul, par exemple « Référence 5,3 h · matériel ×1,0 · ciel Bortle 5 ×0,6 ·
    Lune ×2,4 ». « ×2,4 » veut dire qu'il faut poser 2,4 fois plus longtemps. Pour une mosaïque,
    la durée de chaque panneau est indiquée (« 4 panneaux de 1,0 h »).

  Les heures déjà notées dans le Journal sont déduites. C'est une **estimation**, calée sur les
  temps réels d'images prises au Seestar sous un ciel de banlieue (Bortle 6), à prendre comme
  ordre de grandeur : un objet peut plaire avec moins, et gagne toujours à recevoir plus. Pour un
  objet trop grand pour votre matériel, la durée vaut pour un seul champ.
- **Saison favorable** : les 12 mois de l'année ; le mois idéal est en surbrillance, avec un
  conseil du type « Meilleure période : maintenant » ou « Revenir en mars ».
- **Trajectoire** : courbe de hauteur pendant la nuit, avec les directions (E, SE, S…).
- **Aperçu cadrage & mosaïque** : l'objet sur une vraie photo du ciel, avec le cadre de votre
  capteur. Molette pour zoomer, cliquer-glisser pour se déplacer.
  - **Objets voisins & décentrage libre** : les objets du catalogue proches de la cible sont
    signalés sur l'image et listés sous l'aperçu (badge **Dans le champ** si le capteur les couvre
    déjà). Cliquez sur **Centrer duo** pour placer le cadre à mi-chemin entre deux objets (ex.
    M81 + M82), ou activez **✥ Décentrer** pour glisser librement le cadre à la souris (y compris
    sur un smartscope sans rotateur). Les coordonnées J2000 du centre réel sont affichées (avec
    **Copier AD/Déc**), **mémorisées pour ce rig et cette cible** et reprises dans *Planifier* et
    les exports CSV/PDF (**Recentrer** revient sur l'objet).
- **Quel matériel choisir ?** *(si vous avez enregistré au moins 2 rigs)* : un tableau compare
  tous vos rigs pour cette cible (champ, cadrage/mosaïque, taille en pixels, pose conseillée,
  filtres adaptés, badge **Conseillé**) avec un bouton **Activer** en un clic.
- **Orientation du capteur** (rigs perso et DWARFLAB Draco, quand la rotation est possible) :
  **Auto** (angle optimal calculé), **Paysage** (grand côté Est–Ouest), **Portrait** (grand côté
  Nord–Sud) ou un angle précis au curseur. AstroPlan retient ce choix pour cette cible avec ce
  matériel : il est repris dans *Planifier*, les sessions sauvegardées et les exports. Depuis
  *Planifier*, fermer l'aperçu met à jour le plan affiché (plan « Ajusté »).
  L'angle est donné **comme l'affiche l'ASIAIR** après résolution astrométrique (Paysage = 90°,
  Portrait = 0°). L'ASIAIR comptant de 0 à 360°, il peut aussi afficher cet angle + 180° : c'est
  le même cadrage.
- **Photo HD** (également disponible sur chaque cible planifiée dans *Planifier*, où sa miniature
  s'affiche en haut à droite de la fiche ; un clic sur la miniature ouvre aussi la visionneuse) : ouvre une
  visionneuse plein écran combinant une photo libre de droits (Wikimedia Commons / NASA / ESA / ESO,
  avec crédit et licence) et les relevés scientifiques haute résolution (**Pan-STARRS HD**,
  **Legacy Survey HD**, **DSS2 couleur**), avec zoom roulette, cache hors ligne et lien vers
  l'original HD ou Aladin Lite.
  La liste **Cadres des rigs**, en haut de la visionneuse, superpose au relevé le **champ exact
  d'une pose** d'un ou de plusieurs de vos rigs (cochez-en autant que vous voulez, ou aucun) :
  chaque rig a sa couleur et son nom écrit en petit le long du bord du cadre, suivi de
  « mosaïque 2×2 » quand une seule pose ne suffit pas. Le cadre reprend l'orientation du rig pour
  cette cible (celle choisie dans l'aperçu de cadrage, ou 0° pour un smartscope sans rotateur
  utilisé en mode équatorial). Les cadres ne s'affichent que sur les relevés (nord en haut, champ
  connu) : sur la photo libre, dont l'échelle et l'orientation sont inconnues, cocher un rig
  passe sur le relevé. Votre choix de rigs est retenu d'une ouverture à l'autre.
- **☆ Épingler pour la nuit** : impose la cible dans le programme de l'onglet Planifier.
- **+ Journal** : ajoute la cible à vos projets.

![Aperçu cadrage & mosaïque, avec l'orientation du capteur](images/manuel/cadrage-orientation.png)

![La Photo HD avec les cadres de trois rigs superposés au relevé Pan-STARRS (M51)](images/manuel/photo-hd-cadres.jpg)

### Cibles personnalisées & Comètes brillantes

En haut de l'onglet **Catalogue**, deux onglets complètent le catalogue DSO :

- **Mes cibles** : ajoutez vos propres objets (astérismes, nébuleuses très faibles absentes du
  catalogue, champs d'étoiles particuliers…) en saisissant leurs coordonnées **AD / Déc J2000**
  (en degrés décimaux *ou* en format sexagésimal `05h 35m 17s` / `-05° 23' 28"`), leur taille
  angulaire et vos notes. Elles profitent aussitôt de la courbe d'altitude, de la vue Ciel entier
  360°, de l'aperçu DSS2, de l'épinglage dans *Planifier* et du *Journal*.
- **Comètes** : cliquez sur **Importer / MAJ depuis MPC** pour récupérer en un clic les éléments
  orbitaux officiels du *Minor Planet Center* (`Soft00Cmt.txt`), ou utilisez **Coller / fichier
  MPC…** pour importer un fichier local hors ligne. AstroPlan calcule ensuite **100 % hors ligne**,
  pour n'importe quelle nuit, la position J2000 (orbites elliptiques, paraboliques et
  hyperboliques), la magnitude estimée, les distances Soleil/Terre (`r` et `Δ`), l'élongation
  solaire, le déplacement apparent (`″/min`) et la visibilité réelle au-dessus de votre horizon.
  Cliquez sur une comète pour afficher son cadrage DSS2 sur le champ d'étoiles traversé cette nuit
  et l'épingler dans *Planifier* comme n'importe quelle cible DSO.

## 9. Suivre ses projets dans le Journal

Une belle image demande souvent plusieurs nuits. L'onglet **Journal** garde le compte :

1. **Ajouter une cible au suivi** : tapez son nom ou identifiant (ex. M31, Andromède…) et choisissez-la dans l'autocomplétion. L'**objectif en heures** se remplit avec un temps d'intégration indicatif ; modifiez-le si vous le souhaitez. Depuis la fiche du Catalogue ou du programme, **+ Journal** reprend le temps de pose conseillé sans Lune, plus précis.
2. **Consigner une séance** : trois façons rapides :
   - **Depuis le Journal** : cliquez sur **+ Logger des poses** sur un projet (date, site, matériel, filtre utilisé, nombre de poses retenues et durée de chaque pose).
   - **Depuis Planifier** : cliquez sur **Logger** sur une fiche du programme ou sur **Consigner** sur une session sauvegardée ; le formulaire s'ouvre pré-rempli (date, site, matériel, filtre conseillé) et enchaîne automatiquement toutes les cibles d'une session multi-cibles.
   - **Importer depuis vos fichiers FITS** : cliquez sur **Importer FITS…**, puis choisissez des fichiers `.fit`/`.fits`, un dossier entier ou glissez-déposez vos images. Seuls les en-têtes FITS sont lus (rapide même sur plusieurs centaines de brutes, fonctionne aussi à distance sur un Raspberry Pi) : AstroPlan reconnaît les brutes **et** les masters empilés (Seestar, Siril…), ignore automatiquement les darks / flats / bias, regroupe les séances par cible, nuit, filtre et durée unitaire et affiche un tableau modifiable avant d'enregistrer.
3. La barre de progression montre où vous en êtes. Passez le projet en **Terminé** une fois
   l'objectif atteint.

![Un projet suivi dans le Journal : cumul, progression et séances enregistrées](images/manuel/journal.png)

Le planificateur tient compte du journal : il favorise les projets *En cours*, peut masquer
les *Terminés* et signale les projets *En cours* dont c'est le **dernier mois favorable** avec un
bouton **★ Épingler** en un clic.

### Alertes « Fin de saison » & Collections / challenges

- **Alertes fin de saison** : en haut du Journal (et sur chaque carte projet), AstroPlan calcule
  la fenêtre saisonnière réelle depuis votre site et votre horizon : un badge **⚠ Dernier mois**
  ou **Fin de saison** vous avertit avant qu'un projet *En cours* ne disparaisse jusqu'à l'année
  suivante, avec un bouton **★ Épingler pour ce soir**.
- **Collections & challenges** *(bascule « Collections & challenges » en haut du Journal)* :
  suivez automatiquement votre progression sur 5 parcours (**Débutant — Grands classiques**,
  **Catalogue Messier**, **Catalogue Caldwell**, **Galaxies incontournables** et **Nébuleuses
  Sharpless**). Filtrez les objets restants **Visibles ce soir** pour choisir votre prochaine
  cible et l'ajouter au Journal ou l'épingler dans *Planifier* en un clic.

## 10. Sur le terrain

- **Thème Nuit** : tout passe en rouge pour ne pas éblouir vos yeux habitués au noir.
- **Sans Internet** : tous les calculs fonctionnent (positions, Lune, horizon, programme). Seules
  la météo, la recherche de ville, la carte et les aperçus photo du ciel nécessitent Internet.
  Les aperçus déjà consultés restent en mémoire. Préparez votre soirée à la maison et emportez
  l'**Export PDF**.
- **Depuis une tablette** : lancez `uv run astroplan --host 0.0.0.0` sur l'ordinateur, puis
  ouvrez sur la tablette l'adresse de l'ordinateur suivie de `:8765` (ex.
  `http://192.168.1.20:8765`). À n'utiliser que sur un réseau de confiance (pas de mot de
  passe).

![Le thème Nuit : tout en rouge pour préserver la vision nocturne](images/manuel/theme-nuit.png)

## 11. AstroPlan sur le téléphone (Android)

AstroPlan existe aussi en application pour téléphone Android (version 8 ou plus récente).
Elle fait ses calculs **dans le téléphone** : pas besoin du PC, ni d'Internet sur le terrain.

### L'installer

L'application ne se trouve pas sur le Play Store. On l'installe depuis la page du projet :

1. Sur le téléphone, ouvrez **github.com/jpokinter87/AstroPlan/releases/latest** et touchez
   le fichier **`astroplan-…apk`** : il se télécharge.
2. Ouvrez le fichier téléchargé. La première fois, Android demande d'**autoriser le
   navigateur à installer des applications** : acceptez, revenez en arrière, puis touchez
   **Installer**. Si Android prévient qu'il ne connaît pas l'application, choisissez
   **Installer quand même**.
3. Ouvrez AstroPlan : le moteur démarre en quelques secondes. Un site et un matériel
   d'exemple sont prêts pour essayer.

### Retrouver ses sites et son matériel du PC

1. Sur le PC, page **Sites**, **Exporter…** (voir « Recopier sa configuration sur un autre
   appareil »).
2. Envoyez-vous le fichier (mail, messagerie).
3. Sur le téléphone, **Réglages → Configuration → Importer**, choisissez le fichier et
   confirmez.

### Les trois onglets

| Onglet | Ce qu'on y fait |
|---|---|
| **Ce soir** | Choisir 1 à 4 cibles : le programme de la nuit se calcule tout seul. Sur chaque cible, les boutons **★ Épingler**, **↻ Remplacer** (en gardant les autres cibles) et **✕ Exclure** ajustent le plan en un toucher. La feuille de date propose le raccourci **Nouvelle Lune**. Pendant la nuit, le mode **En direct** affiche la cible en cours, le prochain événement et un trait « Maintenant » sur la frise et la courbe. **Options** permet de choisir des constellations ou de s'éloigner le plus possible de la Lune. Le bandeau météo résume la nuit (voir ci-dessous) et un ruban nuageux horaire apparaît sous la courbe. Touchez la courbe pour lire l'heure, la hauteur, la marge au-dessus de l'horizon et les nuages prévus ; faites glisser les poignées de la frise pour ajuster les créneaux. **Sessions** garde le programme pour plus tard (voir ci-dessous). |
| **Cibles** | Tout le catalogue : recherche, puces Visibles, Débutant, Mon ciel, Saison, et plus de filtres (constellation, tri par distance à la Lune…). Une cible ouvre sa fiche ; touchez la photo pour la voir en grand (pincer pour zoomer), ou **Cadrage** pour vérifier le cadrage (voir ci-dessous). |
| **Réglages** | Sites (position GPS, horizon dessiné au doigt, importé ou relevé au viseur), matériel, échange de configuration, thème. |

En haut de l'écran, touchez le site, le matériel ou la date pour en changer. Le bouton
retour d'Android ferme la fiche ou la fenêtre ouverte.

Le Journal et les exports restent pour l'instant sur le PC.

### La météo sur le téléphone

Dans **Ce soir**, un bandeau donne la météo de la nuit : une note (de « Excellente » à
« Défavorable »), les nuages, le vent, la fiabilité de la prévision et le risque de buée.
Touchez-le pour voir :

- la **fenêtre la plus dégagée** de la nuit ;
- la prévision **heure par heure** : nuages (avec bas / moyens / hauts), température, écart
  au point de rosée, rafales, pluie, en vert, orange ou rouge comme sur le PC ;
- les **7 prochaines nuits** et la meilleure d'entre elles : touchez une nuit pour la choisir.

Le bouton **☁ Fenêtre dégagée**, à côté d'**Options**, limite le programme à cette fenêtre.
S'il n'y en a pas, le programme porte sur toute la nuit et un message le dit.

**Sans réseau sur le terrain** : ouvrez l'application chez vous avec Internet avant de partir.
Elle garde la prévision des 7 nuits du site et l'affiche ensuite hors ligne, avec son heure,
par exemple « Prévision de 14:10, il y a 4 h · hors ligne ».

### Garder un programme pour le terrain

Préparez votre soirée (chez vous ou sur place), puis dans **Ce soir** touchez **Sessions** :

1. Le nom est proposé (la date et les cibles, par exemple « 2026-12-18 — M42 + M31 ») ;
   modifiez-le si vous voulez, puis touchez **Sauvegarder ce plan**.
2. Plus tard, même sans réseau, **Sessions → Rouvrir** : l'application revient à la nuit, au
   site, au matériel et au nombre de cibles de la session, et affiche le programme **tel
   qu'il a été sauvegardé**, sous un bandeau « Session : … ».
3. Dans ce bandeau, **Recalculer avec ces cibles** les épingle et recalcule le programme ;
   **Fermer** revient au programme calculé. Changer la date, le site ou une option ferme aussi
   la session.

**Supprimer…** retire une session (une confirmation est demandée). Les sessions du téléphone
ne passent pas sur le PC, et inversement.

### Vérifier le cadrage

Ouvrez la fiche d'une cible (depuis **Ce soir** ou **Cibles**) et touchez **Cadrage** :

- l'image du ciel montre le **champ de votre matériel** et, si la cible est trop grande, les
  **panneaux de la mosaïque** (P1, P2…) ; le pointillé orange est le contour de l'objet ;
- **Mosaïque / Champ natif** compare avec ce que donnerait une seule pose ;
- pincez pour zoomer, touchez deux fois pour revenir ;
- **Coordonnées des panneaux** donne l'ascension droite et la déclinaison (J2000) du centre de
  chaque panneau, à saisir dans l'ASIAIR ou l'application du smartscope.

**Orientation du capteur** : **Auto** prend l'angle calculé pour la cible ; **Paysage** et
**Portrait** mettent le grand côté du capteur Est–Ouest ou Nord–Sud ; le curseur règle l'angle
tel que l'ASIAIR l'affiche après résolution. L'angle choisi est **mémorisé** pour ce matériel et
cette cible, et le programme de **Ce soir** le reprend. Avec un smartscope (pas de rotation du
capteur), le cadrage est fixe.

**Sans réseau** : quand le programme de **Ce soir** est calculé avec Internet, les images du ciel
de ses cibles sont téléchargées. Sur le terrain, leur cadrage s'affiche donc hors ligne. Pour
une cible jamais vue, le cadre s'affiche sur fond noir avec « Image du ciel indisponible hors
ligne ».

### Relever l'horizon au viseur

Sur place, le téléphone peut relever l'horizon réel du site (toits, haies, arbres) : il vise
avec sa caméra, son inclinaison donne la hauteur et sa rotation l'azimut. Un **nouveau site**
créé sur le téléphone part, comme sur le PC, sans coordonnées et avec un horizon vide : le
viseur reprend alors la position GPS du téléphone.

#### Avant de commencer

- **Placez-vous à l'emplacement du trépied** et restez-y : tournez sur vous-même sans vous
  déplacer. Quelques mètres plus loin, un toit proche n'a plus la même hauteur.
- **Repérez un point de départ net** (pignon, cheminée, antenne) : le tracé commencera et
  finira dessus, c'est lui qui sert à refermer le tour.
- **Choisissez la référence de calage** selon le moment :

| Situation | Calage | Comment viser |
|---|---|---|
| Jour, Soleil dégagé et assez haut | **Mon ombre** | dos au Soleil, le haut de l'ombre de votre tête |
| Nuit, Lune levée | **Lune** | la Lune au centre de la croix |
| Nuit claire | **Polaire** | l'étoile Polaire au centre de la croix |
| Ciel couvert, Soleil caché, ou en complément | **Repère connu** | un clocher, une antenne, un angle de toit dont vous avez lu l'azimut sur une carte ; saisissez cet azimut |

Le viseur ne propose que les références utilisables à cet instant. Les astres sont calculés
depuis la **position GPS du téléphone** : si le site n'a pas encore de coordonnées, ou s'il est
à plus de 5 km de vous, le viseur le signale et la position GPS est reprise dans la fiche en
terminant. Sans GPS, il utilise les coordonnées du site.

#### Pas à pas

1. **Réglages → Sites**, ouvrez le site, puis dans la section Horizon touchez **Relever au
   viseur**. La caméra s'ouvre en plein écran (la première fois, Android demande l'autorisation).
2. **Caler l'azimut** : choisissez la référence, visez-la, touchez **Caler** et ne bougez plus
   pendant une seconde. Pour un astre, si la hauteur visée s'écarte de plus de 3° de la hauteur
   calculée, l'application demande de recommencer.
3. **Tracer** : visez le point de départ, touchez **Démarrer le tracé** (le bouton devient
   rouge) et suivez avec la croix le haut des obstacles en tournant lentement sur vous-même ;
   touchez **Arrêter le tracé** pour faire une pause. Le bandeau du bas montre le profil déjà
   tracé. Vous pouvez vous replacer et reprendre ; un passage refait remplace le précédent. Un
   geste trop brusque n'est pas enregistré.
4. **Refermer** (conseillé après un tour complet) : arrêtez le tracé, touchez **Refermer**,
   revisez le **point de départ du tracé** (le viseur rappelle son azimut et sa hauteur) et
   touchez **Mesurer l'écart**. Aucun astre n'est nécessaire : cela marche même si le Soleil
   s'est caché entre-temps. La dérive du tour est corrigée et affichée (« Tour refermé : écart
   de 1,1° corrigé ») ; si la hauteur visée s'écarte de plus de 3° de celle du départ, visez à
   nouveau ; au-delà de 5° d'écart, mieux vaut recommencer le relevé.
5. **Terminer** : retour à la fiche du site. Le relevé est lissé : les à-coups de la main
   (pics ou creux isolés de 1 ou 2°) sont effacés. Seuls les azimuts parcourus remplacent
   l'horizon existant (un tour complet remplace tout). Vérifiez le graphique, retouchez au doigt si
   besoin, puis **Enregistrer**.

![À gauche, le viseur après la fermeture du tour ; à droite, l'horizon relevé dans la fiche du site](images/manuel/viseur-horizon.jpg)

**Retoucher le graphique** : un simple glissement sur le graphique fait défiler la fiche ; un
**appui long** le passe en mode modification (graphique détouré) : glissez un point, touchez
pour ajouter un obstacle, **Supprimer** retire le point choisi, puis **Terminer**.

**Simplifier l'horizon** : sous les boutons d'horizon, choisissez la finesse (**Fine**,
**Équilibrée**, **Compacte**) puis touchez **Simplifier** : les points qui n'apportent rien sont
retirés (« Horizon simplifié : 39 → 23 points »). Vérifiez le graphique puis **Enregistrer** ;
sans enregistrement, rien n'est changé.

**Relever un seul secteur** : sans faire le tour, tracez seulement la partie à corriger (par
exemple un arbre qui a poussé) et touchez **Terminer** sans refermer ; le reste de l'horizon
est conservé.

**Arbres sans feuilles** : décidez si vous suivez la cime des branches ou la masse plus dense,
et gardez le même choix d'un relevé à l'autre (et avec une photo panoramique).

**Précision attendue** (essais du 19/12/2026) : avec le calage et la
fermeture, plusieurs relevés concordent entre eux et avec la photo panoramique à 1 ou 2° près en
azimut ; un tour non refermé peut dériver de 5° ou plus.

Le **✕** ou le bouton retour d'Android quittent le viseur sans rien changer (une confirmation
est demandée si un tracé est en cours). Sans gyroscope, la boussole prend le relais : un bandeau
signale une précision réduite (environ 3°).

### Mettre à jour

Quand une nouvelle version sort, une bannière la propose à l'ouverture de l'application
(téléphone connecté à Internet) : touchez **Télécharger**, puis installez le fichier. Vos
sites, votre matériel et vos sessions sont conservés.

### Signaler un problème

**Réglages → Assistance → Partager les journaux…**, puis envoyez le fichier avec deux ou
trois lignes d'explication. Comme sur le PC, vos coordonnées y sont arrondies et les villes
cherchées masquées.

## 12. En cas de problème

| Ce que je vois | Ce que je fais |
|---|---|
| « Redémarrage d'AstroPlan nécessaire » | `Ctrl+C` dans le terminal, `uv run astroplan`, puis recharger la page. |
| « Météo indisponible » | Pas d'Internet et aucune prévision gardée pour cette nuit, ou service météo injoignable : tout le reste fonctionne. Ouvrez AstroPlan avec Internet avant de partir pour garder la prévision. |
| Aucune cible proposée | Vérifiez la date, l'altitude minimale utile et votre horizon (des obstacles trop hauts masquent tout). Aux hautes latitudes en été, la nuit noire est courte ou absente : AstroPlan bascule alors seul sur un crépuscule moins strict et l'indique par un avertissement. |
| La page ne répond plus | Vérifiez que le terminal d'AstroPlan est toujours ouvert, puis rechargez la page. |
| Le téléphone refuse d'installer la mise à jour | Vous aviez une version d'essai (avant 0.47.0) : exportez la configuration, désinstallez AstroPlan, installez la nouvelle version, puis réimportez. |
| Une erreur ou un résultat bizarre | Cliquez sur **↓ Logs** et envoyez le fichier `.zip` avec deux ou trois lignes d'explication. Vos coordonnées y sont arrondies (à environ 11 km près) et aucun mot de passe n'y figure. |

Pour signaler un problème ou proposer une idée :
[github.com/jpokinter87/AstroPlan/issues](https://github.com/jpokinter87/AstroPlan/issues).

## 13. Petit lexique

| Terme | Signification |
|---|---|
| **Bortle** | Échelle de pollution lumineuse, de 1 (ciel parfait) à 9 (centre-ville). |
| **Crépuscule astronomique** | Le Soleil est à plus de 18° sous l'horizon : c'est la vraie nuit noire. |
| **Temps d'intégration** | Temps de pose total cumulé sur une cible (toutes nuits confondues). |
| **Méridien / retournement** | La cible passe au plus haut, plein sud ; une monture équatoriale doit souvent se retourner à ce moment. Les smartscopes ne sont pas concernés. |
| **Mosaïque** | Plusieurs images assemblées pour couvrir un objet plus grand que le champ du capteur. |
| **Bande étroite** | Filtres (Hα, OIII, SII, bi-bande) qui ne laissent passer que la lumière des nébuleuses : efficaces malgré la Lune ou la pollution lumineuse. |
| **Large bande** | Filtres qui laissent passer tout le spectre visible (UV/IR Cut, L-Pro) : pour galaxies et amas, sous un ciel sans Lune. |
| **Échantillonnage** | Portion de ciel couverte par un pixel, en secondes d'arc (″/px). |
