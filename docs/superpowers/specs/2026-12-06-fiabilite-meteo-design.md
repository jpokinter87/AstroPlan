# Fiabilité de la météo : accord entre modèles — design

## Besoin

Nuit du 6 au 7/12/2026 à Vauréal : AstroPlan annonce un ciel couvert (87–100 % de nuages bas),
Clear Outside un ciel partiellement couvert (31–44 %). Diagnostic : Open-Meteo « best match »
suit ici le modèle ICON (DWD), alors que Météo-France, ECMWF et GFS prévoient un ciel dégagé et
UKMO un ciel mitigé. AstroPlan affiche un seul modèle sans dire qu'il est contredit.

Objectif : signaler quand la prévision est incertaine, avec le détail par modèle.

## Décisions (option 1 retenue par l'utilisateur)

- **Modèles comparés** : Météo-France (`meteofrance_seamless`), ECMWF (`ecmwf_ifs025`),
  ICON (`icon_seamless`), GFS (`gfs_seamless`), UKMO (`ukmo_seamless`).
- **Requête séparée** à Open-Meteo (`hourly=cloud_cover`, `models=…`), cache disque dédié
  (même TTL 1 h). La prévision principale (best match) et son cache ne changent pas. Échec réseau
  de cette requête : la météo principale s'affiche sans indicateur.
- **Calcul** (fonction pure) : pour chaque modèle, couverture totale moyenne sur les heures de la
  nuit utile (même filtre que `parse_hourly`). Écart = max − min des moyennes (≥ 2 modèles).
  - écart ≤ 20 points : « Modèles d'accord » ;
  - ≤ 45 points : « Modèles partiellement d'accord » ;
  - au-delà : « Prévision incertaine : les modèles divergent ».
- **API** : `WeatherForecast` gagne `models` (liste `{model_id, label_fr, mean_cloud_cover_pct}`),
  `models_spread_pct` et `agreement_fr` (absents si indisponibles).
- **UI** (Planifier, encadré « Météo nocturne ») : badge d'accord (vert / orange / rouge) et ligne
  « Météo-France 6 % · ECMWF 2 % · ICON 96 % · GFS 0 % · UKMO 74 % ».

## Hors périmètre

Les 7 prochaines nuits (même logique possible plus tard), choix du modèle principal.
