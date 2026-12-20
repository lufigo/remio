plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.hilt)
    alias(libs.plugins.ksp)
}

// google-services.json is not in the repo (public): without it the app builds without push and falls back to the background sync
if (file("google-services.json").exists()) pluginManager.apply("com.google.gms.google-services")

android {
    namespace = "cz.remio.android"
    compileSdk = 37
    defaultConfig {
        applicationId = "cz.remio.app"
        minSdk = 31
        targetSdk = 37
        // bumped with every APK handed out; a release overrides both from its tag
        val local = "0.1.24"
        versionName = (findProperty("versionName") as String?) ?: local
        versionCode = (findProperty("versionCode") as String?)?.toInt() ?: local.split(".").fold(0) { code, part -> code * 100 + part.toInt() }
        manifestPlaceholders["appAuthRedirectScheme"] = "cz.remio.app"
        ndk { abiFilters += listOf("arm64-v8a", "x86_64") } // the ABIs the Yrs bridge is built for (D-064)
    }
    // The release key is never in the repo (D-045, D-049): CI decodes it from a secret and passes the paths in the environment.
    val keystore = System.getenv("REMIO_KEYSTORE_FILE")
    if (keystore != null) signingConfigs.create("release") {
        storeFile = file(keystore)
        storePassword = System.getenv("REMIO_KEYSTORE_PASSWORD")
        keyAlias = System.getenv("REMIO_KEY_ALIAS")
        keyPassword = System.getenv("REMIO_KEY_PASSWORD")
    }
    buildTypes {
        release {
            signingConfig = signingConfigs.findByName("release") // null without the key: the build is then unsigned
            // R8 shrinks and obfuscates (Google Play scores DEX optimization); keep rules for JNA and UniFFI live in core
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
    buildFeatures { compose = true; buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    androidResources { localeFilters += listOf("cs", "en") }
}

dependencies {
    implementation(project(":core"))
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.ui.tooling.preview)
    debugImplementation(libs.androidx.compose.ui.tooling)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.core)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.hilt.lifecycle.viewmodel.compose)
    implementation(libs.hilt.android)
    ksp(libs.hilt.compiler)
    implementation(libs.room3.runtime)
    implementation(libs.androidx.sqlite.bundled)
    implementation(libs.androidx.security.crypto)
    implementation(libs.appauth)
    implementation(libs.androidx.work.runtime.ktx)
    implementation(libs.kotlinx.coroutines.android)
    implementation(platform(libs.firebase.bom))
    implementation(libs.firebase.messaging)
    // D-086: push without Play services (ntfy and other distributors). The connector pulls plain tink, security-crypto pulls
    // tink-android with the same classes: keep only tink-android, raised to the connector's version.
    implementation(libs.unifiedpush.connector) { exclude(group = "com.google.crypto.tink", module = "tink") }
    implementation(libs.tink.android)
    implementation(libs.okhttp)
    implementation(libs.retrofit2)

    testImplementation(libs.junit)
}
