plugins {
    alias(libs.plugins.kotlin.jvm)
}

// Cœur de l'algorithme v6 : Kotlin JVM pur, aucune dépendance à Android, à Media3, à une horloge ni au réseau.
kotlin { jvmToolchain(21) }

dependencies {
    testImplementation(libs.junit4)
    testImplementation(libs.kotlinx.serialization.json)
}

tasks.withType<Test>().configureEach {
    // Vecteurs de conformité générés depuis le simulateur Python (rd/conformite/).
    systemProperty("conformite.dir", rootProject.file("../rd/conformite").absolutePath)
    inputs.dir(rootProject.file("../rd/conformite"))
}
