pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "trigenys-live"

include(":app")
include(":core-ui")
include(":data")
include(":player")
include(":feature-onboarding")
include(":feature-feed")
include(":feature-channels")
include(":core-testing")
include(":elastique")
include(":netlogger")
