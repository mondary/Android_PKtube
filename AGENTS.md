# PKTube — mise à jour Android

## Build

- Le script de page (`PKTube/assets/scripts/main.bjs`) n'est **pas** régénéré par Gradle :
  lancer `bun run bundle` depuis `PKTube/` avant `./gradlew assembleFullRelease` depuis
  `PKTube/android/`, sinon l'APK embarque
  l'ancien script (contrôles YouTube, SponsorBlock et détection peuvent disparaître).

L'utilisateur demande que chaque modification de l'application Android soit
publiée afin qu'elle apparaisse dans la recherche de mises à jour intégrée.
Après build et vérifications, publier une release GitHub avec un APK signé
compatible et un tag pointant sur les sources correspondantes. Vérifier que
`releases/latest` propose cette version et que l'APK est téléchargeable.
Signaler explicitement tout blocage ; ne jamais annoncer une mise à jour
disponible avant vérification.

## Publication (locale)

- Construire et publier en local, pas sur GitHub : `bun run bundle`, puis
  `./gradlew assembleFullRelease -PreactNativeArchitectures=arm64-v8a`, `zipalign -p 4`,
  puis `apksigner sign` avec `PKTube/android/app/debug.keystore` (alias `androiddebugkey`,
  mot de passe `android`). Ce keystore produit le certificat des APK publiés
  (SHA-256 `FA:C6:17:45…:3B9C`) : une signature locale reste donc compatible avec les
  mises à jour déjà installées. Vérifier avec `apksigner verify --print-certs`.
- Créer la release avec `gh release create v<version> --title v<version> --notes-file
  PKTube/metadata/en-US/changelogs/<versionCode>04.txt --latest <apk>`.
- Annoter le tag avec ce **même fichier de notes** : `git tag -a v<version> -F <fichier>`.
  GitHub expose le message du tag dans `releases.atom` tant que la release n'existe pas,
  et l'application lit ce flux ; un tag `-m "v<version>"` y affiche une note inutile.
- Le workflow `build.yml` ne se déclenche plus sur un tag : il ne sert que de secours
  manuel (`workflow_dispatch`). Ne pas le relancer après une release locale, il
  réécrirait l'APK publié.

Préserver les modifications préexistantes et les données de l'utilisateur.
La publication ne remplace pas les tests sur un téléphone réel.
