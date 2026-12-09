# <img src="icon.png" align="top" height="44"> PKTube

[Français](README.md) · [English](README_en.md)

Version **2026.12.89** · Android · arm64

PKTube est une application Android pour YouTube et YouTube Music, issue de [NouTube](https://github.com/nonbili/NouTube).

## Installation

Téléchargez l’APK `arm64` de la [dernière version de PKTube](https://github.com/mondary/Android_PKtube/releases/latest), puis ouvrez-le sur votre téléphone Android 8 ou plus récent. Pour les mises à jour suivantes, ouvrez **À propos → Vérifier la mise à jour** dans PKTube.

Voir le [changelog](CHANGELOG.md) pour l’historique des versions.

## Fonctionnalités

- Lecture en arrière-plan et blocage des publicités.
- Bibliothèque et historique locaux, sans connexion obligatoire.
- Téléchargement de vidéos et lecteur des flux RSS des chaînes YouTube.
- Chat en direct, piste audio originale, masquage des Shorts et styles CSS personnalisés.
- Le bouton flottant ouvre une liste défilante de services et garde sa position : YouTube, Music, Vidéocaster, les réseaux choisis et **Paramètres**. Le menu ⋮ disparaît sur Android ; les réglages réunissent préférences, options PK et apparence, l’**Extensions** y gère activer/désactiver/ajouter, et le bouton de mise à jour suit directement « À propos ». L’accueil sombre de **PK Vidéocaster** masque les commandes réservées aux pages. Les favoris, la bibliothèque importée et les pages enregistrées restent distincts : après ouverture, leur vignette affiche une capture locale de la page, conservée sur l’appareil. Un appui long sur une image permet de la télécharger ou de copier son adresse.
- Dans **Paramètres → Navigation**, choisissez le bouton flottant et sa couleur, un dock de stickers placé sur le bord de votre choix, ou des cartes de services à parcourir par balayage. Les cartes des réseaux affichent un aperçu de page lorsqu'il est disponible, conservé uniquement pendant la session. Le menu permet aussi de partager ou copier l'adresse de la page web active. Une petite poignée ouvre le dock ; touchez un service ou l’extérieur pour le refermer.
- Les réseaux ouverts par le bouton flottant restent séparés des onglets de Vidéocaster ; une adresse de réseau ouverte manuellement dans le navigateur reste un onglet normal. Les liens externes ouverts depuis X ou un autre site s’ouvrent aussi dans un nouvel onglet de ce navigateur, avec ses commandes, le partage, les téléchargements et les extensions. Le retour reste dans Vidéocaster et rejoint son accueil au début de l’historique, sans bouton de fermeture : le bouton flottant change de service, et la barre de titre de l’accueil se glisse aussi vers la gauche ou la droite pour changer. Les flux détectés d’une page portent le nom du serveur et la qualité, un seul flux par dossier de serveur. La **pastille média** reste disponible après une pause et propose lecture/pause ou le retour à la vidéo, même si un autre service est affiché.
- Le bouton **+** de l’accueil saisit une adresse ou importe une bibliothèque JSON/M3U depuis un lien (ou collée), sans l’inscrire dans l’application.
- **Un seul mini-lecteur pour toute l’application** : une vidéo YouTube continue dans un coin quand vous ouvrez un autre service, et une vidéo du navigateur y continue quand vous revenez sur YouTube. Les commandes lecture/pause et lien permettent de reprendre la vidéo en plein écran à la position actuelle. Les onglets de PK Vidéocaster sont conservés d’une session à l’autre.
- En plein écran, les commandes PK s’affichent automatiquement par-dessus le lecteur du site et se replient pour laisser accès à ses commandes. Elles donnent accès à la lecture/pause, à la vitesse (jusqu’à 2×), au cadrage, à la luminosité, au volume et aux flux détectés.
- Maintenez le doigt sur une vidéo en lecture pour passer temporairement à 2× ; relâchez pour retrouver la vitesse précédente. Fonctionne dans YouTube, Vidéocaster et le lecteur de flux.
- Ouvrez un flux direct compatible dans le lecteur Android pour changer de source sans quitter le lecteur, ou touchez l’icône **Chromecast** de la feuille des flux pour l’envoyer sur un appareil Cast. Choisissez la vitesse, le **zoom** (0–100 %) et la qualité avec les boutons du lecteur. Un double appui à gauche ou à droite recule ou avance de 10 s. **Éco** utilise le débit le plus bas proposé par la source. Glissez à gauche pour la luminosité et à droite pour le volume.
- **SponsorBlock** est installé au premier usage du navigateur pour passer les séquences sponsorisées ; uBlock Origin bloque les publicités. Le gestionnaire d’extensions s’ouvre aussi depuis les réglages, section Outils.
- Les champs de connexion compatibles utilisent le service d’autoremplissage Android. Si le fournisseur refuse le navigateur intégré, **Extensions → Ouvrir dans le navigateur système** permet de continuer dans une session séparée.
- Android Auto : recherche YouTube et lecture audio. Connectez votre compte YouTube dans PKTube pour accéder à **À regarder plus tard**, à vos playlists et à votre historique YouTube. Les playlists s’enchaînent même si l’autoplay général est désactivé ; les commandes **Précédent**, **Suivant**, **J’aime** et vitesse cyclique sont disponibles sur l’écran de la voiture, sans bouton de vitesse en double. Le son se met en pause pendant une annonce ou un appel, et reprend ensuite. Une vidéo lancée depuis la voiture joue sur la page YouTube du téléphone quand l’application est encore ouverte, pour que le son sorte par le même chemin.
- Diffusion TV : ouvrez **⋮ → Diffuser avec Web Video Caster** sur une vidéo pour transmettre son lien à l’application Android Web Video Caster.

## Captures

<img src="PKTube/store/screenshots/01-youtube.png" width="240" alt="YouTube sans publicité dans PKTube"> <img src="PKTube/store/screenshots/02-videocaster.png" width="240" alt="PK Vidéocaster et ses sites favoris"> <img src="PKTube/store/screenshots/03-mini-player.png" width="240" alt="Mini-lecteur d’une vidéo YouTube">

La page de présentation, la bannière et le kit média vivent dans [`PKTube/store/`](PKTube/store/index.html). Le projet Android et ses outils sont regroupés dans [`PKTube/`](PKTube/).

## Pistes en cours

La navigation en cartes s'inspire de Tinder, Stage Manager et Time Machine ; les aperçus YouTube et Music restent à développer. PK Vidéocaster vise une expérience inspirée de [Soul Browser](https://play.google.com/store/apps/details?id=com.mycompany.app.soulbrowser) et de [Web Video Caster](https://www.webvideocaster.app/). Une version Android TV et un récepteur sont à l'étude ; ces projets ne sont pas encore livrés et leur compatibilité avec des récepteurs tiers n'est pas établie.

## Projet d’origine

NouTube est également disponible sur [F-Droid](https://f-droid.org/packages/jp.nonbili.noutube), [TestFlight](https://testflight.apple.com/join/kkUdF2hV) et [ordinateur](https://github.com/nonbili/NouTube-Desktop), ainsi qu’en extension pour [Firefox](https://addons.mozilla.org/addon/noutube/) et [Chrome](https://chromewebstore.google.com/detail/noutube/cpmippodfdmialcoaegbbmhpdamodoif).

Consultez les [instructions de contribution](CONTRIBUTING.md) et les [traductions sur Weblate](https://hosted.weblate.org/projects/noutube).

## Soutenir

Soutenir PKTube sur [Ko-fi](https://ko-fi.com/pouark).
