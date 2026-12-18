# Sessions sauvegardées (téléphone + rouvrir sur le PC) — conception

*Chantier v2 de l'application Android, cadré avec JP le 18/12/2026.*

## Besoin

Serge prépare sa soirée (à la maison ou sur place) et veut **retrouver exactement ce plan plus
tard sur le terrain**, hors ligne, même si entre-temps il a changé les options ou la date dans
l'application. Tout reste sur l'appareil : **aucun transfert PC ↔ téléphone**.

## Décisions de JP

| # | Question | Décision |
|---|----------|----------|
| 1 | Usage prioritaire | Garder et rouvrir sur le téléphone (tout local) |
| 2 | Que montre « Rouvrir » | **Plan figé** par défaut, plus un bouton **« Recalculer avec ces cibles »** |
| 3 | Emplacement (téléphone) | Bouton **« Sessions »** dans *Ce soir*, à côté d'*Options* et *☁ Fenêtre dégagée*, qui ouvre une feuille ; pas de 4e onglet |
| 4 | Nom | Prérempli comme sur le PC (`2026-12-18 — M42 + M31`), modifiable avant de sauvegarder ; pas de notes |
| 5 | PC | Ajouter aussi **« Rouvrir »** (même comportement) dans *Sessions sauvegardées* du Planificateur |

## Existant

- Moteur : `SavedSession` (`src/astroplan/storage/repositories.py`) contient nom, date, site,
  rig, nombre de cibles, crépuscule et le `NightPlan` complet (créneaux, scores, cadrage,
  orientation). Routes `GET/POST/DELETE /api/planner/sessions`, client `api.listSessions`,
  `saveSession` et `deleteSession`, partagé PC et téléphone.
- Téléphone : moteur Pyodide, base SQLite persistée dans IndexedDB : les sessions survivent
  déjà à la fermeture de l'application. **Aucune modification du moteur n'est nécessaire.**
- PC : la liste ne permet que de supprimer.

## Comportement

### Sauvegarder (téléphone)
Feuille « Sessions » : en haut, un champ nom prérempli et le bouton **« Sauvegarder ce plan »**,
qui enregistre le programme **affiché** (alternative choisie ou plan ajusté à la frise), avec le
site, le rig, la date et le crépuscule courants. Le bouton est désactivé s'il n'y a pas de plan.
Un message confirme la sauvegarde ; la session apparaît en tête de la liste.

### Lister et supprimer
Liste triée comme le moteur (nuit la plus récente d'abord). Chaque ligne : nom, date, cibles,
couverture, et deux actions : **Rouvrir** et **Supprimer** (avec confirmation). Si le site ou le
matériel de la session n'existe plus, la ligne l'indique et **Rouvrir** est désactivé (supprimer
reste possible).

### Rouvrir : plan figé
1. L'application **bascule sur le contexte de la session** : site, matériel, date et crépuscule
   de la session, et **nombre de cibles** égal à celui du programme sauvegardé (décision de JP
   du 18/12 : le nombre affiché doit correspondre au programme ; la durée minimale suggérée
   suit, comme lors d'un appui sur le nombre de cibles). Le calcul normal tourne en dessous, ce qui fournit les heures de nuit, la Lune
   et l'horizon de cette nuit-là.
2. Le programme affiché est **celui de la session, tel quel** (créneaux, scores, cadrage,
   orientation). Les courbes d'altitude sont obtenues par `/api/planner/evaluate` avec les
   créneaux sauvegardés (calcul local, hors ligne) ; seul `curves_by_target` est utilisé.
3. Un bandeau **« Session : <nom> »** surmonte le programme, avec deux boutons :
   - **« Recalculer avec ces cibles »** : les cibles de la session **remplacent** les cibles
     épinglées, le nombre de cibles prend leur nombre, et le bandeau disparaît ; on retrouve le
     calcul normal ;
   - **« Fermer »** : le bandeau disparaît et le plan calculé du contexte s'affiche.
4. Pendant l'affichage figé, la frise est **en lecture seule** (pas de glisser) et les
   alternatives sont masquées. Sur le téléphone, la météo reste celle de la nuit affichée (la
   date ayant basculé sur celle de la session).
5. Tout changement de site, de matériel, de date, de crépuscule, d'options ou d'épingles
   **ferme** la session ouverte (on n'affiche jamais un plan figé dans un autre contexte).

### PC
Même comportement dans le Planificateur : bouton **Rouvrir** à côté de **Supprimer** dans
*Sessions sauvegardées*, même bandeau et mêmes deux boutons. La sauvegarde PC est inchangée.

## Hors périmètre
Transfert PC ↔ téléphone, notes, renommer après coup, export PDF depuis le téléphone,
modification d'une session sauvegardée.

## Risques
- **Contexte asynchrone** : la bascule de site/date déclenche un calcul ; il ne doit pas fermer
  la session qu'on vient d'ouvrir. Règle : la session est fermée par une *action* de
  l'utilisateur, pas par le résultat du calcul.
- Sessions anciennes dont la cible n'est plus au catalogue : `/evaluate` échoue → plan figé
  affiché sans courbes, avec un message discret.

## Critères de succès
- Sur le téléphone : sauvegarder, fermer l'application, la rouvrir hors ligne, rouvrir la
  session → même programme, courbes présentes ; « Recalculer avec ces cibles » donne un plan
  avec ces cibles.
- Sur le PC : rouvrir une session sauvegardée affiche son plan figé.
- Tests verts (Python, PC, mobile, test croisé), captures de l'UI à chaque lot.
