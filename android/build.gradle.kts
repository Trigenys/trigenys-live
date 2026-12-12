plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.android.library) apply false
    alias(libs.plugins.kotlin.compose) apply false
    alias(libs.plugins.kotlin.jvm) apply false
    alias(libs.plugins.kotlin.serialization) apply false
    alias(libs.plugins.roborazzi) apply false
}

// Réglages communs à tous les modules bibliothèque : un seul endroit à modifier.
subprojects {
    plugins.withId("com.android.library") {
        extensions.configure<com.android.build.api.dsl.LibraryExtension> {
            compileSdk = 37
            defaultConfig {
                minSdk = 26
                testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
            }
            testOptions {
                unitTests.isIncludeAndroidResources = true
            }
            lint {
                abortOnError = true
                warningsAsErrors = false
            }
        }
    }
    // Robolectric est gourmand : un seul fork, tas borné.
    tasks.withType<Test>().configureEach {
        maxParallelForks = 1
        maxHeapSize = "1g"
        // Dépôt d'où Robolectric télécharge ses jars Android (défaut : Maven Central).
        // La CI passe un miroir, car Maven Central répond 429 aux runners partagés.
        providers.gradleProperty("robolectricRepoUrl").orNull?.let {
            systemProperty("robolectric.dependency.repo.url", it)
        }
    }
}
