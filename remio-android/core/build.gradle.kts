import java.io.File

plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.androidx.room3)
    alias(libs.plugins.ksp)
}

android {
    namespace = "cz.remio.core"
    compileSdk = 37
    defaultConfig { minSdk = 31 }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

// --- Yrs bridge (D-064, D-076): the Rust crate in yrs-bridge/ at the repo root is built here, no binaries live in the repo. ---
// Needs Rust (cargo, rustup targets aarch64-linux-android and x86_64-linux-android), cargo-ndk and the NDK.
val crateDir = rootProject.file("../yrs-bridge")
val cargoTarget = layout.buildDirectory.dir("yrs/target")
val ndkVersion = "27.2.12479018"
val sdkDir = rootProject.file("local.properties").takeIf { it.exists() }
    ?.readLines()?.firstOrNull { it.startsWith("sdk.dir=") }?.substringAfter("=")
    ?: System.getenv("ANDROID_HOME") ?: System.getenv("ANDROID_SDK_ROOT")
val rustPath = listOfNotNull(
    System.getenv("PATH"),
    "/opt/homebrew/opt/rustup/bin",
    "${System.getProperty("user.home")}/.cargo/bin",
).joinToString(File.pathSeparator)

// Exec looks the executable up on Gradle's own PATH, so resolve cargo to an absolute path first.
val cargoBin = rustPath.split(File.pathSeparator).map { File(it, "cargo") }.firstOrNull { it.canExecute() }?.absolutePath ?: "cargo"

fun Exec.cargo(vararg args: String) {
    workingDir = crateDir
    environment("PATH", rustPath)
    environment("CARGO_TARGET_DIR", cargoTarget.get().asFile.absolutePath)
    environment("ANDROID_NDK_HOME", "$sdkDir/ndk/$ndkVersion")
    commandLine(cargoBin, *args)
}
val crateInputs = fileTree(crateDir) { include("src/**", "Cargo.toml", "Cargo.lock", "uniffi-bindgen.rs") }

// Host build: loaded by the JVM unit tests and read by the Kotlin binding generator.
val yrsHostLib = tasks.register<Exec>("yrsHostLib") {
    inputs.files(crateInputs)
    outputs.dir(cargoTarget.map { it.dir("release") })
    cargo("build", "--locked", "--release", "--lib")
}
val yrsAndroidLibs = tasks.register<Exec>("yrsAndroidLibs") {
    val out = layout.buildDirectory.dir("yrs/jniLibs")
    inputs.files(crateInputs)
    outputs.dir(out)
    cargo("ndk", "-t", "arm64-v8a", "-t", "x86_64", "-o", out.get().asFile.absolutePath, "build", "--locked", "--release", "--lib")
}
abstract class YrsKotlin : DefaultTask() {
    @get:InputDirectory abstract val hostLibDir: DirectoryProperty
    @get:OutputDirectory abstract val out: DirectoryProperty
    @get:Inject abstract val exec: ExecOperations
}
val yrsKotlin = tasks.register<YrsKotlin>("yrsKotlin") {
    dependsOn(yrsHostLib)
    hostLibDir.set(cargoTarget.map { it.dir("release") })
    out.set(layout.buildDirectory.dir("generated/yrs/kotlin"))
    val crate = crateDir
    val cargoPath = cargoBin
    val path = rustPath
    val target = cargoTarget.get().asFile.absolutePath
    doLast {
        val ext = if (System.getProperty("os.name").startsWith("Mac")) "dylib" else "so"
        exec.exec {
            workingDir = crate
            environment("PATH", path)
            environment("CARGO_TARGET_DIR", target)
            commandLine(cargoPath, "run", "-q", "--locked", "--release", "--bin", "uniffi-bindgen", "generate",
                "--library", "${hostLibDir.get().asFile}/libyrs_bridge.$ext", "--language", "kotlin",
                "--no-format", "--out-dir", out.get().asFile.absolutePath)
        }
    }
}
androidComponents {
    onVariants {
        it.sources.kotlin?.addGeneratedSourceDirectory(yrsKotlin, YrsKotlin::out)
        it.sources.jniLibs?.addStaticSourceDirectory(layout.buildDirectory.dir("yrs/jniLibs").get().asFile.path)
    }
}
tasks.configureEach { if (name.startsWith("merge") && name.endsWith("JniLibFolders")) dependsOn(yrsAndroidLibs) }
tasks.withType<Test>().configureEach {
    dependsOn(yrsHostLib)
    systemProperty("jna.library.path", cargoTarget.get().dir("release").asFile.absolutePath)
}

room3 { schemaDirectory("$projectDir/schemas") }
ksp { arg("room.generateKotlin", "true") }

dependencies {
    api(libs.kotlinx.coroutines.android)
    api(libs.kotlinx.serialization.json)
    api(libs.room3.runtime)
    implementation(libs.androidx.sqlite.bundled)
    ksp(libs.room3.compiler)
    implementation(libs.jna) { artifact { type = "aar" } } // Android: bundles libjnidispatch for the UniFFI bindings
    implementation(libs.okhttp)
    implementation(libs.okhttp.sse)
    implementation(libs.retrofit2)
    implementation(libs.retrofit2.kotlinx.serialization.converter)

    testImplementation(libs.jna) // the plain jar carries the desktop libjnidispatch for JVM tests
    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.okhttp.mockwebserver)
}
