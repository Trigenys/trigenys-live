plugins {
    alias(libs.plugins.kotlin.jvm)
}

// Journal réseau de lecture (WP R1) : Kotlin JVM pur, sans Android ; le lecteur l'alimente, l'application le stocke.
kotlin { jvmToolchain(21) }

dependencies {
    testImplementation(libs.junit4)
}
