# Cadres des rigs superposés à la Photo HD — design

## Besoin

Dans la visionneuse *Photo HD* (Planifier et Catalogue), pouvoir superposer le champ exact
d'aucun, d'un ou de plusieurs rigs enregistrés, choisis dans une liste déroulante en haut de la
visionneuse. Chaque cadre a sa couleur et une légende en petits caractères le long d'un bord.

## Décisions (validées le 16/12/2026)

- **Relevés seulement** : cadres exacts sur Pan-STARRS / Legacy / DSS2 (hips2fits, projection
  TAN, nord en haut, est à gauche, champ connu). Sur l'onglet *Photo libre* (Wikimedia : échelle
  et orientation inconnues), la liste est grisée avec la mention « échelle et orientation
  inconnues — passez sur un relevé » ; cocher un rig depuis cet onglet bascule sur le relevé
  recommandé.
- **Orientation** : l'utilisateur emploie ses smartscopes en **mode équatorial** (jamais en
  alt-az) → pas de rotation de champ, orientation fixe sur le ciel. On reprend l'orientation
  déjà utilisée par AstroPlan pour le couple rig + cible :
  - rig sans rotation (Seestar, Dwarf 3, Vespera) : 0° (haut du capteur au nord, à 180° près) ;
  - rig avec rotation (Draco, rigs perso) : angle mémorisé (`GET /api/rigs/{id}/orientations/{cible}`),
    sinon angle `Auto` d'`analyze_framing`.
  Le cadre est obtenu par `POST /api/catalog/framing` (avec `custom_pa_deg` = angle mémorisé).
- **Une pose** : toujours un seul cadre (champ d'une pose, centré sur l'objet), même si une
  mosaïque est nécessaire ; la légende l'indique (« mosaïque 2×2 »).

## Choix par défaut (non bloquants)

- Champ du relevé = max(champ recommandé, 1,1 × plus grande diagonale des cadres cochés),
  plafonné à 15° (limite du proxy) : le plus grand cadre tient toujours dans l'image.
- Palette fixe de 6 couleurs contrastées sur fond noir, attribuée dans l'ordre de la liste des rigs.
- Légende : nom du rig (+ « · mosaïque R×C » si besoin), dans la couleur du cadre, le long du
  bord supérieur, à l'intérieur, tournée avec le cadre.
- Sélection mémorisée dans le navigateur (`localStorage`, identifiants de rigs ; ids disparus ignorés).
- Les cadres suivent le zoom et le déplacement de l'image (même transformation).
- Aucun appel réseau nouveau vers l'extérieur : tout passe par l'API locale.

## Hors périmètre

Rotation de champ alt-az, calage manuel sur Wikimedia, grille de mosaïque, réglage de
l'orientation depuis la visionneuse (il reste dans l'aperçu de cadrage).
