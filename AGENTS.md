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

Préserver les modifications préexistantes et les données de l'utilisateur.
La publication ne remplace pas les tests sur un téléphone réel.
