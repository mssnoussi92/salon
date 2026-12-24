// "Salon (essai)": a throwaway test app that shows Salon in a WebView on an Android TV. Branch
// exp/and-test-shell, never merged; the real app is ADR-0021's.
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
rootProject.name = "salon-essai"
include(":app")
