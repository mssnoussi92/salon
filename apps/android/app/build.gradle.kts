import java.time.Duration
import java.time.Instant
import javax.inject.Inject

plugins {
    id("com.android.application")
}

/** The app's page (`pnpm build` makes it, in dist/android), as assets, without Vite's own list of files. */
abstract class PageAssets : DefaultTask() {
    @get:InputDirectory
    abstract val web: DirectoryProperty

    @get:OutputDirectory
    abstract val assets: DirectoryProperty

    @get:Inject
    abstract val files: FileSystemOperations

    @TaskAction
    fun copy() {
        files.sync {
            from(web) { exclude(".vite/**") }
            into(assets.dir("web"))
        }
    }
}

val webBuild = rootDir.resolve("../../dist/android")
val buildId = webBuild.resolve("version.json").let { file ->
    require(file.isFile) { "Run pnpm build first: ${file.name} isn't there" }
    requireNotNull(Regex("\"buildId\":\\s*\"([^\"]+)\"").find(file.readText())).groupValues[1]
}
/** ADR-0021 §7.3: a later build always has a higher number. */
val minutes = Duration.between(Instant.parse("2026-01-01T00:00:00Z"), Instant.now()).toMinutes().toInt()

android {
    namespace = "household.salon.app"
    compileSdk = 36
    buildToolsVersion = "36.0.0"
    defaultConfig {
        // Never changes: the app's storage and its updates hang on it (ADR-0021 §1.4).
        applicationId = "household.salon.app"
        minSdk = 26
        targetSdk = 36
        versionCode = minutes
        versionName = buildId
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }
    flavorDimensions += "app"
    productFlavors {
        // The two real ones leave CI unsigned (ADR-0021 §10).
        create("production") { dimension = "app" }
        create("staging") {
            dimension = "app"
            applicationIdSuffix = ".staging"
        }
        // CI's own: a key the runner makes and throws away, and src/check's assets for the tests.
        create("check") {
            dimension = "app"
            applicationIdSuffix = ".check"
            signingConfig = signingConfigs.getByName("debug")
        }
    }
    // The tests run on what ships: not debuggable.
    testBuildType = "release"
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    testOptions {
        unitTests.isIncludeAndroidResources = true
    }
    sourceSets {
        // The contract's samples (AND-01): the same file as the TypeScript tests.
        getByName("test") {
            kotlin.directories.add("src/ear/java")
            resources.directories.add(rootDir.resolve("../../packages/test-fixtures/salon-native").path)
        }
        // The tests' "network", for both kinds, and the mock provider's own films and channels.
        getByName("androidTest") {
            kotlin.directories.add("src/ear/java")
            assets.directories.add(rootDir.resolve("../../packages/test-fixtures/mock-provider/media").path)
        }
    }
    lint {
        abortOnError = true
        // Versions change by docs/toolchain-lock.md, not when lint hears of a newer one.
        disable += setOf("GradleDependency", "NewerVersionAvailable", "AndroidGradlePluginVersion", "OldTargetApi")
        // Most of Media3 that isn't its bare player is marked so. Its version is pinned: nothing of it
        // changes before we change that.
        disable += "UnsafeOptInUsageError"
    }
}

androidComponents {
    onVariants { variant ->
        val page = tasks.register<PageAssets>("${variant.name}Page") { web.set(webBuild) }
        variant.sources.assets?.addGeneratedSourceDirectory(page, PageAssets::assets)
    }
}

dependencies {
    implementation("androidx.activity:activity:1.13.0")
    implementation("androidx.core:core:1.18.0")
    implementation("androidx.webkit:webkit:1.18.0")
    implementation("androidx.media3:media3-exoplayer:1.11.1")
    implementation("androidx.media3:media3-exoplayer-hls:1.11.1")
    implementation("androidx.media3:media3-ui:1.11.1")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.18.1")

    androidTestImplementation("androidx.test:runner:1.7.0")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
}
