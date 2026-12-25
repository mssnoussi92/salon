plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
}

// Not a debug build: debug mode "imposes a performance cost" (Android's page on Compose
// performance), and a slow Compose screen would tell us wrongly that native doesn't help.
android {
    namespace = "household.salon.measure"
    compileSdk = 36
    buildToolsVersion = "36.0.0"
    defaultConfig {
        applicationId = "household.salon.measure"
        minSdk = 26
        targetSdk = 36
        // 2: part 3 (measure.ts looks at it, an app without the bare page can't do that part).
        versionCode = 5
        versionName = "5"
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            // The runner's throwaway key: the app is measured and uninstalled.
            signingConfig = signingConfigs.getByName("debug")
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
    }
    buildFeatures {
        compose = true
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    // The film is read by byte ranges, straight from the APK.
    androidResources {
        noCompress += listOf("mp4", "ts", "png", "jpg")
    }
    // Written by tools/android-measure/prepare.ts and media.sh; never committed.
    sourceSets {
        getByName("main") {
            assets.directories.add(rootDir.resolve("../../out/android-measure/assets").path)
        }
    }
    lint {
        checkReleaseBuilds = false
    }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2026.06.01"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.activity:activity-compose:1.13.0")
    implementation("androidx.core:core-ktx:1.18.0")
    implementation("androidx.webkit:webkit:1.18.0")
    implementation("androidx.media3:media3-exoplayer:1.11.1")
    implementation("androidx.profileinstaller:profileinstaller:1.4.1")
}
