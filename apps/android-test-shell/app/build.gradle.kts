plugins {
    id("com.android.application")
}

android {
    namespace = "household.salon.tvtest"
    compileSdk = 36
    buildToolsVersion = "36.0.0"
    defaultConfig {
        applicationId = "household.salon.tvtest"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "essai-1"
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            // The runner's throwaway key: each build has another one, so a newer build installs
            // only after the old one is uninstalled.
            signingConfig = signingConfigs.getByName("debug")
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    lint {
        checkReleaseBuilds = false
    }
}
