# PKTube TV — prototype

Version **2026.12.175** · Android TV

En mode **Recevoir**, la télécommande du téléphone règle aussi la **Résolution** (Auto ou hauteur maximale), affiche la résolution réellement lue et l’avance du tampon, et transmet les réglages d’**avance**, de **cache disque** et de **pré-téléchargement** au lecteur. Utilisez **Langue audio** et **Sous-titres** pour YouTube et le streaming, ou **Désactivés** pour masquer le texte. Les sous-titres restent dans l’écran même avec le zoom. Mettez aussi PKTube à jour sur le téléphone.

Pour recevoir YouTube ou un flux PK Vidéocaster, choisissez **Recevoir · PKTube** sur la TV. Sur le téléphone, ouvrez **Cast → PKTube TV**, puis saisissez le code à six chiffres. En cas de besoin, saisissez l’adresse IP indiquée sur l’écran. Utilisez uniquement un réseau local de confiance : la liaison directe n’est pas chiffrée. **Retour** sur la TV ferme la session. Cette réception locale ne nécessite pas Cast Connect et permet de régler la luminosité de l’image et le cadrage depuis le téléphone.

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

**Limites :** YouTube dépend de la WebView de la box, des autorisations de lecture et des éventuelles demandes de connexion. Le filtrage publicitaire reste expérimental. Le mode Google Cast Connect distinct exige un identifiant Google Cast associé au package TV et l’enregistrement de la box hors Play Store. La navigation des sites web à la télécommande n'est pas garantie. La détection des flux sur la box et la synchronisation des favoris du téléphone ne sont pas implémentées.

Voir le [changelog](CHANGELOG.md). Soutenir le projet sur [Ko-fi](https://ko-fi.com/pouark).
