# PKTube TV — prototype

Prototype Android TV séparé de l'application mobile (`com.mondary.pktubetv`). L'accueil ouvre YouTube TV ou une liste de sites dans une WebView. Le projet utilise le wrapper Gradle et le SDK Android du projet parent.

Depuis `PKTubeTV/`, construire l'APK de développement :

```sh
cd ../PKTube
bun build --target browser ../PKTubeTV/adblock/main.ts --outfile ../PKTubeTV/app/src/main/assets/youtube-adblock.js
cd ../PKTubeTV
../PKTube/android/gradlew -p . assembleDebug
```

Le résultat est `app/build/outputs/apk/debug/app-debug.apk`. Il est signé avec une clé de développement locale et n'est pas une release publiée.

L'accueil contient **Vérifier les mises à jour** : le bouton recherche les APK nommés `PKTube-TV-<version>-arm64.apk` dans les releases GitHub du projet. Android demande confirmation avant installation et peut demander l'autorisation d'installer depuis PKTube TV. La version installée et l'APK téléchargé doivent avoir la même signature.

**Limites :** le filtrage publicitaire YouTube est expérimental, dépend de la prise en charge des scripts au démarrage par Android System WebView et ne garantit pas l'absence de pubs. Le récepteur Cast Connect et son lecteur natif sont expérimentaux. La réception exige un identifiant Google Cast associé au package TV, une configuration de l'émetteur mobile et l'enregistrement de la box pour un APK hors Play Store ; elle n'est pas encore validée. La navigation des sites web à la télécommande n'est pas garantie. La détection des flux et la synchronisation des favoris du téléphone ne sont pas encore implémentées. La lecture et les commandes nécessitent une vérification sur un appareil Android TV.

Voir le [changelog](CHANGELOG.md). Soutenir le projet sur [Ko-fi](https://ko-fi.com/pouark).
