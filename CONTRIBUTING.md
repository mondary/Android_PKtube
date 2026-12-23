# Contribuer à PKTube

Merci de votre intérêt pour PKTube, l’application Android qui réunit YouTube sans publicité, le navigateur PK Vidéocaster, un lecteur universel de flux et la télécommande TV.

## Signaler un problème

Ouvrez une [issue](https://github.com/mondary/Android_PKtube/issues) en indiquant :

- la version de PKTube (**Réglages → Vérifier la mise à jour**, ou **À propos**) ;
- le modèle d’appareil et la version d’Android ;
- les étapes pour reproduire et le résultat attendu ;
- une capture ou un journal si possible.

Vérifiez d’abord les issues existantes.

## Développement

### Prérequis

- [Bun](https://bun.com/docs/installation)
- [Android SDK](https://developer.android.com/studio) et JDK 17 pour l’application Android
- Un émulateur ou un téléphone Android 8 ou plus récent

### Installer et lancer

```shell
git clone https://github.com/mondary/Android_PKtube.git
cd Android_PKtube/PKTube
bun install
bun dev
```

Pour lancer l’application Android en variante debug :

```shell
bun android
```

Si Gradle ne trouve pas le SDK, définissez `ANDROID_HOME`, par exemple `export ANDROID_HOME=$HOME/Library/Android/sdk`.

### Construire l’APK

Le script de page (`assets/scripts/main.bjs`) n’est pas régénéré par Gradle. Depuis `PKTube/` :

```shell
bun run bundle
cd android
./gradlew assembleFullRelease -PreactNativeArchitectures=arm64-v8a
```

La construction, la signature et la publication des versions sont décrites dans [AGENTS.md](AGENTS.md). Les APK publiés sont signés localement : ne pas lancer le workflow GitHub de build après une release.

### Tests

```shell
cd PKTube
bun test
```

Pour les tests Kotlin du module navigateur :

```shell
cd PKTube/android
./gradlew :pk-web:testFullDebugUnitTest
```

## Pull requests

1. Travaillez sur une branche dédiée.
2. Vérifiez les tests concernés, le typage et le serveur de langage si vous ajoutez des symboles exportés.
3. Décrivez le comportement modifié et les vérifications réalisées.

## Convention de commits

Format : `PREFIXE: description en minuscules`, avec les préfixes `ADD`, `FIX`, `REFACTO` ou `MAJ`. Toute modification de l’application incrémente la version (CalVer), synchronise `CHANGELOG.md` et le bandeau de version de `README.md` et `README_en.md`, puis est publiée.

Soutenir PKTube sur [Ko-fi](https://ko-fi.com/pouark).
