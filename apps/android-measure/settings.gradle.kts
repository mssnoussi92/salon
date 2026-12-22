// AND-00 (docs/briefs/AND-00.md): the measuring app. Branch exp/and-00-measure-tv, never merged.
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
rootProject.name = "salon-measure"
include(":app")
