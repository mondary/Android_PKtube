# PLAN — landing PKTube (store/)

## Direction

Éditorial sombre, inspiré du cinéma : noir minéral (#0a0a0c), papier crème (#f4efe6), un seul accent corail (#ff5a4e). Titres Instrument Serif, texte Inter. Grain discret, un halo unique derrière le hero, captures réelles dans des cadres de téléphone. Une animation signature : les téléphones du hero entrent en éventail puis se redressent, et la section mini-lecteur épingle le téléphone pendant que les trois états s’allument.

## Storyboard

| Section | Promesse | Source | Mouvement | Mobile |
|---|---|---|---|---|
| Hero | YouTube + navigateur + lecteur, un seul mini-lecteur | Captures 01, 02, 03 | Entrée en timeline, parallaxe légère des téléphones | Un seul téléphone, titre réduit |
| Preuve | Zéro pub, hors connexion, un mini-lecteur | Texte | Reveal au scroll | Colonnes empilées |
| 01 YouTube | YouTube sans compromis | Capture 01 (recherche Big Buck Bunny) | Reveal du texte et de la capture | Empilé |
| 02 PK Vidéocaster | Un navigateur qui lit tout | Capture 02 (favoris CinePulse, Coflix, FS3) | Reveal, contraste papier | Empilé |
| 03 Mini-lecteur | Une seule vidéo, sans doublon | Capture 03 (mini sur PK Vidéocaster) | Étapes activées au scroll, téléphone parallaxe | Pas de pin, étapes empilées |
| 04 Lecteur | Le lecteur qui s’adapte | Boutons UI (schéma) | Reveal des panneaux | Une colonne |
| 05 Voiture | La voiture aussi | Panneau illustratif (pas de capture Android Auto disponible) | Reveal | Une colonne |
| 06 Réglages | Vos réglages | Chips UI | Reveal | Une colonne |
| Installer | Trois gestes | Texte | Reveal | Boutons pleine largeur |

## Captures

- `screenshots/01-youtube.png` : recherche « Big Buck Bunny » dans PKTube (émulateur Android, données réelles).
- `screenshots/02-videocaster.png` : accueil PK Vidéocaster, favoris CinePulse / Coflix / FS3 (favori de test supprimé avant capture).
- Cette capture montre encore l’ancien carrousel de la 2026.12.49 ; refaire une capture réelle du nouvel accueil avant toute nouvelle publication de la landing.
- `screenshots/03-mini-player.png` : mini-lecteur d’une vidéo YouTube au-dessus de l’accueil PK Vidéocaster.
- Pas de capture Android Auto : l’écran voiture n’est pas disponible sur l’émulateur ; la section utilise un panneau illustratif, sans prétendre à une capture.

## Réception

- 390/500, 768, 1440, 1920 px : pas de débordement horizontal, titres lisibles, captures nettes.
- FR par défaut, EN détecté par `navigator.languages` (défaut FR), bascule manuelle mémorisée, sans JS la page FR reste complète.
- `prefers-reduced-motion` : aucune animation, tout visible.
- Clavier : skip link, focus visible, boutons de langue avec `aria-pressed`.
- Liens : APK vers `releases/latest`, Ko-fi vers `https://ko-fi.com/pouark`, GitHub et changelog.
- Contenu initial sous 1,5 Mo hors médias différés (polices woff2 + WebP + GSAP local).
