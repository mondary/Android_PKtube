plugins {
    id("com.android.application")
}

android {
    namespace = "com.mondary.pktubetv"
    compileSdk = 37
    sourceSets.getByName("main").kotlin.directories.add("../../PKTube/modules/pk-web/android/src/main/java/expo/modules/pkweb/mediatracks")

    defaultConfig {
        applicationId = "com.mondary.pktubetv"
        minSdk = 24
        targetSdk = 36
        versionCode = 202612175
        versionName = "2026.12.175"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("com.google.android.gms:play-services-cast-tv:21.1.1")
    implementation("com.google.android.gms:play-services-cast:23.0.0")
    implementation("androidx.media:media:1.7.0")
    implementation("androidx.core:core:1.15.0")
    implementation("androidx.webkit:webkit:1.13.0")
    implementation("androidx.media3:media3-exoplayer:1.8.0")
    implementation("androidx.media3:media3-datasource:1.8.0")
    implementation("androidx.media3:media3-database:1.8.0")
    implementation("androidx.media3:media3-exoplayer-hls:1.8.0")
    implementation("androidx.media3:media3-exoplayer-dash:1.8.0")
    implementation("androidx.media3:media3-ui:1.8.0")
}
