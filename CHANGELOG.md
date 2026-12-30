# Changelog PKTube

## [2026.12.182] - 2026-12-30

### Fixed

- **Timeline** : en plein écran sur YouTube, glisser la barre de progression cherche dans la vidéo au lieu de changer la vitesse. Un toucher sur la barre ne démarre plus le glissement de vitesse ni un geste de luminosité ou de volume : la barre du lecteur mobile est montée à côté de ses barres de commandes, et le geste la prenait pour l’image.

## [2026.12.181] - 2026-12-23

### Fixed

- **Pincement** : le zoom prend la priorité sur l’appui long 2×, même si les deux doigts ne se posent pas en même temps. Le cadrage ne modifie pas la vitesse de lecture.

### Changed

- **Vitesse** : le glissement horizontal règle la vitesse au centième (par exemple 1,13×). Les cinq boutons de vitesse restent inchangés.

## [2026.12.180] - 2026-12-23

### Changed

- **Vitesses** : les boutons reviennent aux paliers 1× · 1,25× · 1,5× · 1,75× · 2×. Le glissement au centre du lecteur suit le doigt au millième (1,027× par exemple), de 1× à 2×, dans YouTube, dans les lecteurs des sites et dans le lecteur de flux.

### Fixed

- **Appui long 2×** : un doigt qui glisse met fin au 2× dès qu’il bouge, que l’appui long ait déjà démarré ou non, et le glissement continue normalement (luminosité, volume ou vitesse). Un doigt qui reste posé conserve le 2× jusqu’à ce qu’il se relève.

## [2026.12.179] - 2026-12-23

### Changed

- **Services par défaut** : le bouton flottant n’affiche plus que YouTube, YouTube Music, PK Vidéocaster et Paramètres. X, Instagram et Facebook sont masqués par défaut et s’activent dans Réglages → Réseau → Réseaux sociaux.

## [2026.12.178] - 2026-12-23

### Fixed

- **Pincement** : un pincement à deux doigts ne déclenche plus le 2× de l’appui long ni un changement de vitesse dans YouTube, les lecteurs des sites et le lecteur de flux.

### Changed

- **Vitesses fines** : le glissement de vitesse et les listes de vitesse (menu, barre plein écran, lecteur de flux, lecteur des sites) proposent 1× à 2× par pas de 0,1× ; le glissement avance d’un pas tous les 48 px.

## [2026.12.177] - 2026-12-22

### Added

- **Gestes des lecteurs** : un pincement à deux doigts redimensionne l’image, de l’image entière à l’écran rempli. Un glissement au centre du lecteur vers la droite accélère et vers la gauche ralentit, de 1× à 2×. Les deux gestes fonctionnent dans YouTube, dans les lecteurs des sites et dans le lecteur de flux, avec leur jauge.

## [2026.12.176] - 2026-12-22

### Changed

- **Mini-lecteur de page** : une barre en bas de l’écran remplace la bulle de lecture. Elle affiche le titre, la vignette si disponible et la progression. Mettez en pause, reprenez, fermez la barre ou touchez le titre pour revenir au média.

## [2026.12.175] - 2026-12-20

### Added

- **Résolution** : choix Auto ou hauteur maximale pour YouTube et le streaming sur PKTube TV, avec résolution réellement lue et avance du tampon dans la télécommande.
- **Cache et préchargement en Cast** : les réglages Avance gardée, Cache disque des flux et Pré-téléchargement des flux sont transmis à la réception PKTube TV et appliqués au lecteur de flux.

## [2026.12.174] - 2026-12-20

### Added

- **Langues** : choix séparé de la langue audio et des sous-titres, avec désactivation, sur YouTube et en streaming, sur le téléphone et dans la télécommande Cast.

### Fixed

- **Son YouTube** : réglage du volume dans le menu Audio en plein écran. En diffusion, la télécommande essaie le volume du lecteur indépendamment de la sortie TV, selon les commandes acceptées.

## [2026.12.173] - 2026-12-20

### Added

- **Voix YouTube** : français en priorité dans Cast, choix de la piste originale ou doublée dans la télécommande, sans changer les sous-titres.

### Fixed

- **Télécommande** : suivi plus précis de la position après un saut et de la vitesse réellement signalée, y compris en appui long 2×. Lorsque le volume Chromecast est fixe, utilisation du volume du lecteur ou d’une commande TV compatible, sinon indication de la télécommande à utiliser.
- **Liaison TV** : la télécommande garde la session pendant un ralentissement passager du récepteur, et une erreur de lecture fugace ne coupe plus la diffusion.

## [2026.12.172] - 2026-12-19

### Changed

- **Télécommande Cast** : fond noir par défaut indépendant de l’application, option claire, grandes touches communes à YouTube et PK Vidéocaster à la place du pictogramme central.

### Added

- **Image** : association à PKTube TV pour régler la luminosité et le cadrage (largeur, hauteur, image entière, remplissage et zoom progressif). En Cast classique, accès aux commandes d’image proposées par les TV DLNA compatibles.

## [2026.12.171] - 2026-12-19

### Added

- **Télécommande Cast** : la bulle de la TV réduite se déplace au doigt et garde sa position d’une session à l’autre.

### Changed

- Le thème sombre devient le réglage par défaut, pour économiser la batterie sur écran OLED. Ceux qui suivaient le thème du système passent au sombre une fois ; un thème clair choisi explicitement est conservé, et **Paramètres → Interface → Thème** reste libre (Système, Sombre, Clair).

### Fixed

- **Flux diffusés (PK Vidéocaster)** : avance et retour de 10 s et barre de lecture sur les flux navigables, y compris les directs avec replay. Les commandes de vitesse ne sont plus masquées sur Chromecast faute d’annonce et utilisent aussi les vitesses natives des TV DLNA compatibles. Le choix de la source reste disponible.

## [2026.12.170] - 2026-12-19

### Added

- **Diffusion** : les flux de Vidéocaster peuvent aussi être envoyés aux télévisions DLNA ou confiés à l’application mobile Web Video Caster pour ses récepteurs. Si la recherche automatique échoue, saisissez l’adresse IP du récepteur Cast ou le code TV affiché dans YouTube.
- **Télécommande** : la pastille de la TV reste accessible après réduction. L’appui long sur lecture passe à 2× puis rétablit la vitesse précédente. Les TV DLNA compatibles proposent aussi la luminosité.

### Fixed

- La recherche de TV n’est plus bloquée sur Android 16. Les appareils Cast et DIAL sont regroupés et la connexion essaie l’autre mode disponible en cas d’échec.
- La progression tient compte de la vitesse, des pauses et des commandes sur la TV. Réduire la télécommande ne coupe pas la diffusion.

## [2026.12.169] - 2026-12-19

### Added

- **YouTube → Lecture et affichage → Plein écran automatique en paysage** : tournez le téléphone pour agrandir la vidéo et redressez-le pour retrouver la liste. Activée par défaut, cette option respecte le verrouillage de rotation d’Android.

### Changed

- **Lecteur YouTube** : le bouton plein écran force le paysage et la sortie force le portrait. Même si vous gardez le téléphone à l’horizontale, la liste reste en portrait jusqu’à ce que vous redressiez le téléphone puis le tourniez à nouveau.

## [2026.12.168] - 2026-12-16

### Added

- **Mêmes gestes sur YouTube et PK Vidéocaster** : les zones de gestes (largeur de chaque côté, geste de chaque zone), la sensibilité, l’affichage des jauges et le bouton « Gestes plein écran » s’appliquent aux deux lecteurs. Le lecteur PK Vidéocaster suit les zones réglées au lieu de moitiés fixes, et son centre reste libre pour les commandes.
- **Jauges en haut** : troisième choix d’affichage, sur les deux lecteurs, à côté du carré central et des jauges latérales : une jauge horizontale en haut de l’écran, sous la barre du lecteur.

### Changed

- YouTube suit le réglage des jauges, alors qu’elles y étaient toujours latérales.
- Le lecteur PK Vidéocaster réagit comme YouTube au même réglage de sensibilité : à 2×, un geste de 12,5 % de la hauteur parcourt toute la plage (÷2 retrouve la vitesse qu’il avait).
- La luminosité du lecteur PK Vidéocaster suit l’échelle du curseur système, comme sur YouTube : le même pourcentage éclaire pareil, et les valeurs basses atténuent vraiment l’écran.
- Dans le lecteur PK Vidéocaster, un glissement de luminosité ou de volume ne bascule plus les commandes à la fin du geste.

### Fixed

- **YouTube : baisser la luminosité ou le volume ne quitte plus le plein écran.** Les zones de gestes couvrent maintenant toute la hauteur de l’écran, et un glissement qui commence dans une zone n’est jamais lu comme une sortie du plein écran. Seul le centre, sans geste, garde le glissement vers le bas pour quitter le plein écran.

## [2026.12.167] - 2026-12-15

### Fixed

- Un appui sur un lien externe dans la description ou les commentaires d’une vidéo ouvre le sélecteur d’applications Android, même si YouTube intercepte le clic ou ouvre le lien dans une nouvelle fenêtre.

## [2026.12.166] - 2026-12-14

### Changed

- Lecteur PK Vidéocaster : l'indicateur « 2× » du long press s'affiche en haut à droite en petit, et non plus au milieu de l'image. Il reste affiché tant que le doigt tient.

## [2026.12.165] - 2026-12-14

### Fixed

- Notification Android de PK Vidéocaster : toucher la carte revient à la page qui lit, en pleine taille, au lieu de ramener à l'accueil de l'application.
- La carte affiche la position et la durée réelles du lecteur du site.

### Added

- Notification de PK Vidéocaster : précédent, suivant, reculer et avancer de 10 secondes, comme les notifications YouTube. Précédent et suivant appuient le bouton correspondant du site quand il en existe un ; sinon ils ne font rien.

## [2026.12.164] - 2026-12-14

### Changed

- Télécommande Cast en plein écran, avec commandes de lecture et volume plus accessibles.
- PKTube TV 2026.12.162 : filtrage expérimental supplémentaire des données JSON et repli si la WebView ne permet pas l'injection au début du document.

### Fixed

- Détection de la commande de vitesse selon le masque Cast officiel, maintien de la connexion inactive et lecture des positions YouTube numériques ou textuelles.
- Affichage des commandes en mode DIAL ; les commandes indisponibles restent désactivées.

## [2026.12.163] - 2026-12-14

### Fixed

- YouTube ne reste plus sur un écran noir : la connexion virtuelle au transport de l’application est désormais ouverte après le lancement du récepteur, sans quoi YouTube n’envoie jamais son identifiant d’écran et la vidéo n’arrive pas.
- Les flux de PK Vidéocaster ne sont plus refusés d’office : la première réponse du récepteur dit toujours « inactif » avant de démarrer, elle était prise pour un échec. PKTube attend maintenant la lecture, la mise en mémoire tampon ou un vrai refus.
- Les flux qui exigent le referer, l’agent ou les cookies de la page (et HLS, qui exige CORS) passent par un petit serveur local sur le téléphone : la TV reçoit un flux complet, variantes, segments, clés et plages d’octets compris.

### Added

- Télécommande Cast : état « mise en mémoire sur la TV », vitesse de lecture réelle quand le récepteur l’annonce, et mention explicite quand la TV ne propose pas la vitesse.

## [2026.12.162] - 2026-12-14

### Fixed

- La diffusion Cast trouve enfin les appareils du réseau : PKTube recherche les télévisions lui-même (mDNS pour les récepteurs Cast, SSDP/DIAL pour les télés sans récepteur comme les Hisense VIDAA) au lieu de dépendre des services Google, qui n’en voyaient aucune. Un sélecteur d’appareils maison remplace le sélecteur Google, et la recherche continue tant qu’il est ouvert.
- Les flux PK Vidéocaster se diffusent sur le récepteur média par défaut et les vidéos YouTube sur le récepteur YouTube, chacun sur l’appareil choisi ; la télécommande reste sur la vidéo en cours même si l’on change de page.

### Changed

- La diffusion ne dépend plus des Google Play Services : elle fonctionne aussi dans la version FOSS. Sur une télévision sans récepteur Cast, YouTube est lancé par DIAL et piloté par Lounge.
- Messages de diffusion explicites : appareil introuvable, injoignable, YouTube absent, vidéo refusée ou flux illisible, au lieu d’un échec muet.

## [2026.12.160] - 2026-12-14

### Fixed

- Le bouton Cast de YouTube et YouTube Music utilise désormais directement le Chromecast intégré de PKTube (sélecteur d’appareils Cast natif et télécommande Cast dans l’application, avec lecture/pause, navigation, volume TV et arrêt de la diffusion), sans jamais lancer Web Video Caster ni aucune autre application tierce.

## [2026.12.159] - 2026-12-13

### Added

- Bouton Cast dans la barre YouTube, à côté de Partager et Télécharger, sur les vidéos et les Shorts : il confie la vidéo à Web Video Caster, qui caste YouTube vers la télévision (installation proposée s’il manque).

### Changed

- Sous « Vérifier les mises à jour », le journal n’affiche plus que les notes de la dernière version ; « Voir tout l’historique » ouvre la liste complète.

### Build

- Les releases sont construites, signées et publiées en local avec le keystore du dépôt ; le workflow GitHub ne se déclenche plus sur un tag.

## [2026.12.158] - 2026-12-13

### Added

- Le journal des modifications s’affiche directement sous le bouton « Vérifier les mises à jour » des réglages, avec les trois dernières versions et un lien vers l’historique complet.

### Fixed

- Les notes de version rédigées en paragraphes s’affichent enfin : l’application annonçait « aucune note de mise à jour » alors que la release GitHub les contenait.
- Une release sans notes réelles fait échouer le build au lieu de publier une mise à jour muette.

## [2026.12.157] - 2026-12-13

### Added

- La télécommande Cast reste accessible depuis la barre d’adresse pendant la diffusion : nom de l’appareil, volume de la TV, vitesses, arrêt de la diffusion et choix de la qualité parmi les flux détectés. Changer de flux reprend à la position en cours.

## [2026.12.156] - 2026-12-13

### Added

- Les onglets de PK Vidéocaster signalent les médias en cours de lecture.
- Télécommande Cast sur le téléphone : lecture, pause, sauts de 10 secondes et vitesse lorsque le récepteur la permet. La qualité reste gérée par le récepteur et le flux.

## [2026.12.155] - 2026-12-13

### Added

- **PapaduStream** rejoint les sites de l'accueil de PK Vidéocaster (`papadustreami.quest`), une seule fois pour les installations existantes ; un site supprimé ensuite reste supprimé.

## [2026.12.154] - 2026-12-12

### Fixed

- La FAQ explique le téléchargement des flux de PK Vidéocaster : la vidéo est chargée entièrement avec les cookies du lecteur avant d’apparaître dans Téléchargements.

## [2026.12.153] - 2026-12-12

### Added

- Téléchargement des flux directs de PK Vidéocaster : la vidéo est d'abord chargée entièrement en mémoire tampon, avec les mêmes en-têtes, cookies et referer que le lecteur, puis enregistrée dans Téléchargements une fois complète. Un site qui refuse yt-dlp peut ainsi être sauvegardé dès lors que sa vidéo se lit dans PKTube.

### Fixed

- Les cookies de la page accompagnent désormais le téléchargement d'un flux ; ils étaient perdus avant l'appel au moteur de téléchargement.
- Le nom du fichier enregistré depuis le lecteur reprend le titre de la page au lieu du seul libellé de qualité.

## [2026.12.152] - 2026-12-12

### Fixed

- Le dock de services reprend les stickers carrés et légèrement inclinés de la version d'origine, au lieu de pastilles rondes.

## [2026.12.151] - 2026-12-12

### Fixed

- Les tests de migration des sites favoris acceptent une liste absente au lieu de s'arrêter sur un accès indéfini.

## [2026.12.150] - 2026-12-12

### Fixed

- Le dock de services montre d'abord les stickers proches du bouton lorsqu'il ne tient pas entièrement le long du bord, puis se fait défiler vers l'autre extrémité.

## [2026.12.149] - 2026-12-12

### Added

- Les réglages de l'interface proposent à nouveau le déploiement du bouton de services : en arc de cercle autour du bouton, ou en dock le long du bord. Le dock s'ouvre depuis le bouton lui-même, sans la petite poignée qui occupait le bord de l'écran.

## [2026.12.148] - 2026-12-12

### Added

- Dans PK Vidéocaster, chaque flux détecté dispose d'un bouton **Partager** : il transmet son URL exacte à la feuille de partage Android, sans cookies ni en-têtes.

## [2026.12.147] - 2026-12-12

### Added

- Lecteur de flux : choix dans les options PK entre un bouton de vitesse multiclic et toutes les vitesses, et affichage facultatif de la résolution et du zoom.

### Fixed

- Le pourcentage du zoom est centré verticalement dans la barre du lecteur.

## [2026.12.146] - 2026-12-12

### Fixed

- Téléchargements de Vidéocaster : notification Android de préparation, progression, réussite ou échec ; message explicite si les notifications sont refusées. Le fichier est annoncé enregistré uniquement après sa copie dans Téléchargements.

## [2026.12.145] - 2026-12-12

### Added

- **Téléchargement des flux de PK Vidéocaster** : un bouton **Télécharger** dans la feuille des flux et dans le lecteur permet de tenter l'enregistrement avec yt-dlp. La disponibilité dépend du site et du flux.
- **Reprise dans le lecteur du site** : tentative de reprise lorsqu'un lecteur de page est détecté.

### Fixed

- **Reprise d'un film** : tentative de reprise à la position enregistrée avec le lecteur de la page si aucun flux correspondant n'est détecté.
- La mise à jour intégrée ne propose plus une version dont l'APK n'est pas encore en ligne, et n'affiche plus le nom interne du module en cas d'échec.

## [2026.12.144] - 2026-12-12

### Added

- **Partage au timecode** : la feuille de partage propose l’URL de la vidéo à la position de lecture en cours, avec l’heure affichée, en plus des liens de la page et de la vidéo normale. Le lien rouvert sur YouTube démarre à ce moment précis.

### Changed

- Le lien vidéo normal ne conserve plus un timecode venu du lecteur ; la position se choisit avec l’entrée dédiée.

## [2026.12.143] - 2026-12-11

### Changed

- La sensibilité des curseurs de volume et de luminosité s’applique aussi aux gestes du **lecteur de flux**, avec les mêmes choix de ÷4 à ×4.

## [2026.12.142] - 2026-12-11

### Added

- **Sensibilité des gestes plein écran étendue** : ÷4, ÷3, ÷2, 1×, 2×, 3× et 4×, avec ÷4 pour un réglage très fin et 4× pour parcourir la plage d’un geste court.
- **Choix de l’affichage des gestes du lecteur de flux** dans Réglages → Options PK : carré central, ou jauges latérales comme dans YouTube.

## [2026.12.141] - 2026-12-11

### Fixed

- Lancer un second flux pendant que le mini-lecteur est ouvert remplace bien la lecture en cours, sans laisser l’application croire que le lecteur est fermé.

## [2026.12.140] - 2026-12-11

### Added

- **Mini-lecteur dans l’application** pour le lecteur de flux : un nouveau bouton réduit la vidéo dans un coin de Vidéocaster, déplaçable, pour continuer à naviguer pendant la lecture. Un appui montre lecture/pause, agrandir et fermer ; Retour rend la main à la page. L’image dans l’image **système** reste un bouton distinct, pour continuer au-dessus des autres applications.
- **Reprise d’un film** : le lecteur mémorise la page, le flux et la position de lecture. L’accueil de Vidéocaster propose de reprendre le dernier film inachevé et ouvre sa page ; la lecture repart à la position enregistrée dès que la page retrouve le flux.
- **Historique des flux** : les derniers flux regardés sont listés sur l’accueil, et la feuille des flux retrouve ceux déjà vus sur la page après un rechargement. Chaque entrée se retire, la liste s’efface d’un geste.

### Changed

- Le lecteur de flux utilise de vraies icônes : fermer, mini-lecteur dans l’application, image dans l’image système et verrou.

### Fixed

- **Quitter le plein écran** sur un site de Vidéocaster : un bouton nommé reste en haut à gauche du lecteur du site, commandes repliées ou non, pour revenir à la page et continuer à naviguer.
- Choisir un flux pendant que le lecteur est réduit remplace la lecture en cours au lieu d’être ignoré.

## [2026.12.139] - 2026-12-11

### Added

- **Sensibilité des curseurs de volume et de luminosité** dans Réglages → Options PK → Zones de gestes : ÷2, 1×, 2× ou 3×, avec 2× par défaut pour parcourir toute la plage d’un seul geste.

### Changed

- Les gestes de volume et de luminosité demandent deux fois moins de glissement qu’avant par défaut ; le réglage permet de retrouver l’ancienne vitesse (1×) ou une précision accrue (÷2).

## [2026.12.138] - 2026-12-11

### Added

- **Choix du symbole PK** dans Réglages → Interface → Marque : petit badge PK ou verre de whisky 🥃, appliqué aux menus YouTube, au lecteur et aux toasts.

## [2026.12.137] - 2026-12-11

### Changed

- Le demi-cercle du bouton de services est beaucoup plus compact sur les bords : le rayon passe de 180 à 100 px au milieu d’un côté, tandis que le quart de cercle des coins garde son espacement.
- Le sigle **PK** n’est plus écrit en texte après les libellés : il devient un petit badge illustré, utilisé dans les menus YouTube, le lecteur et les toasts.

## [2026.12.136] - 2026-12-11

### Fixed

- La barre du lecteur plein écran réapparaît : l’icône PiP insérée par le nouveau bouton passait à travers la politique Trusted Types de YouTube et faisait échouer toute la barre.

## [2026.12.135] - 2026-12-11

### Changed

- L’éventail du bouton de services s’adapte à son bord : **quart de cercle dans un coin**, **demi-cercle au milieu d’un côté**, avec une transition progressive entre les deux.

## [2026.12.134] - 2026-12-11

### Changed

- Les émojis loutre 🦦 sont remplacés par **PK** dans les menus YouTube, les notifications et les toasts.
- Le bouton **PiP** utilise désormais le même vrai icône **picture-in-picture** partout : barre du lecteur plein écran, panneau du lecteur, lecteur PK Vidéocaster et menu YouTube.

## [2026.12.133] - 2026-12-11

### Added

- **Bouton PiP dans le lecteur YouTube** : un bouton « PiP » rejoint la barre du lecteur plein écran, et une ligne PiP est ajoutée au panneau de réglages du lecteur.

## [2026.12.132] - 2026-12-11

### Fixed

- Le bouton de services ancré en bas n’est plus à moitié masqué par la barre de navigation : il reste entièrement visible et déplaçable.
- Les bulles **Partager** et **lecteur du site** utilisent la même zone utile que le bouton de services, donc leur alignement ne décale plus vers le bas.

## [2026.12.131] - 2026-12-11

### Changed

- **Boutons flottants ancrés** : le bouton de services reste collé à un bord de l’écran au lieu de flotter au milieu.
- Les boutons **Partager** et **lecteur du site** ne sont plus libres : ils s’empilent le long du même bord que le bouton de services et le suivent quand on le déplace.
- Un bouton posé sur le bord gauche ou droit empile les autres verticalement ; sur le bord supérieur ou inférieur, il les aligne horizontalement.

## [2026.12.130] - 2026-12-11

### Added

- **Réglage « Forcer le mode sombre »** dans Réglages → Interface → Apparence des sites : assombrit automatiquement les services qui restent clairs, comme YouTube, YouTube Music, X, Instagram et Facebook. Le réglage agit tant que PKTube est en thème sombre.

## [2026.12.129] - 2026-12-11

### Added

- **Actualisation dans Android Auto** : une action « Actualiser » et une ligne de secours rechargent Watch Later, les playlists, l’historique et le contenu d’une playlist sans débrancher le téléphone.
- Les listes YouTube déjà chargées sont **conservées hors ligne** : dans un tunnel, Watch Later et les playlists affichent le dernier contenu connu au lieu de « aucun élément ».
- Android Auto réagit au retour du réseau et redemande les listes au téléphone.
- Les playlists du compte sont recherchées sur plusieurs pages YouTube, avec « Mes playlists » en deuxième position après Watch Later.

## [2026.12.128] - 2026-12-11

### Changed

- **Réglages réorganisés sans accordéons dans Système** : la FAQ, le changelog, les outils et la sauvegarde sont de vraies pages, accessibles par une ligne claire.
- « Général & réseau » est séparé en **Général** (démarrage, actualisation, historique, orientation) et **Réseau** (proxy, services X/Instagram/Facebook).
- « Lecteur & gestes » devient **PK Vidéocaster**, le nom du navigateur intégré.
- SponsorBlock et le blocage des publicités rejoignent **YouTube**.
- **Système** regroupe désormais Données, Maintenance, Aide et À propos, avec la version visible sur la page d’accueil.
- La FAQ n’utilise plus d’accordéon : toutes les réponses sont visibles d’un coup.

## [2026.12.127] - 2026-12-11

### Changed

- **Réglages à plat, deux niveaux maximum** : plus de sous-pages À propos, Changelog, FAQ, Outils, Sauvegarde, Blocklist ou Styles. Tout s’ouvre directement dans la catégorie, en sections dépliables.
- La **mise à jour** (canal Stable/Dev et « Vérifier les mises à jour ») est maintenant sur la **première page** des réglages, juste sous la version.

## [2026.12.126] - 2026-12-10

### Fixed

- Le navigateur ne s’arrête plus sur une page blanche : un onglet `about:blank` affiche toujours la page des favoris, y compris après un retour depuis un site.
- Dans le lecteur PK Vidéocaster, les boutons de retour/avance utilisent bien **−5 s** et **+15 s** (les valeurs sont maintenant fixées explicitement).
- Le **long press = vitesse ×2** est de nouveau actif sur les vidéos des sites, sans réintroduire le blocage du défilement : les écouteurs non passifs ne sont posés qu’après 450 ms d’appui.

## [2026.12.125] - 2026-12-10

### Changed

- **Réglages entièrement réorganisés** en 5 catégories : YouTube, Lecteur & gestes, Interface, Général & réseau, Système.
- La synchronisation n’est plus proposée dans l’application (elle dépendait du service du projet d’origine) ; la sauvegarde et la restauration locales restent dans **Système**.
- L’historique local est regroupé au même endroit : on choisit s’il est conservé dans **Général & réseau**, et on l’ouvre depuis **Système**.
- La couleur du bouton flottant rejoint **Interface**, avec les autres réglages d’apparence.

## [2026.12.124] - 2026-12-10

### Added

- **Une seule lecture à la fois** : lancer une vidéo YouTube, une vidéo de site web ou PK Vidéocaster met automatiquement en pause les autres sources. Les pages web mettent aussi en pause les autres onglets, et une seule vidéo par page peut jouer.
- **Notification multimédia Android** pour les vidéos des sites de streaming : la vidéo apparaît dans le carrousel multimédia du système avec son titre et les commandes lecture/pause/stop, même si le site ne fournit pas de session média.

## [2026.12.123] - 2026-12-10

### Added

- Boutons **Précédent / Suivant** dans la barre du navigateur web. « Suivant » s’active dès qu’une page a été quittée.

### Fixed

- Le retour depuis un site ne repasse plus par `about:blank` : l’entrée vide du nouvel onglet est supprimée du premier chargement.
- L’historique des sites à navigation interne (SPA) est maintenant lu correctement, donc Retour revient à la page précédente du site au lieu de sauter à l’accueil.

## [2026.12.122] - 2026-12-10

### Fixed

- Les liens externes de YouTube (descriptions, commentaires, liens ouverts dans un nouvel onglet) ouvrent directement leur destination dans le navigateur, sans rester bloqués sur l’interstitiel « quitter YouTube ? ».

## [2026.12.121] - 2026-12-10

### Added

- Double appui pour avancer ou reculer : les sauts s’additionnent maintenant (+10 s, +20 s, +30 s…) quand on double-appuie plusieurs fois du même côté, dans PK Vidéocaster et dans les gestes plein écran.

## [2026.12.120] - 2026-12-10

### Fixed

- Le mini-lecteur d’un site (bouton « réduire ») fonctionne à nouveau : la première position d’une vidéo déjà lancée est envoyée dès que le détecteur la voit, même si ses contrôles ne sont pas encore attachés.

## [2026.12.119] - 2026-12-10

### Fixed

- Fluidité du navigateur web : les onglets en arrière-plan ne sont plus composés, le détecteur de vidéos ne bloque plus le défilement (les écouteurs tactiles sont retirés des vidéos des fils) et les vidéos en arrière-plan n’envoient plus leur position en continu.
- Le buffer de la barre de lecture est désormais cyan, bien distinct de la partie lue (indigo), dans le lecteur web et PK Vidéocaster.

### Added

- PK Vidéocaster : bouton **Picture-in-picture** dans le lecteur. Quitter l’application épingle le lecteur ; fermer la fenêtre flottante arrête la lecture.

## [2026.12.118] - 2026-12-10

### Added

- Paramètres → Options PK : nouveau choix de **couleur du bouton flottant** (défaut, rouge, orange, ambre, vert, turquoise, bleu, violet, rose). La couleur s’applique immédiatement et est conservée dans les sauvegardes.

## [2026.12.117] - 2026-12-10

### Fixed

- Les messages d’erreur (import de réglages, synchronisation, toasts) ne peuvent plus afficher « NouTube » : ils sont nettoyés et parlent de PKTube.
- Le changelog de la version bureau/web lit désormais les notes de PKTube, plus celles du projet d’origine.

## [2026.12.116] - 2026-12-10

### Changed

- Le vérificateur de mises à jour n’utilise plus l’API GitHub : il lit le flux Atom public et la redirection `releases/latest`. Fini l’erreur 403 « quota GitHub » lors des mises à jour.
- Plus aucune référence visible à « NouTube » dans l’application : réglages, synchronisation, notifications, noms de fichiers d’export et aide utilisent PKTube. Le crédit du code d’origine reste dans la licence.

## [2026.12.115] - 2026-12-10

### Fixed

- Le bouton « Partager » envoie maintenant l’adresse exacte de la page consultée sur X et les sites à page unique (les changements d’adresse sans rechargement étaient ignorés, d’où un partage limité à x.com).

## [2026.12.114] - 2026-12-10

### Added

- PK Vidéocaster : nouveau **bouton vert flottant « Partager »** — un appui partage la page consultée (titre + lien) via la feuille de partage Android, sur X, Instagram ou n’importe quel site. Déplaçable, l’emplacement est mémorisé.

## [2026.12.113] - 2026-12-10

### Fixed

- Les liens qui ouvrent une nouvelle fenêtre (X, `target="_blank"`, `window.open`) s’ouvrent dans un onglet normal du navigateur, sans la fenêtre native qui faisait planter l’application.

## [2026.12.112] - 2026-12-10

### Fixed

- Les liens qui ouvrent une nouvelle fenêtre (X, Instagram, `target="_blank"`) s’ouvrent désormais dans un véritable onglet de PK Vidéocaster, avec la barre d’adresse, les onglets et toutes les commandes, au lieu de la surimpression native avec un bouton Annuler.

## [2026.12.111] - 2026-12-10

### Fixed

- Picture-in-Picture : agrandir la fenêtre réduite restaure la vidéo en plein écran. Elle ne reste plus petite dans le coin supérieur gauche après le retour à l’écran normal.

## [2026.12.110] - 2026-12-10

### Fixed

- Mise à jour depuis l’app : le canal choisi (Stable ou Dev) est maintenant réellement transmis au vérificateur. Les pré-versions comme la 109 apparaissent enfin sur le canal Dev.

## [2026.12.109] - 2026-12-10

### Fixed

- Bouton flottant des services : le relâcher près d’un bord le recolle à ce bord. Il peut à nouveau être décroché du côté droit puis remis à droite.

## [2026.12.108] - 2026-12-10

### Added

- Deux canaux de mise à jour, réglables dans **Paramètres → À propos** : **Stable** (versions validées) et **Dev** (builds de test publiés en pré-version). Un build Dev ne passe sur le canal Stable qu’après validation.
- Inclut la fluidité de l’éditeur de zones de gestes de la 2026.12.107.

## [2026.12.107] - 2026-12-10

### Fixed

- Réglage des zones de gestes : le glissement des poignées ne clignote plus et reste fluide. Les zones suivent maintenant le doigt en temps réel, sans reconstruire l’aperçu à chaque mouvement.

## [2026.12.106] - 2026-12-10

### Added

- L’avance du lecteur de flux devient un réglage : de 1 à 30 minutes gardées en buffer (5 par défaut).
- Nouveau cache disque optionnel pour les flux (512 Mo à 2 Go, désactivé par défaut) : ce qui a été téléchargé survit au lecteur, la relecture et le retour arrière sortent du disque, et les données les plus anciennes sont purgées automatiquement.
- Nouveau pré-téléchargement des vidéos progressives : après le temps de visionnage choisi (10 min par défaut, désactivable), le reste du fichier se télécharge en arrière-plan dans le cache disque — la lecture ne dépend plus du réseau. Nécessite le cache disque.

## [2026.12.105] - 2026-12-10

### Changed

- Réglage des zones de gestes repensé : un aperçu du lecteur affiche les zones en couleurs. On fait glisser les bords pour la largeur et on touche une zone pour choisir son geste (luminosité, volume ou aucun). Chaque côté peut descendre à 10 % de l’écran, le centre reste sans geste. Les anciens réglages (côté, largeur) sont conservés.

### Added

- Le lecteur de flux garde désormais jusqu’à 5 minutes d’avance (2 minutes minimum, au lieu de 50 s) : les vidéos regardées en 1,5× gèlent beaucoup moins souvent.

## [2026.12.104] - 2026-12-10

### Added

- La barre de progression du lecteur de page de PK Vidéocaster distingue désormais les portions chargées (buffer) de la position de lecture, sans combler les intervalles non chargés.

## [2026.12.103] - 2026-12-10

### Added

- Paramétrage des zones de gestes en plein écran : choix du côté de la luminosité (le volume prend l’autre côté) et largeur des zones actives (30, 40 ou 50 % de l’écran). Le centre reste sans geste.
- Le double appui recule toujours à gauche et avance à droite, même lorsque la luminosité est placée à droite.

## [2026.12.102] - 2026-12-10

### Fixed

- Fermer la fenêtre Picture-in-Picture (croix, ou glissement vers le bas) coupe désormais le son : la vidéo ne continue plus à jouer en arrière-plan sans fenêtre. L’agrandir d’un appui conserve la lecture, comme avant.
- La fermeture de l’application depuis les applications récentes arrête aussi la lecture au lieu de laisser le son seul.

## [2026.12.101] - 2026-12-10

### Changed

- Lecture : le menu des vitesses propose désormais 1x, 1,25x, 1,5x, 1,75x et 2x, partout dans l’application (YouTube, PK Vidéocaster et lecteur de flux). Les vitesses 0,25x, 0,5x, 0,75x et celles au-delà de 2x disparaissent.
- Une vitesse enregistrée hors de cette plage par une ancienne version revient à 1x (ou à 2x), pour ne pas rester bloquée sur une vitesse retirée.

## [2026.12.100] - 2026-12-09

### Changed

- Retour à la v2026.12.79, la version retenue après essais sur téléphone : le contenu de l'application est identique à cette version. Les changements des versions 2026.12.80 à 2026.12.99 sont retirés. Seul le numéro de version est supérieur, pour que les installations existantes puissent mettre à jour sans désinstallation ; le code de version Android est calculé sans dépassement au-delà de 2026.12.99.

- Le détail des demandes, feature par feature, et ce qui sera réimplanté ou non figure dans ROADMAP.md.

## [2026.12.79] - 2026-12-09

### Added

- Maintenez le doigt sur une vidéo en cours de lecture pour passer temporairement à 2× ; relâchez pour retrouver la vitesse précédente. Disponible sur YouTube, les vidéos du navigateur et les flux lus dans le lecteur natif.

## [2026.12.78]

- Vidéocaster n'affiche plus brièvement sa page d'accueil lorsqu'un lien ouvre directement un site comme X, Instagram ou Facebook.

## [2026.12.77]

- Paramètres : libellés et descriptions harmonisés, notamment pour les boutons « À voir » et « Historique », avec des traductions françaises plus claires.

## [2026.12.76]

- Les liens YouTube qui s'ouvrent dans une nouvelle fenêtre (descriptions, chaînes, Shorts) répondent enfin : la WebView accepte les fenêtres multiples et récupère leur adresse. Les liens hors YouTube s'ouvrent dans PK Vidéocaster (ou via le sélecteur système pour les liens d'applications) au lieu de ne rien faire.
- Le menu contextuel des vidéos YouTube parle la langue de l’application (« Ajouter à la file », « Télécharger ») au lieu de l’anglais, et l’entrée « Star » disparaît.

## [2026.12.75]

- Chromecast : le fournisseur d'options du SDK Cast est désormais déclaré dans le manifeste et la permission « réseau local » d'Android 16 est demandée — le sélecteur s'ouvre et trouve les appareils au lieu de répondre « indisponible ».
- PK Vidéocaster adopte une icône clap de cinéma (le popcorn disparaît) et le bouton flottant se déplace désormais sur toutes les pages, même celles qui captent les gestes (fils X, Instagram).
- La barre média laisse place à une pastille discrète et déplaçable (position mémorisée) ; un appui déplie play/pause, progression, source et stop.

## [2026.12.74]

- La barre média n'affiche plus qu'un seul lecteur : ce qui sonne en priorité, sinon la lecture la plus récente — défiler un fil X ou Instagram n'empile plus une barre par vidéo.

## [2026.12.73]

- La notification de lecture des vidéos du navigateur (X, Instagram, Facebook, tout site) devient une vraie notification média : pause/reprise fonctionnels, stop, titre de la page, et un appui qui ramène dans l'application à la source du son. Elle disparaît quand la vidéo s'arrête et ne reste plus bloquée dans la barre.

## [2026.12.71]

- L'application vérifie les mises à jour à l'ouverture (au plus une fois par heure) et via une tâche d'arrière-plan légère (environ toutes les 6 h) : une nouvelle version annonce par un toast dans l'app ou une notification, une seule fois par version, avec raccourci vers l'installation.

## [2026.12.70]

- Mini-lecture déclenchée par toute lecture, y compris muette, et même depuis un autre onglet : quitter le service met dans le coin ce qui joue vraiment.
- En quittant l'application avec une vidéo de navigateur en lecture, le Picture-in-Picture système Android l'affiche, comme pour YouTube (réglable via l'option Picture-in-Picture).
- La bulle devient une barre média permanente : play/pause, progression (temps / durée), nom de la source, retour à l'onglet qui joue, et stop.

## [2026.12.69]

- La mini-lecture devient universelle : quitter X, Instagram, Facebook ou n'importe quel site garde dans le coin la vidéo qui a du son ; lancer une vidéo YouTube la remplace en coupant la lecture de la page. Une vidéo muette (reels automatiques) ne déclenche pas la mini-lecture, et la bulle reste là pour l'identifier et la couper.

## [2026.12.68]

- Les favoris de l'accueil Vidéocaster s'affichent par ordre alphabétique (même nom : par adresse), les sites demandés sont rangés dans la liste de référence.
- La liste des onglets gagne un bouton « Fermer tous les onglets » avec confirmation ; un onglet d'accueil vierge reste après la fermeture.

## [2026.12.67]

- La section « Soutenir » ne garde que le lien Ko-fi de PKTube ; les liens GitHub Sponsors, Liberapay, PayPal et Stripe de l'auteur amont sont retirés.

## [2026.12.66]

- Nouvelle FAQ intégrée, propre à PKTube : mise à jour, extensions, bouton flottant, glisser de la barre de titre, bulle des médias, flux nommés, téléchargement, vignettes locales, historique et connexion Google — en français et en anglais. Elle remplace la FAQ de NouTube amont dans Réglages → À propos → FAQ.

## [2026.12.65]

- Le bouton « Vérifier la mise à jour » revient directement sous « À propos » dans les réglages, sans passer par la page À propos.

## [2026.12.64]

- Nouveaux sites ajoutés à l'accueil Vidéocaster : Senpai Stream, Coflix (.mom), Purstream, Purstream Eat, Senpai Wiki, Zagziv et FStream. L'ajout se fait une seule fois et ne recrée pas les sites que tu as retirés.

## [2026.12.63]

- Le bouton flottant ne garde que les services et Paramètres ; **Extensions** devient une entrée des réglages (section Outils) et rouvre le gestionnaire complet — activer, désactiver, ajouter — au lieu du store direct.

## [2026.12.62]

- Nouvelle bulle permanente : toute vidéo ou son qui joue dans un onglet du navigateur, même en arrière-plan, s'affiche avec sa source et un bouton stop — plus de son mystère sans savoir d'où il vient. Un appui sur la bulle rejoint l'onglet qui joue.

## [2026.12.61]

- La recherche de mise à jour examine les dix dernières versions GitHub et retient la plus récente, au lieu du seul badge « latest » que deux builds finis dans le désordre laissaient sur une version ancienne.
- La barre de titre de l'accueil Vidéocaster se glisse vers la gauche ou la droite pour rejoindre un autre service (YouTube, Music, réseaux activés), sans passer par le bouton flottant.

## [2026.12.60]

- Le menu ⋮ disparaît sur Android : les réglages et les extensions rejoignent le bouton flottant (télévision, popcorn, réseaux, extensions, paramètres).
- Réglages rationalisés : préférences, options PK et apparence réunies sur une page ; l'À propos regroupe version, vérification de mise à jour (une seule) et journal ; l'historique local se trouve dans les réglages.
- Le journal des modifications suit désormais les versions PKTube (mondary/Android_PKtube) et non plus celles de NouTube amont.

## [2026.12.59]

- Le menu flottant montre un popcorn pour PK Vidéocaster et une télévision à la place de la mosaïque.
- Les flux détectés portent le nom du serveur et la qualité (ex. « cdn.site · 1080p ») au lieu de numéros, et un seul flux est gardé par dossier de serveur : la playlist principale ou la meilleure qualité remplace ses variantes.

## [2026.12.58]

- L'icône extensions reste sur l'accueil Vidéocaster et disparaît sur les pages ; la croix qui quittait le navigateur est supprimée, le bouton flottant fait le changement de service.

## [2026.12.57]

- L'historique reste à gauche d'À regarder plus tard dans la barre Android, y compris au passage vers YouTube Music.
- Les réseaux ouverts depuis le bouton flottant sont séparés des onglets de Vidéocaster ; l'ouverture et la restauration ne doivent plus sélectionner un autre service.
- Le retour de Vidéocaster reste dans son navigateur et revient à son accueil au début de l'historique. Les onglets restaurés ne chargent leur moteur qu'à la première ouverture.

## [2026.12.56]

- Accueil Vidéocaster sombre, sans commandes de page inutiles ; les sites visités affichent une capture locale au lieu d'une illustration.
- Les réseaux X, Instagram et Facebook peuvent être activés ou masqués dans les préférences du menu flottant.

## [2026.12.55]

- **Accueil PK Vidéocaster simplifié** : chaque site favori apparaît une seule fois en vignette avec son favicon ; les pages enregistrées restent distinctes.
- La bibliothèque importée n’apparaît que lorsqu’elle contient des entrées. Son import reste accessible depuis **+**, comme l’ajout d’un site.
- Les favicons essaient maintenant une source de secours par domaine avant d’afficher l’initiale du site.

## [2026.12.54]

- **Facebook, Instagram et X** s’ouvrent maintenant sans barre d’adresse ni barre de navigateur, en plein écran. **PK Vidéocaster** conserve ses commandes de navigation.

## [2026.12.53]

- Android Auto : les commandes **Précédent** et **Suivant** remplacent les boutons de saut avant/arrière. La vitesse se règle avec un seul bouton cyclique, sans doublon **1×**.
- Android Auto : **À regarder plus tard** et les playlists enchaînent leurs vidéos, avec navigation précédente/suivante depuis l’écran de la voiture.
- Watch Later : à la fin d’une vidéo, PKTube passe au suivant même si l’autoplay général de YouTube est désactivé.

## [2026.12.52]

- **Performances des réseaux sociaux** : le détecteur de vidéos ne parcourt plus tous les liens ni toutes les ressources de la page, limite les lecteurs suivis et ne remonte l’état que du lecteur attaché (ou plein écran). Les fils X, Instagram et Facebook sont nettement moins sollicités.
- **Appui long sur une image** : un menu propose de **télécharger l’image** ou de copier son adresse ; sur un lien, ouvrir, copier ou télécharger s’il s’agit d’un flux direct.
- **Onglets** : un nouvel onglet, et la fermeture du dernier onglet, ouvrent l’**accueil PK Vidéocaster** avec les sites favoris — plus la page Google.

## [2026.12.51]

- Navigateur : une **croix** ferme PK Vidéocaster depuis n’importe quelle page, à côté du compteur d’onglets. Si une vidéo joue, elle passe dans le mini-lecteur au lieu de s’arrêter.

## [2026.12.50]

- Feuille des flux : une icône **Chromecast** envoie un flux direct sur un appareil Cast, à côté de la lecture dans le lecteur Android et du lecteur du site. Le choix de l’appareil s’ouvre au premier envoi, puis le flux est chargé sur le récepteur.
- Le build **FOSS** reste sans Google Play Services : l’option n’y apparaît pas.

## [2026.12.49]

- Accueil **PK Vidéocaster** repensé comme un accueil de streaming : carrousel de favoris en grand format avec les boutons **Ouvrir** et **Détails**, pastilles de navigation, favicon et nom de chaque source.
- La **bibliothèque** et les **pages enregistrées** passent en rangées horizontales d’affiches, avec le nombre d’entrées, l’actualisation de la bibliothèque et le retrait direct.
- Thème **cinéma** sombre, variante **papier** en mode clair, et une animation d’entrée discrète (désactivée si les animations sont réduites).

## [2026.12.48]

- Lecteur Android : un double appui à gauche recule de 10 s, à droite avance de 10 s, avec un indicateur au centre.
- Le cadrage **Ajusté / Rempli / Étiré** devient un **zoom de 0 à 100 %**, comme la barre du lecteur YouTube : 0 % montre toute l’image, 100 % la recadre pour remplir l’écran. Le niveau se règle dans le lecteur et dans les réglages, et il est conservé.

## [2026.12.47]

- Ajoute **Extensions** au menu ⋮ de YouTube et YouTube Music : le gestionnaire d’add-ons s’ouvre partout, avec une note rappelant qu’ils s’appliquent au navigateur PK Vidéocaster.
- Le bouton de détection de flux passe en indigo plein (icône et pastille) dès qu’un flux est détecté, en plus du compteur.

## [2026.12.46]

- Landing : la barre de navigation se replie aussi sur tablette, et une animation qui échoue ne peut plus laisser la page masquée.

## [2026.12.45]

- Ajoute la page de présentation `store/` en français et en anglais : captures réelles de l’application, bannière, carte sociale, GIF et MP4 du parcours, avec un script de bundle FTP.
- Remplace les captures NouTube des READMEs par des captures de PKTube.

## [2026.12.44]

- En voiture, un bouton **J’aime** suit l’état de la vidéo (cœur plein quand elle est aimée) et permet de l’aimer sans toucher au téléphone.
- En voiture, le bouton de vitesse est activé et un bouton **1×** apparaît dès que la vitesse n’est pas normale : un podcast en 1,5× suivi d’une musique se remet à 1 en un appui.
- Le bouton J’aime est aussi dans la notification Android.

## [2026.12.43]

- En voiture, une vidéo lancée depuis l’écran de la voiture joue désormais sur la page YouTube du téléphone quand l’application est encore ouverte : le son emprunte le même chemin que la lecture au téléphone, qui sort correctement, et la voiture continue de contrôler lecture, position et vitesse. Le lecteur caché reste le repli quand l’application n’est plus disponible.
- Le lecteur voiture force le son du lecteur YouTube lui-même (et plus seulement de la balise vidéo) quand une publicité ou une session restaurée l’a coupé.

## [2026.12.42]

- Corrige le silence en voiture : le lecteur Android prend maintenant le focus audio, se met en pause pendant une annonce ou un appel et s’arrête si la voiture ou le casque se déconnecte, au lieu de laisser la vidéo avancer sans son.
- Ne met plus la page YouTube en sourdine quand la vidéo chargée est garée hors écran (mini-lecteur du navigateur). Un retour à la lecture réactive le son, même si la page s’était mise en sourdine après une publicité ou une session restaurée.
- Dans Android Auto, le lecteur réactive le son si YouTube l’a coupé.

## [2026.12.41]

- Un seul mini-lecteur pour toute l’application : une vidéo YouTube continue dans un coin au-dessus de PK Vidéocaster, et une vidéo du navigateur y continue quand on revient sur YouTube. Les deux ne s’affichent jamais ensemble : l’autre vidéo se met en pause et reprend sa place quand la première est fermée.
- Les onglets de PK Vidéocaster sont conservés d’une session à l’autre.
- Le lecteur Android garde une seule barre en haut, comme le lecteur YouTube : vitesse, qualité (**Auto**, **Éco**, résolutions), cadrage et flux, en boutons directs.
- Les commandes PK s’affichent aussi sur une vidéo en plein écran hébergée dans un cadre d’un autre site, et un bouton les réduit en mini-lecteur.

## [2026.12.40]

- Masque les commandes YouTube derrière PK Vidéocaster et rend sa barre d’adresse opaque, sous la barre d’état Android.
- Remplace les menus déroulants du lecteur Android par des boutons dans le lecteur. Le changement de flux garde la même fenêtre ouverte et un flux de remplacement en échec ne coupe plus la lecture précédente.
- Ajoute le mode **Éco** pour choisir le débit le plus bas lorsqu’un flux propose plusieurs variantes.

## [2026.12.39]

- Rend le plein écran du navigateur immersif pour supprimer la bande claire sous la vidéo et affiche automatiquement les commandes PK repliables.
- Ajoute au lecteur du site la lecture/pause, le choix du cadrage et un accès aux flux détectés. Le menu de vitesse propose jusqu’à 2×.
- Le lecteur Android propose des menus de vitesse, de qualité et de cadrage, et permet de revenir au choix du flux. Il indique le chargement et revient au navigateur si le flux reste bloqué au démarrage.

## [2026.12.38]

- Ajoute le choix du format d’image du lecteur Android : **Ajusté** (toute l’image), **Rempli** (recadrée plein écran) ou **Étiré**, depuis le lecteur et depuis les réglages. Le choix est conservé.
- Remplace l’indicateur de luminosité et de volume par une carte centrée avec icône, pourcentage et jauge verticale.

## [2026.12.37]

- Ajoute les raccourcis de streaming **CinePulse** (cinepulse.live), **Coflix** (coflix.gold) et **FS3** (fs3.site) sur l’accueil de PK Vidéocaster, une seule fois pour les installations existantes.

## [2026.12.36]

- Autorise la lecture des flux servis en HTTP simple, comme VLC ou Web Video Caster : Media3 les refusait à cause du réglage Android, pas du flux lui-même.
- Envoie au flux les mêmes en-têtes que le lecteur du site : page d’origine (même dans une iframe), `Origin`, user-agent du navigateur et cookies visibles de la page.
- Distingue les vrais refus : le message indique désormais le code HTTP (401/403, 404…) ou un format non pris en charge, au lieu d’un échec générique.

## [2026.12.35]

- Quand le lecteur Android ne peut pas démarrer un flux (DRM, cookies, session protégée), PKTube ouvre automatiquement le lecteur du site au lieu de seulement afficher une erreur.
- La surimpression du lecteur du site se replie en une pastille après quelques secondes, pour laisser accès aux commandes d’origine (sous-titres, qualité). Un bouton permet de la replier tout de suite.
- Rappelle dans la liste des flux que les flux protégés se lisent avec le lecteur du site.

## [2026.12.34]

- Empêche la dernière vidéo YouTube de reprendre l’écran quand le téléphone passe en paysage alors que PK Vidéocaster est ouvert.
- Regroupe tous les contrôles PK du plein écran YouTube dans une seule barre en haut : vitesses, qualités et curseur de cadrage (Cadrer ↔ Remplir).
- Vignettes d’onglets : l’aperçu remplit toute la carte, sans bande blanche, et le bouton de fermeture est visible et fonctionnel.

## [2026.12.33]

- Corrige les contrôles du lecteur YouTube : une erreur de script sur `ytInitialPlayerResponse` interrompait toute la suite, donc les gestes de luminosité et de volume, la barre de vitesse, le cadrage et le SponsorBlock ne s’installaient plus. Chaque fonctionnalité est maintenant isolée.
- Déplace le panneau du lecteur du site en bas de l’écran, avec la barre de progression à portée de pouce, et remplace les clics de luminosité et de volume par des curseurs avec pourcentage.
- Ouvre les vidéos YouTube intégrées sur leur page de lecture, ce qui évite l’erreur 153 « regarder sur YouTube ».
- Android Auto : le service média résiste à une bibliothèque illisible et accepte les clients Google re-signés ; un refus est journalisé.

## [2026.12.32]

- Corrige l’accueil YouTube blanc : la page était jugée chargée dès que son en-tête s’affichait, même sans aucune vidéo, donc aucune relance n’avait lieu. L’application vérifie maintenant que le fil contient réellement des cartes ou un message, puis recharge le document comme le faisait le contournement manuel.
- Un accueil volontairement vide (option « Masquer le fil d’accueil ») et les messages d’historique désactivé ou de connexion ne déclenchent aucune relance.

## [2026.12.31]

- Ajoute la barre de progression au lecteur du site, avec le temps écoulé et la durée, dans la même barre que la vitesse, la luminosité, le volume et le verrouillage. On la déplace au doigt pour avancer.
- Ajoute la position et le choix de résolution (Auto, 1080p, 720p…) au lecteur Android.
- Installe SponsorBlock au premier usage de PK Vidéocaster pour passer les séquences sponsorisées ; un retrait volontaire n’est pas annulé.

## [2026.12.30]

- Rend le bouton de services déplaçable, mémorise sa position et le masque en plein écran et pendant le lecteur du site.
- Supprime la bande blanche du plein écran : le navigateur occupe toute la fenêtre et escamote les barres système.
- Efface la barre d’outils quand la page défile vers le bas et la ramène quand on remonte.
- Remplace le formulaire permanent de l’accueil par un bouton +, et permet d’importer une bibliothèque JSON ou M3U depuis une adresse ou en la collant, avec actualisation.
- Réserve l’accueil aux sites de l’utilisateur : les services restent dans le bouton flottant, et un appui long déplace une page enregistrée vers les favoris.
- Agrandit et améliore les vignettes d’onglets, avec le titre superposé, et corrige la fermeture du panneau des onglets.

## [2026.12.29]

- Remplace les barres de services par un bouton flottant commun. PK Vidéocaster s’affiche dans la page ; le compteur d’onglets ouvre une grille de vignettes.
- Permet de garder le lecteur du site, y compris dans une iframe, avec vitesse, luminosité vidéo, volume et verrouillage. Les flux directs restent disponibles dans le lecteur Android.
- Ouvre les fenêtres de connexion dans une session Firefox distincte, active l’autoremplissage Android et propose le navigateur système si le fournisseur l’exige.
- Relance l’accueil YouTube sur demande et recharge le document si son actualisation dans la page échoue.

## [2026.12.28]

- Corrige la détection des vidéos dans le navigateur : les flux détectés parviennent maintenant à l’application et le compteur s’affiche.
- Conserve la liste des flux quand la page change d’adresse pendant la lecture.
- Indique le type de chaque flux (HLS, DASH, MP4…) et ignore les fragments de flux.
- Complète le lecteur : appui pour retrouver les commandes, réglage de la luminosité et du volume avec retour à l’écran, verrouillage, vitesse et message d’erreur explicite.

## [2026.12.27]

- Corrige la barre de services du navigateur : elle occupe de nouveau une seule rangée et laisse toute la hauteur à la page.

## [2026.12.26]

- Ajoute une barre de services et une liste de flux détectés par onglet.
- Ajoute un lecteur vidéo Android natif avec réglages de lecture.

## [2026.12.25]

- Ajoute de vrais onglets de navigation : ouverture, sélection, fermeture et conservation des pages ouvertes.
- Ajoute des signets de pages web distincts des raccourcis favoris, enregistrés entre les ouvertures de PK Vidéocaster.
- Détecte les vidéos HTML5, les liens vers des fichiers vidéo et les pages vidéo YouTube; propose de les ouvrir dans PKTube.

## [2026.12.24]

- Ajoute un bouton **PK Vidéocaster** dans la barre d'outils : il ouvre la page d'accueil du navigateur.
- Ajoute une page d'accueil du navigateur avec les **sites favoris** (YouTube, YouTube Music, X, Instagram, Facebook), une barre d'adresse/recherche et l'ajout de sites personnalisés.
- Ajoute des raccourcis vers les sites favoris dans le navigateur. YouTube et YouTube Music s'ouvrent dans le lecteur de l'app, les autres sites dans le navigateur.
- Ajoute un lien **Store d'extensions** dans le gestionnaire d'extensions.

## [2026.12.23]

- Corrige le démarrage du navigateur : le composant natif du moteur Firefox est maintenant reconnu par l’interface, qui ne plante plus à l’ouverture.

## [2026.12.22]

- Corrige le plein écran des vidéos dans le navigateur : la page reste dans la vue du navigateur et la barre d’outils disparaît sans faire disparaître la vidéo.

## [2026.12.21]

- Corrige la configuration de build du navigateur Firefox : le dépôt Maven de Mozilla est déclaré par la configuration Expo, y compris après une génération propre du projet Android.

## [2026.12.20]

- Ajoute un navigateur web sur le moteur de Firefox : menu **⋮ → Navigateur web**, liens partagés vers PKTube et liens non YouTube ouverts dans l’app (Android).
- Ajoute un gestionnaire d’extensions : recherche et installation depuis le store Mozilla, activation, désinstallation et mise à jour. uBlock Origin s’installe automatiquement à la première ouverture.
- Demande de nouvelles autorisations à la demande des sites visités : caméra et position.
- Exige désormais Android 8 ou plus récent, requis par le moteur Firefox.

## [2026.12.19]

- Android Auto : ouvre Watch Later, les playlists et l’historique du compte YouTube connecté à PKTube.
- Android Auto : affiche les résultats de recherche YouTube avec leurs titres et vignettes, et lance la lecture audio à la sélection ou par commande vocale.
- Ajoute une action **Diffuser avec Web Video Caster** dans le menu des vidéos Android.

## [2026.12.18]

- Actualise l’accueil mobile dans la page YouTube existante, pour éviter l’écran blanc après un glissement vers le bas ou un appui sur Actualiser.
- Étend le fond bleu de l’icône jusqu’aux bords et retire le contour façon sticker.

## [2026.12.17]

- Corrige le chargement initial de YouTube sur Android. Si l’accueil reste blanc, PKTube le recharge une fois, puis propose de réessayer si nécessaire.
- Remplace l’icône de PKTube par le nouveau visuel avec le badge PK.

## [2026.12.16]

- Ajoute une intégration Android Auto : PKTube apparaît comme application média, avec historique local, bibliothèque, Watch Later et recherche.
- Les commandes lecture/pause passent par la session média existante ; la vidéo n'est pas projetée, seul le son est diffusé.

## [2026.12.15]

- Renforce le verrouillage plein écran : état du cadenas, masquage des commandes et interception du retour Android.
- Évite de perdre une demande de retour à YouTube si YouTube Music est encore en cours de chargement.
- Active par défaut les boutons de scripts épinglés pour les nouvelles installations.

## [2026.12.14]

- Remplace les réglages plein écran Android redondants par un bouton de verrouillage direct.
- Abaisse légèrement la barre de cadrage sur les écrans peu hauts en paysage.

## [2026.12.13]

- Active le mini-lecteur Android lors de la navigation hors d'une vidéo ; il reste désactivable dans les réglages.

## [2026.12.12]

- Rétablit le sélecteur YouTube / YouTube Music, suivi des raccourcis À voir et Historique YouTube.
- Regroupe les réglages de blocage des publicités et des sponsors dans les préférences de l'application.
- Déplace la barre de cadrage plus haut sur les écrans de faible hauteur en paysage.
- Ajoute une tentative de passage des publicités disposant d'un bouton « Ignorer ».
