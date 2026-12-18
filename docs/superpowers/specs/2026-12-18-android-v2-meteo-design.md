# Android v2 — Météo heure par heure et 7 nuits, consultables hors ligne — design

## Besoin

Premier chantier de la v2 Android (voir `2026-12-17-application-android-design.md`, périmètre V2) :
voir sur le téléphone la météo de la nuit choisie et des 7 prochaines nuits, **y compris sur le
site d'observation sans réseau**. Commencé sans attendre les retours terrain de Serge.

## Décisions (interview du 18/12/2026)

| Sujet | Décision |
| :--- | :--- |
| Emplacement | **Bandeau compact dans « Ce soir »**, sous le résumé de la nuit ; un toucher ouvre une **feuille Météo** (heures en liste verticale + 7 nuits, toucher une nuit = la choisir). Toujours 3 onglets. |
| Hors ligne | **Dernière prévision gardée, avec son âge** ; rafraîchie automatiquement à chaque ouverture avec réseau (les 7 nuits complètes du site, en un appel). Profite aussi au PC. |
| Fenêtre dégagée | Bouton bascule **« ☁ Fenêtre dégagée »** à côté d'« Options » dans « Ce soir » (à la place de « Recalculer », devenu inutile : tout est recalculé automatiquement ; décision du 18/12), désactivé par défaut ; la fenêtre est marquée sur la frise. |

## Existant réutilisé

- Moteur (`services/weather.py`, `services/week_ahead.py`, routes `/weather` et `/weather/week`) :
  prévision horaire de la nuit, accord entre 5 modèles, fenêtre la plus dégagée, 7 nuits et
  « meilleure nuit ». Déjà disponible dans Pyodide par le transport `fetch`.
- Interface PC : `utils/weather.ts` (`weatherLevel`, seuils de couleur), `ModelAgreement`,
  `NightTimeline`, types `WeatherForecast` / `WeekAhead`.

## Ce qui manque aujourd'hui

1. Le cache disque a une durée de vie d'1 h : passé ce délai il est **ignoré**, et hors ligne la
   réponse devient « Météo indisponible » même si une prévision de quelques heures est sur le disque.
2. Le cache « 7 nuits » est indexé par la date de début : préchargé le jeudi, il n'est plus trouvé
   le vendredi.
3. La réponse ne dit pas **de quand date** la prévision.

## Conception

### Moteur (Python, commun PC et mobile)

- **Repli sur cache périmé** : si le cache est périmé (> 1 h) et que l'appel Open-Meteo échoue,
  on utilise le cache périmé au lieu de renoncer. Avec réseau, rien ne change (cache frais ou
  nouvel appel).
- **Dernière prévision du site** : chaque appel « 7 nuits » réussi écrit aussi un instantané par
  lieu (latitude, longitude, fuseau ; sans date) : prévision complète sur 8 jours (sans les
  5 modèles, pour ne pas doubler l'appel ; l'accord des modèles reste gardé pour les nuits déjà
  consultées, grâce au repli périmé). Hors ligne, si ni le cache de la nuit ni celui de la semaine ne sont présents, la nuit
  et la semaine sont tirées de cet instantané, tant qu'il couvre les heures demandées.
- **Âge** : `WeatherForecast` et `WeekAhead` gagnent `fetched_at_utc` (heure du téléchargement)
  et `stale` (vrai si la prévision vient d'un repli hors ligne). Champs optionnels : le PC
  continue de fonctionner sans les afficher (affichage de l'âge sur PC : non demandé).
- L'heure de téléchargement est la date de modification du fichier de cache (pas de format
  nouveau sur le disque, sauf l'instantané).

### Mobile

- `pages/tonight/WeatherBanner.tsx` : icône et note, nuages moyens, vent max, risque de rosée,
  accord des modèles ; si `stale`, une ligne « Prévision de 14 h 10 · hors ligne ». Indisponible :
  le message du moteur sur une ligne discrète. Toucher → feuille de l'App `"weather"` (fermée par
  le retour Android comme les autres feuilles).
- `pages/tonight/WeatherSheet.tsx` :
  - en tête : fenêtre la plus dégagée, avertissement rosée, âge de la prévision ;
  - **heures en liste verticale** (une ligne par heure : heure, barre de nuages bas/moyens/hauts
    et total, température, écart de rosée, rafales, pluie), couleurs de `weatherLevel` ;
  - **7 prochaines nuits** (note, nuages, Lune, « Meilleure nuit ») : toucher une nuit change la
    nuit de la barre haute et ferme la feuille.
- Chargement dans `TonightPage` : météo de la nuit + semaine à chaque changement de site ou de
  nuit (la semaine rafraîchit l'instantané : c'est le téléchargement automatique). Réponses
  périmées ignorées, comme pour le plan.
- **Fenêtre dégagée** : interrupteur dans `OptionsSheet` ; actif, le calcul attend la météo puis
  passe `window_start_utc` / `window_end_utc` à `generatePlan` (comme `PlannerPage`). Sans fenêtre
  (météo indisponible ou ciel couvert), le plan porte sur toute la nuit et le bandeau le dit.
- `NightTimeline` (partagé) : prop optionnelle `highlight` (début, fin) qui teinte la fenêtre ;
  le PC ne la passe pas, son affichage est inchangé.

## Hors périmètre

Âge de la prévision affiché sur PC ; choix d'un autre site à précharger ; notification météo ;
radar ou carte nuageuse.

## Critères de succès

- Tests pytest : repli sur cache périmé, instantané du site lu le lendemain hors ligne,
  `fetched_at_utc` / `stale` justes ; aucun test PC existant cassé.
- Vitest : fonctions pures du mobile (âge, lignes horaires, choix de fenêtre).
- Téléphone : avec réseau, bandeau + feuille + 7 nuits ; puis **mode avion** (et le lendemain) :
  la dernière prévision s'affiche avec son âge ; l'option fenêtre dégagée restreint le plan.
