plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.compose)
}

// Doublures de test partagées par les modules (testImplementation uniquement, jamais dans l'APK).
android {
    namespace = "com.trigenys.live.testing"
    buildFeatures { compose = true }
}

dependencies {
    api(project(":data"))
    api(project(":player"))
    api(libs.kotlinx.coroutines.test)
    api(libs.junit4)

    val composeBom = platform(libs.androidx.compose.bom)
    implementation(composeBom)
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.foundation)
}
