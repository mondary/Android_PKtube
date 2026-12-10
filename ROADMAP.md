# Roadmap PKTube

Base retenue : **v2026.12.79**, publiée sous le numéro **2026.12.100** (contenu identique,
seul le numéro monte pour que les installations existantes puissent mettre à jour).
Tests sur téléphone : la 79 fonctionne et le PiP se comporte mieux que dans les versions
suivantes ; la dégradation commence à la 81.

Légende : `gardé` = présent dans la base 79 et conservé tel quel · `à refaire` = demande
formulée mais retirée par la restauration, à réimplanter proprement · `fait` = réimplantée
depuis la base 79 · `abandonné` = demande retirée et non retenue.

## Ce qui existait déjà dans la base 79 (`gardé`)

- Pastille média discrète et déplaçable, barre média unique, Picture-in-Picture de
  YouTube, mini-lecteur dans le coin.
- Deux menus de navigation : bouton flottant en éventail et dock de stickers.
- Navigateur Vidéocaster : onglets conservés, uBlock Origin et SponsorBlock, détection
  des flux, lecteur natif, partage/copie depuis les menus natifs, favoris et captures.
- Blocage des publicités, téléchargements, lecteur RSS, Android Auto, Chromecast.

## Demandes formulées entre la 80 et la 99

| # | Demande | Fait dans | Statut | Raison / suite |
|---|---|---|---|---|
| 1 | Mini-lecteur : lecture/pause + retour à la vidéo | .81 | `à refaire` | Le mini-lecteur YouTube d'abord, puis la pastille. À refaire avec un test sur appareil. |
| 2 | Pastille média : reste visible en pause, play/pause et retour | .85 | `à refaire` | Retirée avec la restauration. Base saine, peu risquée. |
| 3 | Navigation par stickers configurable (dock, bord) | .83 | `gardé` | Déjà dans la 79. |
| 4 | Couleur du bouton flottant | .82 | `à refaire` | Petit ajout isolé, faible risque. |
| 5 | Liens externes de X ouverts dans un onglet du navigateur intégré | .85 | `à refaire` | Corrige une vraie gêne (fenêtre Gecko parasite). À réimplanter en premier. |
| 6 | Liens `target="_blank"` routés vers les onglets | .85 | `à refaire` | Même chantier que 5. |
| 7 | Vue en cartes (mode unique) | .88 | `abandonné` | Jugée inutile ; remplacée par les demandes 8-10 puis retirée. |
| 8 | Stage Manager (cartes côte à côte) | .90 | `abandonné` | « De la merde », retiré. Ne pas refaire sans maquette validée. |
| 9 | Tinder (cartes à balayer) | .90 | `abandonné` | Idem. |
| 10 | Time Machine (liste étagée) | .90 | `abandonné` | Idem. |
| 11 | Bouton flottant en liste défilante (anti-recouvrement) | .86 | `abandonné` | L'éventail d'origine est préféré. |
| 12 | Espacement des stickers inclinés | .87 | `à refaire` | Correction visuelle simple, sans effet de bord. |
| 13 | Aperçus de pages dans les cartes | .89 | `abandonné` | Lié aux cartes, abandonné avec elles. |
| 14 | Partage / copie de l'URL depuis le menu des services | .89 | `à refaire` | Utile ; le navigateur n'offre pas ce partage partout. |
| 15 | Vitesses 1x à 2x (dont 0,75× et 1,75×) | .101 | `fait` | Liste unique partout : 1x, 1,25x, 1,5x, 1,75x et 2x. |
| 16 | Retrait de la vitesse 0,5× | .101 | `fait` | Toutes les vitesses hors de 1x–2x sont retirées, 0,5× comprise. |
| 17 | PiP Vidéocaster en quittant l'app (lecture/pause, croix) | .93–.95 | `à refaire` | Trois tentatives, résultat jugé nul. À reprendre à zéro, avec test sur appareil. |
| 18 | Fermeture du PiP qui arrête le son | .102 | `fait` | La croix ou le glissement vers le bas arrête la lecture ; l’agrandissement la conserve. |
| 19 | Buffer (portions chargées) sur la timeline | .104 | `fait` | La barre du lecteur de page distingue le buffer de la position, sans combler les trous. |
| 20 | Vérificateur de mises à jour sans API GitHub (403) | .96 | `à faire` | Vraie panne (quota par IP). Correctif technique indépendant de l'UI. |
| 21 | Zéro « NouTube » visible | .97–.99 | `à faire` | Tentative ratée (crash). À refaire avec la vue native, le codegen et un test émulateur. |
| 22 | Docs FR/EN synchronisées + roadmap | .85–.99 | `gardé` | Ce fichier et les README. |

## Demandes structurantes (chantiers)

- [ ] `à faire` **Vidéocaster proche de Soul Browser** : partage de toute page, bloqueur
  visible avec exception par site, images et téléchargements (appui long fiable), barre
  et menus personnalisables, gestes, mode une main. Benchmark clean room d'abord.
- [ ] `à faire` **Fonctions Web Video Caster** : choix du média et de l'appareil,
  pilotage de la lecture, sous-titres ; diagnostic clair des échecs.
- [ ] `à faire` **Android TV** : application vidéo sur téléviseur et récepteur pour le
  téléphone. À l'étude ; compatibilité avec des récepteurs tiers non établie.

## Règle de travail

Une demande à la fois, testée sur émulateur **et** téléphone avant publication. Aucune
version publiée sans vérification du lancement et des fonctions touchées.
