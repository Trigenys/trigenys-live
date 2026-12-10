plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.roborazzi)
}

android {
    namespace = "com.trigenys.live"
    compileSdk = 37

    defaultConfig {
        applicationId = "com.trigenys.live"
        minSdk = 26
        targetSdk = 36
        // Le workflow de release injecte la version du tag ; en local on garde 0.1.0.
        versionCode = (findProperty("appVersionCode") as String?)?.toInt() ?: 1
        versionName = (findProperty("appVersionName") as String?) ?: "0.1.0"
        // Source des mises à jour : publiée par le workflow de release. Si le dépôt devient privé,
        // la pointer vers un hébergement public (voir docs/android-release.md).
        buildConfigField(
            "String",
            "UPDATE_MANIFEST_URL",
            "\"${findProperty("updateManifestUrl") ?: "https://github.com/Trigenys/trigenys-live/releases/latest/download/latest.json"}\"",
        )
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    // Clé de release lue dans l'environnement (jamais dans le dépôt) ; absente, la release reste non signée.
    signingConfigs {
        System.getenv("PRISME_KEYSTORE_FILE")?.let { store ->
            create("release") {
                storeFile = file(store)
                storePassword = System.getenv("PRISME_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("PRISME_KEY_ALIAS")
                keyPassword = System.getenv("PRISME_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.findByName("release")
        }
    }

    testOptions {
        unitTests.isIncludeAndroidResources = true
    }

    lint {
        abortOnError = true
    }
}

dependencies {
    implementation(project(":core-ui"))
    implementation(project(":data"))
    implementation(project(":player"))
    implementation(project(":feature-onboarding"))
    implementation(project(":feature-feed"))
    implementation(project(":feature-channels"))

    val composeBom = platform(libs.androidx.compose.bom)
    implementation(composeBom)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.core.splashscreen)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.navigation.compose)
    debugImplementation(libs.androidx.compose.ui.tooling)

    testImplementation(project(":core-testing"))
    testImplementation(composeBom)
    testImplementation(libs.junit4)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.androidx.test.ext.junit)
    testImplementation(libs.robolectric)
    testImplementation(libs.roborazzi)
    testImplementation(libs.roborazzi.compose)
    testImplementation(libs.androidx.compose.ui.test.junit4)
    debugImplementation(libs.androidx.compose.ui.test.manifest)
}

roborazzi {
    outputDir.set(file("src/test/screenshots"))
}
