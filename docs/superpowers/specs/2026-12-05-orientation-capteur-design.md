# Orientation du capteur choisie par cible — design

## Besoin

Pour les rigs qui permettent la rotation du capteur (`allow_camera_rotation` : rigs perso,
DWARFLAB Draco / Draco SHO), pouvoir choisir l'orientation du capteur **par cible**, depuis
l'aperçu « Cadrage & Mosaïque ». Le choix est **mémorisé par couple (rig, cible)** et repris
partout : catalogue, plan automatique, plan ajusté, sauvegarde de session et exports.

Existant : l'aperçu propose déjà un curseur PA 0–179°, mais purement visuel (rien n'est gardé) ;
le planificateur choisit seul l'angle optimal (axe de l'objet ou +90°).

## Décisions

- **Stockage** : table `framing_orientations (rig_id, target_id, camera_pa_deg, updated_at)`,
  clé primaire `(rig_id, target_id)`, `FOREIGN KEY rig_id → rigs ON DELETE CASCADE`.
  Créée par `CREATE TABLE IF NOT EXISTS` (aucune migration nécessaire).
- **API** (`/api/rigs/{rig_id}/orientations/{target_id}`) :
  - `GET` → `{camera_pa_deg: float | null}` (null = Auto) ;
  - `PUT {camera_pa_deg}` (0 ≤ PA < 180) → mémorise ; 400 si le rig ne tourne pas ;
  - `DELETE` → retour en Auto.
- **Prise en compte** : `PlanRequest.camera_pa_by_target` (domaine pur) alimenté par la route
  `/plan` ; `catalog/tonight` et `catalog/{id}/detail` (sans PA explicite) appliquent l'angle
  mémorisé. `/planner/evaluate` reçoit déjà le PA de chaque créneau depuis le frontend.
  Un rig sans rotation ignore l'angle (comportement existant d'`analyze_framing`).
- **UI** (aperçu, rigs rotatifs seulement) : boutons **Auto / Paysage / Portrait** + curseur
  d'angle. Paysage = grand côté du capteur Est–Ouest, Portrait = grand côté Nord–Sud
  (le PA correspondant dépend du rapport largeur/hauteur du capteur). Le choix est enregistré
  automatiquement (curseur : enregistrement différé de 400 ms). Dans le planificateur, fermer
  l'aperçu après un changement réévalue le plan affiché (plan « Ajusté »).

## Hors périmètre

Orientation par défaut au niveau du rig ; rotation de champ (monture alt-az).
