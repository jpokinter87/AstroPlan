# Viseur d'horizon sur le téléphone — conception

*Chantier v2 de l'application Android (« horizon 360° »), cadré avec JP le 18/12/2026 après quatre
essais des capteurs sur son téléphone.*

## Besoin

Relever l'horizon réel d'un site (toits, haies, arbres) **avec le téléphone, sur place**, sans
photo ni réglage manuel du Nord ou de l'échelle verticale (les deux points pénibles de l'outil
« panorama 360° » du PC). Le téléphone vise avec sa caméra : l'inclinaison donne la hauteur, la
rotation donne l'azimut.

## Ce que les essais ont montré (Vauréal, 18/12/2026, référence : la Lune)

| Mesure | Résultat |
|---|---|
| Hauteur (accéléromètre) | juste à **~0,5°** (écart Lune 0,0 à −0,4°) |
| Bruit, téléphone immobile | 0,1 à 0,4° |
| Azimut boussole brut | faux de **~20°** chez JP (perturbation magnétique locale), mais stable à ±0,3° |
| Boussole après un tour complet | se décale encore de **2,5 à 3°** |
| Gyroscope calé sur la Lune, après un tour (~40 s) | **~1°** |

Conséquence : **caler l'azimut une fois sur un astre ou un repère, puis suivre la rotation au
gyroscope** (`RelativeOrientationSensor`, insensible au magnétisme). Les deux sources « boussole »
(`deviceorientationabsolute` et `AbsoluteOrientationSensor`) donnent les mêmes valeurs à 0,1° près.
La caméra s'affiche dans la WebView (`getUserMedia`, permission CAMERA).
Pendant les essais, viser en atteignant des boutons trop éloignés de l'image a faussé une mesure :
**les commandes doivent être à portée du pouce, sous la croix**.

## Décisions de JP

| # | Question | Décision |
|---|----------|----------|
| 1 | Relevé | **Tracé continu** : on suit le haut des obstacles avec la croix en tournant sur soi ; démarré et arrêté par un **bouton bascule** (19/12, après le 1er essai : garder le doigt posé gênait la visée) |
| 2 | Calage de l'azimut | **Obligatoire**, au choix parmi ce qui est utilisable : Lune (levée), Polaire (nuit), ombre (jour, Soleil assez haut), repère connu (azimut saisi). Pas de mode « sans calage » |
| 3 | Fin du tour | **Fermeture en option** : revisez le **point de départ du tracé** et « Refermer » (19/12, après l'essai de viseur-7 : le Soleil caché en fin de tour empêchait de reviser l'ombre) ; l'écart est réparti sur le tour et affiché ; on peut passer l'étape |
| 4 | Résultat | Retour à la fiche du site, profil dans le graphique existant, retouchable au doigt, conservé après « Enregistrer ». **Seuls les azimuts parcourus sont remplacés** (tour complet = tout) |
| 5 | Écran | **Caméra plein écran**, croix au centre, bandeau du profil 0–360° en bas, gros bouton bascule « Démarrer / Arrêter le tracé », « Refermer » / « Terminer » au pouce, az/h dans un coin |
| 6 | Sans gyroscope | **Repli sur la boussole calée** + bandeau « Pas de gyroscope : précision réduite (environ 3°) » |
| 7 | Écran « Essai des capteurs » | **Retiré** une fois le viseur livré (ses calculs sont repris) |

## Existant

- Moteur (inchangé) : `horizon_points` d'un site (`azimuth_deg`, `altitude_deg`), interpolation
  linéaire avec bouclage 360° (`domain/horizon.py`), hauteur négative ramenée à 0.
- Téléphone : fiche site `pages/settings/SiteEditor.tsx` (section Horizon : `HorizonChart` au
  doigt, « Importer un fichier », « Copier d'un site… », « Horizon plat », tableau des points) ;
  retour Android `decideBack` dans `shell/logic.ts`.
- Essai (non commité, à reprendre) : `pages/settings/sensors.ts` (+ tests : visée depuis angles
  W3C ou quaternion, moyenne circulaire, Polaire, Lune avec parallaxe, Soleil — comparés à
  astropy à 0,5° près) et `SensorTestScreen.tsx`.
- PC : `simplifyHorizonRdp` dans `frontend/src/utils/panoramaHorizon.ts` (réutilisable via
  `@shared`) ; `sunAltitudeDeg` dans `frontend/src/utils/theme.ts` (même formule que le Soleil de
  l'essai : à factoriser).

## Comportement

### Ouvrir
Fiche du site → section Horizon → bouton **« Relever au viseur »**. Plein écran par-dessus
l'application (barres masquées). Retour Android ou « ✕ » : quitter sans rien changer (confirmation
si un tracé existe). Premier usage : Android demande la permission caméra ; refusée → message et
retour à la fiche.

### Étape 1 — Caler l'azimut
- Choix de la référence, seulement parmi les utilisables à cet instant pour le site de la fiche :
  **Lune** (hauteur > 2°), **Polaire** (Soleil < −6°), **Mon ombre** (Soleil > 10° ; on vise le
  haut de l'ombre de sa tête, dos au Soleil), **Repère connu** (azimut saisi, 0–359,9°).
- Consigne courte avec la position calculée (« Lune : azimut 205,6°, hauteur 48,1°. Centrez-la
  dans la croix. »).
- **« Caler »** : moyenne de 1 s de visée ; l'écart avec la référence devient le décalage de la
  source. Pour un astre, l'écart de hauteur est affiché à titre de contrôle (> 2° : « visée
  douteuse, recommencez »).
- Source : gyroscope si disponible, sinon boussole + bandeau de précision réduite (décision 6).

### Étape 2 — Tracer
- Entre **« Démarrer le tracé »** et **« Arrêter le tracé »** (même bouton), chaque lecture (≈ 30/s) est
  enregistrée : azimut calé, hauteur, angle cumulé parcouru depuis le calage.
- Profil par degré d'azimut : pour chaque degré touché, la **hauteur maximale** visée dans ce
  degré (prudent : un obstacle n'est jamais abaissé par une lecture plus basse) ; un degré
  retracé remplace l'ancien.
- Bandeau du bas : profil 0–360° déjà tracé, secteurs non couverts grisés, trait de la direction
  actuelle ; en haut à gauche, azimut et hauteur visés ; indication « téléphone trop incliné »
  si |hauteur| > 85° (l'azimut n'a plus de sens ; 70° au départ, relevé le 19/12 : un arbre ou un toit à quelques mètres dépasse 70°).
- On peut arrêter, se repositionner et reprendre (secteur partiel possible) ; « Refermer » et
  « Terminer » arrêtent le tracé en cours.

### Étape 3 — Refermer (option) et terminer
- **« Refermer »** : revisez le point de départ du tracé (première lecture, azimut et hauteur
  rappelés à l'écran), « Mesurer l'écart » mesure l'écart final `e` avec la lecture de départ
  (même moyenne de 1 s ; hauteur à moins de 3°, sinon « Visée douteuse »). Aucun astre requis.
  Chaque point est corrigé de `−e × (t − t₀) / (T − t₀)` (`t` : angle parcouru au moment du
  point, `t₀` : au point de départ, `T` : angle total parcouru), puis le profil est recalculé. Message : « Tour refermé :
  écart de 1,1° corrigé ». Écart > 5° : « Relevé douteux (écart de 7°) : recommencez ou
  gardez-le en connaissance de cause ».
- **« Terminer »** (refermé ou non) : profil des degrés couverts, simplifié (Ramer–Douglas–Peucker,
  ε = 1°), hauteurs arrondies à 0,5° et ramenées à [0, 90] ; fusion avec l'horizon de la fiche :
  les points de l'ancien horizon dont l'azimut est dans un secteur couvert sont retirés, les
  nouveaux ajoutés (tour complet : tout est remplacé). Retour à la fiche, message « Horizon
  relevé (N points). Vérifiez-le puis enregistrez. ».

## Hors périmètre
Ligne tracée incrustée sur l'image de la caméra (demande le champ de la caméra : plus tard),
outil photo/panorama sur le téléphone, transfert du relevé vers le PC (déjà possible par
l'échange de configuration), étalonnage sur planètes ou étoiles autres que la Polaire.

## Risques
- **Capteurs absents sur un autre téléphone** (celui de Serge) : détection à l'ouverture ; ni
  gyroscope ni boussole → viseur indisponible avec explication.
- **Position du téléphone** : la direction visée vient de l'axe de la caméra arrière, quelle que
  soit l'orientation de l'écran ; le viseur reste en portrait.
- **Dérive plus forte sur un tour lent** : la fermeture la mesure et la corrige ; l'écart affiché
  sert de contrôle.
- **Hauteur maximale par degré** : une lecture parasite (geste brusque) peut créer un pic ;
  parade : ignorer les lectures quand la rotation dépasse un seuil (à régler aux essais) et
  retouche au doigt ensuite.
- Permission caméra refusée définitivement : message qui renvoie aux réglages Android.

## Critères de succès
1. Calage sur la Lune puis tour complet refermé : écart de fermeture ≤ 2°, profil cohérent avec
   la photo « jardin horizon » (toits, haie, saule aux bons azimuts à quelques degrés près).
2. Secteur partiel : seuls les azimuts parcourus changent dans la fiche.
3. Sans gyroscope (simulé) : repli boussole et bandeau affiché.
4. Retour Android pendant le relevé : retour à la fiche sans modification.
5. PC inchangé ; tests vitest (logique pure : calage, profil, fermeture, fusion, simplification).
