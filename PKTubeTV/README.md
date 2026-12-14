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

Les releases TV suivent le canal `tv-v<version>` : `../PKTube/android/gradlew -p . assembleRelease`, puis `zipalign` et `apksigner` avec le keystore de développement (`~/.android/debug.keystore`, alias `androiddebugkey`, mot de passe `android`), qui doit rester le même que celui de l'APK installé sur la box. L'APK est publié sous `PKTube-TV-<version>-arm64.apk` dans la release GitHub `tv-v<version>`.

L'accueil vérifie les mises à jour **silencieusement à chaque ouverture** : dès qu'une version plus récente existe, le bouton devient **Mettre à jour vers vX.Y.Z**, télécharge l'APK `PKTube-TV-<version>-arm64.apk` publié sur GitHub, vérifie le package, la version et la signature, puis lance l'installateur Android TV (une confirmation à la télécommande). L'autorisation d'installer des applications inconnues est demandée une seule fois, et l'installation reprend au retour des réglages. Plus besoin de transférer le fichier ni de l'installer depuis un gestionnaire de fichiers.

**Limites :** le filtrage publicitaire YouTube est expérimental et ne garantit pas l'absence de pubs. Sans prise en charge des scripts au démarrage par Android System WebView, un repli plus tardif ne peut pas filtrer les premières requêtes ; son efficacité sur la Pop reste à vérifier. Le récepteur Cast Connect et son lecteur natif sont expérimentaux. La réception exige un identifiant Google Cast associé au package TV, une configuration de l'émetteur mobile et l'enregistrement de la box pour un APK hors Play Store ; elle n'est pas encore validée. La navigation des sites web à la télécommande n'est pas garantie. La détection des flux et la synchronisation des favoris du téléphone ne sont pas encore implémentées. La lecture et les commandes nécessitent une vérification sur un appareil Android TV.

Voir le [changelog](CHANGELOG.md). Soutenir le projet sur [Ko-fi](https://ko-fi.com/pouark).
