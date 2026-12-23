# <img src="icon.png" align="top" height="44"> PKTube

[Français](README.md) · [English](README_en.md)

**Tout YouTube. Tous vos écrans. Un seul lecteur.**

Version **2026.12.181** · Android 8+ · APK arm64

PKTube réunit dans une seule application Android :

- **YouTube sans publicité** : lecture en arrière-plan, téléchargements, bibliothèque et historique locaux, sans compte obligatoire.
- **PK Vidéocaster** : un navigateur Gecko avec uBlock Origin et SponsorBlock, un accueil streaming à favoris en vignettes, des onglets conservés, Cast et DLNA.
- **Un lecteur universel** pour les flux HLS, DASH et directs : vitesse, qualité, cadrage, cache disque, pré-téléchargement et gestes réglables.
- **Un seul mini-lecteur** qui suit la lecture d’une app à l’autre, jusqu’à Android Auto et à la télécommande des TV.

## Installation et mises à jour

Téléchargez l’APK `arm64` de la [dernière version de PKTube](https://github.com/mondary/Android_PKtube/releases/latest) et ouvrez-le sur un téléphone Android 8 ou plus récent. L’APK est signé avec un certificat stable : les versions suivantes s’installent par-dessus sans désinstaller l’application.

Pour les mises à jour suivantes, ouvrez **Réglages → Vérifier la mise à jour**, en haut de l’écran. Le canal **Stable** ne reçoit que les versions validées ; le canal **Dev** reçoit les builds de test en pré-version.

Voir le [changelog](CHANGELOG.md) pour l’historique des versions.

## YouTube

- Lecture en arrière-plan et blocage des publicités.
- **Lecteur YouTube** : le bouton plein écran force le paysage, la sortie ramène à la liste en portrait. Pour passer de l’un à l’autre en tournant le téléphone, laissez activés **Paramètres → YouTube → Lecture et affichage → Plein écran automatique en paysage** et la rotation automatique d’Android.
- Bibliothèque et historique locaux, sans connexion obligatoire.
- Téléchargement de vidéos et lecteur des flux RSS des chaînes YouTube.
- Chat en direct, piste audio originale, masquage des Shorts et styles CSS personnalisés.
- Les liens externes des descriptions et des commentaires YouTube s’ouvrent avec le sélecteur d’applications Android.
- En plein écran, **Audio** règle le volume et la voix, **CC** les sous-titres.
- Partage d’une vidéo à la position en cours : la feuille de partage ajoute un lien au timecode (par exemple 12:34), qui rouvre YouTube exactement à ce moment, en plus du lien normal.

## PK Vidéocaster

- **Navigateur** : PK Vidéocaster utilise Gecko (Firefox). uBlock Origin bloque les publicités et **SponsorBlock** est installé au premier usage du navigateur pour passer les séquences sponsorisées. Le gestionnaire d’extensions s’ouvre depuis les réglages, section Outils.
- Le bouton flottant ouvre les services en arc de cercle ou en dock le long du bord, au choix dans **Paramètres → Interface**, et garde sa position : YouTube, Music, Vidéocaster, les réseaux activés dans **Réglages → Réseau → Réseaux sociaux** et **Paramètres**. Le menu ⋮ disparaît sur Android ; les réglages réunissent préférences, options PK et apparence, l’**Extensions** y gère activer/désactiver/ajouter, et le bouton de mise à jour suit directement « À propos ».
- L’accueil sombre de **PK Vidéocaster** masque les commandes réservées aux pages. Les favoris, la bibliothèque importée et les pages enregistrées restent distincts : après ouverture, leur vignette affiche une capture locale de la page, conservée sur l’appareil. Un appui long sur une image permet de la télécharger ou de copier son adresse.
- Les réseaux ouverts par le bouton flottant restent séparés des onglets de Vidéocaster ; une adresse de réseau ouverte manuellement dans le navigateur reste un onglet normal. Le retour reste dans Vidéocaster et rejoint son accueil au début de l’historique, sans bouton de fermeture : le bouton flottant change de service, et la barre de titre de l’accueil se glisse vers la gauche ou la droite pour changer.
- Les flux détectés d’une page portent le nom du serveur et la qualité, un seul flux par dossier de serveur. Une **bulle permanente** signale toute vidéo ou tout son qui joue dans un onglet, même en arrière-plan : elle nomme la source, propose un bouton stop et rejoint l’onglet qui joue.
- Le bouton **+** de l’accueil saisit une adresse ou importe une bibliothèque JSON/M3U depuis un lien (ou collée), sans l’inscrire dans l’application.
- **Lecture en cours dans le navigateur** : quand le média n’est plus à l’écran, une barre en bas affiche son titre, sa vignette si la page en fournit une et sa progression. Elle permet de mettre en pause ou de reprendre sans quitter la page. Touchez le titre pour revenir au média, ou la croix pour arrêter.
- En plein écran sur un site, les commandes PK s’affichent automatiquement par-dessus le lecteur du site et se replient pour laisser accès à ses commandes : lecture/pause, vitesse (jusqu’à 2×), cadrage, luminosité, volume et flux détectés.
- Les champs de connexion compatibles utilisent le service d’autoremplissage Android. Si le fournisseur refuse le navigateur intégré, **Extensions → Ouvrir dans le navigateur système** permet de continuer dans une session séparée.
- Dans la liste des flux détectés, **Partager** transmet l’adresse du flux à Android pour la copier ou l’envoyer. Certains liens expirent ou nécessitent une session.
- Téléchargement des flux : un bouton **Télécharger** dans la feuille des flux et dans le lecteur, à côté des deux images dans l’image, enregistre les flux directs. La vidéo est d’abord chargée entièrement avec les cookies, le referer et l’agent du lecteur, puis apparaît dans Téléchargements une fois complète ; un site qui refuse l’extracteur peut donc être sauvegardé dès que sa vidéo se lit. Les notifications Android indiquent la progression et le résultat si elles sont autorisées. Les playlists HLS/DASH passent encore par yt-dlp.
- L’accueil de Vidéocaster propose de **reprendre un film** là où il s’est arrêté et liste les **derniers flux** regardés ; la feuille des flux retrouve ceux déjà vus sur la page après un rechargement. Si le lecteur Android échoue, PKTube tente de reprendre dans le lecteur du site ; certains sites exigent une action manuelle.

## Lecteurs et gestes

- **Lecteur de flux Android** : ouvrez un flux direct compatible pour changer de source sans quitter le lecteur, ou touchez l’icône **Chromecast** de la feuille des flux pour l’envoyer sur l’appareil Cast de votre choix. Choisissez la vitesse, le **zoom** (0–100 %) et la qualité avec les boutons du lecteur. Un double appui à gauche ou à droite recule ou avance de 10 s. **Éco** utilise le débit le plus bas proposé par la source.
- Le lecteur garde plusieurs minutes d’avance (réglable jusqu’à 30 min), peut garder les données téléchargées sur le disque et pré-télécharger la suite d’une vidéo commencée. La barre de progression montre les portions déjà chargées.
- **Mini-lecteur commun aux vidéos YouTube et du navigateur** : une vidéo YouTube continue dans un coin quand vous ouvrez un autre service, et une vidéo du navigateur y continue quand vous revenez sur YouTube. Une seule à la fois : l’autre se met en pause. Un appui sur le mini-lecteur le rallonge, sa croix le ferme. Les onglets de PK Vidéocaster sont conservés d’une session à l’autre.
- **Deux images dans l’image** pour le lecteur de flux : le **mini-lecteur** le réduit dans un coin de l’application, pour continuer à naviguer dans Vidéocaster pendant la lecture (touchez la vidéo pour lecture/pause, agrandir ou fermer), tandis que l’icône système le laisse au-dessus des autres applications, bureau inclus. En plein écran sur un site, le bouton **Quitter le plein écran** ramène à la page.
- **Appui long 2×** : maintenez le doigt sur une vidéo en lecture pour passer temporairement à 2× ; relâchez pour retrouver la vitesse précédente. Fonctionne dans YouTube, Vidéocaster et le lecteur de flux.
- **Pincement** : pincez l’image à deux doigts pour passer de l’image entière à l’écran rempli. Le pincement règle uniquement le cadrage : il annule l’appui long 2× dès qu’il commence, même si les deux doigts ne se posent pas en même temps. Un doigt immobile est nécessaire pour le 2×.
- **Vitesse au glissement** : glissez au centre du lecteur vers la droite pour accélérer ou vers la gauche pour ralentir. La vitesse suit le doigt au centième, de 1× à 2× ; les boutons du lecteur gardent les paliers 1×, 1,25×, 1,5×, 1,75× et 2×.
- Glissez sur les côtés pour la luminosité et le volume : les zones (côté, largeur, ou aucune) se règlent dans **Paramètres → Options PK** avec un aperçu du lecteur.
- Les gestes se règlent une seule fois pour YouTube et le lecteur de flux : largeur et geste de chaque zone, sensibilité de **÷4 à ×4** et jauges au choix, **carré central**, **latérales** ou **en haut**.
- Le lecteur de streaming propose aussi les menus **Audio** et **CC** dans sa barre supérieure.
- Dans **Paramètres → Options PK**, choisissez les vitesses du lecteur de flux en multiclic ou toutes visibles, et affichez ou masquez la résolution et le zoom.

## Cast, DLNA et télécommande TV

- **YouTube → Cast** : sur le même réseau, choisissez un récepteur Cast ou une TV YouTube compatible DIAL. Si la box, la Freebox ou le Fire Stick ne s’affiche pas, ouvrez **YouTube → Paramètres → Associer avec un code TV** sur l’écran et saisissez le code dans PKTube. Pour un récepteur Cast sur Mac, lancez le récepteur puis essayez **Adresse IP Cast** si nécessaire. Pour YouTube, le récepteur doit aussi prendre en charge le lecteur YouTube.
- **PK Vidéocaster → Flux → Cast** : lecture directe sur les récepteurs Cast ou DLNA compatibles, sans Google Play Services. Pour **Web Video Caster Receiver**, installez aussi Web Video Caster sur le téléphone. C’est cette application qui sélectionne et pilote le récepteur dans ce mode ; les cookies de PKTube ne lui sont pas transmis.
- **PKTube TV** : pour piloter directement le lecteur, ouvrez **Recevoir · PKTube** dans [PKTube TV](https://github.com/mondary/Android_PKtube/releases/tag/tv-v2026.12.175) sur la box. Sur le téléphone, choisissez **Cast → PKTube TV** et saisissez les six chiffres affichés. Si nécessaire, entrez aussi l’adresse IP affichée. Utilisez un réseau local de confiance. Pour YouTube et PK Vidéocaster : volume du lecteur, vitesse, résolution, luminosité de l’image, image entière, remplissage, 100 % largeur, 100 % hauteur et zoom progressif sans déformation. En diffusion classique, seuls les réglages exposés par la TV sont disponibles.
- La télécommande Cast s’ouvre après la connexion. Réduisez-la avec la flèche ou Retour, puis touchez la bulle de la TV pour la retrouver. Glissez la bulle pour la déplacer : elle garde sa position. Sur YouTube comme dans PK Vidéocaster, la télécommande propose les sauts de 10 s, la barre de lecture et les vitesses que le flux et le récepteur permettent. L’appui long sur lecture passe temporairement à 2× quand cette vitesse est acceptée. Le choix de la source reste accessible dans PK Vidéocaster.
- Dans la télécommande, **Langue audio** et **Sous-titres** se règlent séparément pour YouTube et le streaming. Choisissez **Désactivés** pour masquer les sous-titres. Seules les pistes disponibles sont proposées. Pour YouTube, **Cast → Français en priorité** demande une voix française, y compris un doublage automatique. Désactivez cette option pour reprendre celle du téléphone. Si la sortie TV est fixe, la télécommande essaie le volume du lecteur.
- Dans la télécommande, **Résolution** plafonne le débit vidéo de YouTube ou du flux (Auto ou hauteur maximale) et affiche la résolution réellement lue ainsi que l’avance du tampon. Les réglages **Avance gardée**, **Cache disque des flux** et **Pré-téléchargement des flux** s’appliquent à la réception sur PKTube TV : le lecteur garde de l’avance, réutilise le cache disque et télécharge le reste après le temps de visionnage configuré. Les autres récepteurs gèrent eux-mêmes leur qualité et leur tampon.
- La télécommande a son propre **fond noir par défaut**, même si l’application est claire. Touchez le soleil pour passer au blanc, ou activez **Paramètres → Interface → Thème → Télécommande Cast claire**.

## Android Auto

- Recherche YouTube et lecture audio. Connectez votre compte YouTube dans PKTube pour accéder à **À regarder plus tard**, à vos playlists et à votre historique YouTube. Les playlists s’enchaînent même si l’autoplay général est désactivé ; les commandes **Précédent**, **Suivant**, **J’aime** et vitesse cyclique sont disponibles sur l’écran de la voiture, sans bouton de vitesse en double. Le son se met en pause pendant une annonce ou un appel, et reprend ensuite. Une vidéo lancée depuis la voiture joue sur la page YouTube du téléphone quand l’application est encore ouverte, pour que le son sorte par le même chemin.

## Apparence et réglages

- L’application s’ouvre en thème sombre, qui économise la batterie sur écran OLED. Le thème du système ou le thème clair se choisissent dans **Paramètres → Interface → Thème**.

## Captures

<img src="PKTube/store/screenshots/01-youtube.png" width="240" alt="Big Buck Bunny en lecture dans YouTube sur PKTube"> <img src="PKTube/store/screenshots/02-videocaster.png" width="240" alt="PK Vidéocaster lit un flux détecté dans une page de streaming"> <img src="PKTube/store/screenshots/03-now-playing.png" width="240" alt="Barre de lecture en cours en bas de l’écran">
<img src="PKTube/store/screenshots/04-cast-remote.png" width="240" alt="Télécommande Cast sombre : volume, langues, sous-titres et résolution"> <img src="PKTube/store/screenshots/05-player-gestures.png" width="240" alt="Jauge de vitesse au geste dans le lecteur Android"> <img src="PKTube/store/screenshots/06-pktube-tv.png" width="240" alt="Écran d’accueil de PKTube TV">

De gauche à droite et de haut en bas : YouTube sans publicité, un flux lu dans PK Vidéocaster, la barre « lecture en cours », la télécommande Cast sombre sur PKTube TV, le geste de vitesse du lecteur Android et l’accueil de PKTube TV.

La page de présentation, la bannière et le kit média vivent dans [`PKTube/store/`](PKTube/store/index.html). L’historique des versions est dans le [changelog](CHANGELOG.md).

## Licence

PKTube est distribué sous licence libre [GNU AGPL v3](LICENSE).

## Soutenir

Soutenir PKTube sur [Ko-fi](https://ko-fi.com/pouark).
