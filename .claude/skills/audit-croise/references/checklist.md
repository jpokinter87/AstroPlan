# Grille de lecture par axe

Parcourir chaque axe pour chaque fichier pertinent. Les questions sont des pistes :
un « oui » devient une hypothèse à vérifier en phase 3, pas un constat.

## 1. Justesse métier (priorité absolue)
- Les formules, unités, repères et conventions sont-ils corrects ? (degrés/radians,
  UTC/local, repères de coordonnées, origine des angles, arrondis.)
- Les conversions entre repères/représentations gardent-elles la même origine ?
  (ex. géocentrique vs barycentrique, local vs UTC, index d'échantillon vs temps réel.)
- Les hypothèses implicites tiennent-elles ? (pas d'échantillonnage « supposé » constant,
  tri supposé, unicité supposée.)
- Les cas limites du domaine sont-ils traités ? (valeurs extrêmes, absence de solution,
  valeurs manquantes, frontières incluses/exclues, passage de minuit, années bissextiles,
  latitudes extrêmes, listes vides.)
- Les valeurs manquantes sont-elles remplacées par des défauts trompeurs (0, « OK ») ?
- Les docstrings promettent-elles plus que le code (« optimal exact », « garanti ») ?
- Les tests vérifient-ils une vérité externe ou seulement la sortie actuelle du code ?

## 2. Intégrité des données
- Une opération « ajouter » écrase-t-elle un existant (upsert silencieux) ?
- Suppressions : cascade, orphelins, invariants (ex. « exactement un élément par défaut »).
- Identifiants fournis par le client : collision → erreur 500 ?
- Évolution du schéma : migrations ? Données sérialisées (JSON en base) relisibles après
  changement de modèle ?
- Transactions : lecture-vérification-écriture atomique ?

## 3. Sécurité
- Exposition réseau : interface d'écoute, authentification, validation de l'en-tête Host
  (DNS rebinding), CORS (`allow_credentials`, origines).
- CSRF : un endpoint qui change l'état accepte-t-il une requête « simple » (form POST,
  sans corps JSON) ? Gravité accrue s'il déclenche des commandes système.
- Injection : SQL (requêtes paramétrées ?), commandes shell, chemins (traversée),
  gabarits/markup (HTML, PDF), CSV (formules), désérialisation.
- Secrets et données personnelles dans les logs, exports, archives de diagnostic.
- Exécution de code à distance indirecte : mise à jour automatique, `npm`/`pip` lancés
  depuis l'API, scripts de build.
- Dépendances : vulnérabilités connues, versions non bornées.

## 4. Robustesse et gestion d'erreurs
- Appels externes : timeouts, réponses invalides, cache corrompu, hors-ligne.
- Exceptions non capturées → 500 ; messages d'erreur exploitables par l'utilisateur ?
- Le succès est-il annoncé alors qu'une étape a échoué (retour ignoré) ?
- Concurrence : requêtes asynchrones arrivant dans le désordre, double clic, état partagé.
- Asynchrone : calcul CPU ou E/S bloquante dans une boucle d'événements.

## 5. Interface utilisateur
- Erreurs silencieuses (promesse sans `catch`, échec seulement journalisé).
- Actions destructrices sans confirmation.
- Messages d'erreur illisibles (objet affiché au lieu du texte).
- Conditions de course entre requêtes successives (dernière réponse gagnante ?).
- Accessibilité de base : focus, clavier, libellés, contraste, modales.
- Cohérence affichage/serveur (fuseau horaire, unités, arrondis).

## 6. Performance
- Complexité des chemins critiques ; mesures réelles vs objectifs de la spec.
- Requêtes N+1, recalculs dupliqués, charges utiles surdimensionnées.

## 7. Tests et qualité
- Couverture réelle des comportements (pas seulement des lignes).
- Absence de tests sur le cœur métier ou sur les chemins d'erreur.
- Lint/format/typage : tout le dépôt ou seulement une partie en CI ?
- Code mort, duplication de logique entre couches (ex. même calcul en front et back).

## 8. Exploitation, release, packaging
- CI : que vérifie-t-elle réellement ? Que laisse-t-elle passer ?
- Hooks, scripts de release, tags : cohérence, cas d'échec.
- Packaging : l'artefact installé fonctionne-t-il hors du dépôt source ?
- Mécanisme de mise à jour : idempotent, réversible, vérifie ses étapes ?

## 9. Conformité documentation / spécification / licences
- Fonctions promises par la spec ou le README absentes ou divergentes.
- Licence du projet présente ? Obligations des données/bibliothèques tierces
  (attribution, partage à l'identique) respectées ?
- Affirmations factuellement fausses dans la doc (« aucune donnée personnelle »).
