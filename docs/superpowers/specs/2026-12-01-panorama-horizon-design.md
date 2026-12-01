# Spec — Extraction automatique d'horizon depuis un panorama 360°

Date : 2026-12-01  
Statut : Validé (entretien `/grill-me`)

## 1. Objectif

Permettre aux utilisateurs de définir le masque d'horizon d'un site d'observation sans mesures manuelles fastidieuses, en important simplement une **photo panoramique 360° prise de jour depuis l'emplacement du trépied**.

## 2. Principes d'architecture

- **100 % côté navigateur (`<canvas>` + TypeScript pur)** :
  - Zéro envoi réseau, zéro stockage de photo sur disque ou dans SQLite (respect strict de la vie privée du domicile/jardin de l'utilisateur).
  - Zéro nouvelle dépendance Python ou npm.
  - Fonctionne **100 % hors ligne**, instantanément.
- **Intégration transparente** : l'assistant produit un `HorizonPoint[]` standard injecté dans le formulaire de `SitesPage` (puis modifiable dans `HorizonEditor` et exportable en `.hrz`).

## 3. Formats pris en charge et métadonnées XMP `GPano`

1. **Lecture légère des métadonnées XMP `GPano`** dans les octets bruts du fichier JPEG/PNG (sans dépendance) :
   - `GPano:PoseHeadingDegrees` (azimut du centre de la photo en degrés) ;
   - `GPano:FullPanoWidthPixels`, `GPano:FullPanoHeightPixels`, `GPano:CroppedAreaImageWidthPixels`, `GPano:CroppedAreaImageHeightPixels`, `GPano:CroppedAreaTopPixels`, `GPano:CroppedAreaLeftPixels`.
2. **Détection automatique du mode** (modifiable manuellement) :
   - **Photo Sphère 360°×180° (équirectangulaire)** : détectée si `GPano` indique une sphère complète ou si `1.85 <= width / height <= 2.15`. L'échelle verticale est exacte : `y = 0` → `+90°`, `y = 0.5` → `0°`, `y = 1` → `−90°` (ou déduite de `CroppedAreaTopPixels / FullPanoHeightPixels` si partielle).
   - **Panorama smartphone 360° (cylindrique)** : pour tout autre ratio (ex. 4:1 à 12:1).

## 4. Calibration géométrique

### 4.1 Azimut (`0°` = Nord)
- Pré-calage automatique depuis `GPano:PoseHeadingDegrees` si présent.
- **Clic direct sur un repère visible** dans la photo en choisissant la direction de ce repère :
  - Nord (`0°`, défaut), Est (`90°`), Sud (`180°`), Ouest (`270°`), ou angle libre `0–359°`.
- **Curseur de décalage fin (`0°–359°`)** qui fait coulisser circulairement la grille cardinale (`N / NE / E / SE / S / SO / O / NO`) en direct.

### 4.2 Altitude (mode Panorama smartphone)
- **Ligne d'horizon `0°` déplaçable à la souris** (niveau des yeux / du trépied, par défaut `50 %` de la hauteur ou calculée depuis `GPano`).
- **Échelle verticale** au choix :
  - **Préréglage objectif smartphone** : Standard `1×` portrait (`~70°` vertical), Ultra grand-angle `0,5×` portrait (`~100°` vertical), Paysage (`~45°` vertical), ou champ calculé depuis `GPano` si présent ;
  - **Calibration par 1 point de hauteur connue** : l'utilisateur clique un sommet visible (toit, arbre, poteau) et saisit sa hauteur en degrés (ex. `45°`), ce qui fixe `degPerPixel = altDeg / (horizonY - refY)` pour tout le 360°.

## 5. Détection automatique ciel / obstacles et retouche directe

1. **Échantillonnage** : l'image est redimensionnée sur un `<canvas>` de travail (ex. `720 px` de large = 1 colonne tous les `0,5°`, ou `360 px` = 1 colonne par degré).
2. **Profil du ciel** :
   - Échantillonnage de la couleur/luminance de référence du ciel sur la bande supérieure de la photo (au-dessus de l'horizon) ;
   - Trois modes : **Auto** (combine distance chromatique RGB/CIE simple + luminance + excès de bleu), **Ciel bleu** (privilégie `B − R` et luminance), **Ciel couvert / clair** (privilégie la luminance et le gradient vertical) ;
   - Curseur de **sensibilité** (`0` à `100`, défaut `50`) recalcule la courbe en temps réel (< 10 ms).
3. **Gestion du feuillage ajouré & lissage léger** :
   - Parcours depuis le haut de la photo vers la ligne d'horizon `0°` : le premier pixel non-ciel solide (au moins 3 pixels consécutifs non-ciel pour ignorer un bruit isolé, tout en s'arrêtant au sommet des branches plutôt qu'au tronc) marque l'altitude de l'obstacle.
   - Filtre médian très léger (fenêtre 3 colonnes) pour supprimer les artefacts ponctuels sans raboter les arêtes franches.
4. **Retouche directe à la souris sur la photo** :
   - Mode « Retoucher la courbe » (actif par défaut une fois la calibration faite) : cliquer-glisser directement sur la photo redessine localement le profil d'horizon colonne par colonne (pour corriger en 2 secondes un mur blanc au soleil ou un nuage lumineux), avec bouton « Réinitialiser la détection ».

## 6. Simplification, marge et sortie

- **Marge de sécurité** réglable (`0°` à `+10°`, défaut `+2°`), bornée dans `[0°, 90°]`.
- **Simplification Ramer–Douglas–Peucker** sur la courbe circulaire `0°–359°` (tolérance adaptative `~1,5°`, produisant typiquement **30 à 75 points** en conservant toutes les arêtes nettes des toits et murs).
- **Mini-guide terrain dépliable** dans l'assistant (conseils pour réussir un panorama 360° de jour depuis le trépied).
- Bouton **« Appliquer cet horizon (N points) »** : remplace `form.horizon_points` dans `SitesPage` et ferme la modale (l'utilisateur peut ensuite affiner dans `HorizonEditor`, enregistrer le site ou exporter en `.hrz`).
