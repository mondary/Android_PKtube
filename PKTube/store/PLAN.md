# PLAN — landing PKTube (store/)

## Direction

Éditorial sombre, inspiré du cinéma : noir minéral (#0a0a0c), papier crème (#f4efe6), un seul accent corail (#ff5a4e). Titres Instrument Serif, texte Inter. Grain discret, un halo unique derrière le hero, captures réelles dans des cadres de téléphone. Une animation signature : les téléphones du hero entrent en éventail puis se redressent, et la section mini-lecteur épingle le téléphone pendant que les trois états s’allument.

## Storyboard

| Section | Promesse | Source | Mouvement | Mobile |
|---|---|---|---|---|
| Hero | YouTube + navigateur + lecteur, un seul mini-lecteur | Captures 01, 02, 03 | Entrée en timeline, parallaxe légère des téléphones | Un seul téléphone, titre réduit |
| Preuve | Zéro pub, hors connexion, un mini-lecteur | Texte | Reveal au scroll | Colonnes empilées |
| 01 YouTube | YouTube sans compromis | Capture 01 (Big Buck Bunny en lecture) | Reveal du texte et de la capture | Empilé |
| 02 PK Vidéocaster | Un navigateur qui lit tout | Capture 02 (flux détecté dans la page) | Reveal, contraste papier | Empilé |
| 03 Mini-lecteur | Une seule vidéo, sans doublon | Capture 03 (barre lecture en cours sur PK Vidéocaster) | Étapes activées au scroll, téléphone parallaxe | Pas de pin, étapes empilées |
| 04 Lecteur | Le lecteur qui s’adapte | Boutons UI (schéma) | Reveal des panneaux | Une colonne |
| 05 Voiture | La voiture aussi | Panneau illustratif (pas de capture Android Auto disponible) | Reveal | Une colonne |
| 06 Réglages | Vos réglages | Chips UI | Reveal | Une colonne |
| Installer | Trois gestes | Texte | Reveal | Boutons pleine largeur |

## Captures

- `screenshots/01-youtube.png` : lecture de Big Buck Bunny dans PKTube (émulateur Android 2026.12.181, contenu réel).
- `screenshots/02-videocaster.png` : page de démonstration CINE servie en local, flux détecté et lu dans PK Vidéocaster (émulateur 2026.12.181).
- `screenshots/03-now-playing.png` : barre « lecture en cours » en bas d’une page PK Vidéocaster (émulateur 2026.12.181).
- `screenshots/04-cast-remote.png` : télécommande Cast sombre reliée à PKTube TV (volume, langues, sous-titres, vitesse, résolution, avance du tampon).
- `screenshots/05-player-gestures.png` : lecteur Android pendant le geste de vitesse (1,14×).
- `screenshots/06-pktube-tv.png` : écran d’accueil de PKTube TV (émulateur TV 1280×720, 2026.12.175).
- Aucune capture Android Auto : l’écran voiture n’est pas disponible sur l’émulateur ; la section utilise un panneau illustratif.

## Réception

- 390/500, 768, 1440, 1920 px : pas de débordement horizontal, titres lisibles, captures nettes.
- FR par défaut, EN détecté par `navigator.languages` (défaut FR), bascule manuelle mémorisée, sans JS la page FR reste complète.
- `prefers-reduced-motion` : aucune animation, tout visible.
- Clavier : skip link, focus visible, boutons de langue avec `aria-pressed`.
- Liens : APK vers `releases/latest`, Ko-fi vers `https://ko-fi.com/pouark`, GitHub et changelog.
- Contenu initial sous 1,5 Mo hors médias différés (polices woff2 + WebP + GSAP local).
