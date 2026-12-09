# Roadmap PKTube

Dernière mise à jour : 2026-12-09 — version 2026.12.99.

Ce fichier liste les demandes exprimées par l'utilisateur, leur statut réel, et ce qui
reste à faire. Il remplace les notes dispersées dans le changelog pour le pilotage.
Statuts : `conservé` (livré et gardé), `annulé` (retiré du code, à refaire sur une
meilleure base), `à faire` (demandé, non réalisé).

## Retour arrière de la 2026.12.97

Le code de l'application est revenu à l'état de la **v2026.12.85** : navigation limitée
aux **deux menus d'origine** (bouton flottant en éventail + dock de stickers), sans les
modes ajoutés ensuite. Seule l'infrastructure sans effet sur l'interface a été gardée.

## Demandes conservées (déjà livrées avant le retour arrière)

- [x] `conservé` Pastille média : lecture/pause et retour à la vidéo toujours
  disponibles, y compris après une pause (v2026.12.85).
- [x] `conservé` Les liens externes de X et des autres sites s'ouvrent dans un nouvel
  onglet du navigateur intégré, avec ses outils et extensions (v2026.12.85).
- [x] `conservé` Vérificateur de mises à jour sans API GitHub (plus d'erreur 403) et
  message d'erreur compréhensible (v2026.12.96, repris en 2026.12.97).
- [x] `conservé` Sauvegarde chiffrée de la clé de signature et build local signé
  (scripts `PKTube/scripts/`, workflow GitHub).
- [x] `conservé` Textes FR/EN sans mention « NouTube » (v2026.12.98).
- [ ] `à faire` Renommer le module natif `NouTubeView` : la tentative de la 2026.12.98
  a fait planter l'app au lancement (nom de vue incohérent), corrigée en 2026.12.99.
  À refaire avec la vue, le codegen et un test sur émulateur.

## Demandes annulées — à réimplémenter plus tard sur une meilleure base

- [ ] `annulé` Navigation supplémentaire : cartes **Stage Manager**, **Tinder** et
  **Time Machine** (cinq modes au total). Les ébauches livrées entre les versions
  2026.12.86 et 2026.12.90 ont été jugées inutilisables et retirées.
- [ ] `annulé` Bouton flottant en liste défilante et espacement des stickers
  (2026.12.86–87) : retirés, retour à l'éventail d'origine.
- [ ] `annulé` Aperçus de pages dans les cartes, partage et copie du lien depuis le
  menu des services (2026.12.89) : retirés avec les modes de navigation.
- [ ] `annulé` Picture-in-Picture de Vidéocaster en quittant l'application, avec
  lecture/pause, croix de fermeture et arrêt du son (2026.12.93–95) : jugé sans valeur,
  retiré. Le PiP existant du lecteur YouTube reste inchangé.
- [ ] `annulé` Portions chargées (buffer) affichées sur la timeline du lecteur
  (2026.12.94) : retiré.
- [ ] `annulé` Vitesses 0,75× et 1,75× ajoutées, 0,5× retirée (2026.12.91–92) :
  retiré, retour aux vitesses d'origine.

## Demandes à faire

- [ ] `à faire` Aucun « NouTube » nulle part : il reste les 17 autres fichiers de
  langue, les noms internes de classes et de dossiers (`nou-tube-view`,
  `noutubeview`), ainsi que les textes du projet amont hors FR/EN.
- [ ] `à faire` Vidéocaster fidèle à **Soul Browser** (partage de toute page, bloqueur
  de publicité visible, images et téléchargements, barre et menus personnalisables,
  gestes, mode une main) et aux fonctions de **Web Video Caster** (choix du média et de
  l'appareil, pilotage). Benchmark clean room à réaliser avant toute reprise.
- [ ] `à faire` Version **Android TV** : application vidéo pour téléviseur et
  récepteur pour le téléphone. À l'étude ; aucune compatibilité avec les récepteurs
  tiers n'est établie.
- [ ] `à faire` Reprise des demandes annulées ci-dessus, une par une, validées sur
  téléphone avant publication.
