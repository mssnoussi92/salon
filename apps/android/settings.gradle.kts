// The Android app (ADR-0021; docs/briefs/AND-02.md). Built in GitHub Actions only:
// .github/workflows/android.yml. Versions: docs/toolchain-lock.md.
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
rootProject.name = "salon-android"
include(":app")
