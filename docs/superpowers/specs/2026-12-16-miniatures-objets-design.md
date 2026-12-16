# Miniatures des objets (Planifier, Catalogue) — design

## Besoin

Accompagner chaque objet d'une miniature : en haut à droite de chaque fiche de cible planifiée
(*Planifier*), à gauche du texte dans la liste du *Catalogue* (colonne élargie).

## Décisions (validées le 16/12/2026)

- **Source mixte** : photo Wikimedia en petit format si elle existe, sinon vignette du relevé
  recommandé (Pan-STARRS si compacte et Déc > −28°, sinon DSS2), au champ recommandé.
- **Vignette Wikimedia** : largeur standard 250 px, URL dérivée de l'original selon le schéma
  Commons `…/thumb/a/ab/F.jpg/250px-F.jpg` (requête `?utm_…` ignorée) ; original direct s'il
  fait déjà ≤ 250 px. Cache disque `<digest>.thumb` à côté des métadonnées.
- **API** : `GET /api/catalog/{id}/thumbnail` → image, en-tête `X-AstroPlan-Thumb-Source`
  (`wikimedia` | `survey`) ; 204 hors ligne ; 404 hors catalogue (cibles libres : case vide).
- **Clic sur la miniature** : ouvre la visionneuse Photo HD (dans la liste, sans sélectionner
  la ligne).
- **Largeur** : `.split-layout` lit `--split-left` (350 px par défaut) ; le Catalogue passe 400 px.
- **Confidentialité** : l'identifiant de la cible part vers Wikimedia dès l'affichage de la
  miniature (documenté dans le README et le manuel).
