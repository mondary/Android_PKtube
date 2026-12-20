# Changelog PKTube TV

## [2026.12.175] - 2026-12-20

### Added

- **Résolution** : plafond de résolution pour YouTube et le streaming, résolution réelle et avance du tampon renvoyées à la télécommande.
- **Chargement** : avance du lecteur, cache disque LRU et préchargement des flux progressifs configurés depuis le téléphone, avec reprise sur cache et lecture protégée des coupures.

## [2026.12.174] - 2026-12-20

### Added

- **Recevoir** : langues audio et sous-titres indépendants sur YouTube et en streaming. Le zoom conserve le texte à l’écran.

### Fixed

- **YouTube** : le réglage du volume et la sourdine sont aussi appliqués au lecteur YouTube lors des changements de voix.

## [2026.12.173] - 2026-12-20

### Added

- **Recevoir** : transmission des voix YouTube disponibles et de la piste active, choix du doublage ou de l’original depuis le téléphone.

### Fixed

- **Session** : une commande lente ou une erreur vidéo passagère ne ferme plus la diffusion ; la télécommande garde la main pendant le chargement.

## [2026.12.172] - 2026-12-19

### Added

- **Recevoir · PKTube** : associez le téléphone avec le code affiché pour diffuser YouTube ou PK Vidéocaster et régler lecture, luminosité et cadrage. Retour sur la TV ferme la session.

## [2026.12.162] - 2026-12-14

### Improved

- Filtrage expérimental des données YouTube TV lors de leur lecture JSON, en complément du filtrage réseau.
- Tente aussi d'activer le filtrage sur les WebView sans injection au début du document. Dans ce cas, les premières requêtes peuvent déjà être passées ; l'efficacité sur la Freebox reste à vérifier.

## [2026.12.161] - 2026-12-14

### Improved

- Mise à jour intégrée sur Android TV : vérification silencieuse dès l’accueil (le bouton affiche directement la nouvelle version disponible), reprise automatique de l’installation après autorisation des sources inconnues, secours sans quota sur le flux Atom GitHub et affichage de la version installée.

## [2026.12.160] - 2026-12-13

### Added

- Bouton « Vérifier les mises à jour » dans l'accueil TV : téléchargement d'un APK TV publié, vérification du package, de la version et de la signature, puis confirmation par l'installateur Android.

## [2026.12.159] - 2026-12-13

### Added

- Filtrage expérimental des réponses publicitaires YouTube et tentative de passer les publicités ignorables, repris de PKTube mobile lorsque la WebView prend en charge les scripts au démarrage.

### Limitations

- Le blocage ne garantit pas la disparition de toutes les publicités ; la lecture et le filtrage doivent être vérifiés sur la box. Les flux Cast reçus ne passent pas par la WebView YouTube.

## [2026.12.158] - 2026-12-13

### Added

- Intégration expérimentale Google Cast Connect et lecteur Media3 pour les flux envoyés à la TV.

### Limitations

- Un identifiant Google Cast, l'association du package TV et l'enregistrement de la box de test restent nécessaires ; l'émetteur mobile doit également être adapté. La réception n'est pas encore validée.

## [2026.12.157] - 2026-12-13

### Added

- Prototype Android TV séparé : accueil pilotable à la télécommande, accès à YouTube TV et raccourcis Vidéocaster.

### Fixed

- La page YouTube conserve son propre choix de consentement. Les liens externes sont limités aux domaines YouTube, et les commandes média distinguent lecture et pause.

### Limitations

- La navigation et la lecture sur les sites Vidéocaster ne sont pas encore validées à la télécommande sur un téléviseur.
- Ce prototype ne reprend pas encore la détection de flux, le lecteur natif ni les favoris du téléphone.
