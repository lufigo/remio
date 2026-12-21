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
    defaultConfig { minSdk = 31; consumerProguardFiles("consumer-rules.pro") }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

// --- Rust crates at the repo root, built here; no binaries live in the repo. ---
// yrs-bridge (D-064, D-076): Yjs for notes. cal-core (D-098): recurrence, time zones and iCalendar for the calendar.
// Needs Rust (cargo, rustup targets aarch64-linux-android and x86_64-linux-android), cargo-ndk and the NDK.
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

abstract class UniffiKotlin : DefaultTask() {
    @get:InputDirectory abstract val hostLibDir: DirectoryProperty
    @get:OutputDirectory abstract val out: DirectoryProperty
    @get:Inject abstract val exec: ExecOperations
}

/** The tasks of one UniFFI crate: host library (JVM tests, binding generator), Android libraries, Kotlin bindings. */
class RustCrate(val hostLib: TaskProvider<Exec>, val androidLibs: TaskProvider<Exec>, val kotlin: TaskProvider<UniffiKotlin>,
    val jniLibs: Provider<Directory>, val hostLibDir: Provider<Directory>)

fun rustCrate(name: String, dirName: String, lib: String, features: List<String>, bindgenFeatures: List<String>): RustCrate {
    val crateDir = rootProject.file("../$dirName")
    val cargoTarget = layout.buildDirectory.dir("$name/target")
    val jniOut = layout.buildDirectory.dir("$name/jniLibs")
    fun Exec.cargo(vararg args: String) {
        workingDir = crateDir
        environment("PATH", rustPath)
        environment("CARGO_TARGET_DIR", cargoTarget.get().asFile.absolutePath)
        environment("ANDROID_NDK_HOME", "$sdkDir/ndk/$ndkVersion")
        commandLine(cargoBin, *args)
    }
    val crateInputs = fileTree(crateDir) { include("src/**", "Cargo.toml", "Cargo.lock", "uniffi-bindgen.rs") }
    val hostLib = tasks.register<Exec>("${name}HostLib") {
        inputs.files(crateInputs)
        outputs.dir(cargoTarget.map { it.dir("release") })
        cargo("build", "--locked", "--release", "--lib", *features.toTypedArray())
    }
    val androidLibs = tasks.register<Exec>("${name}AndroidLibs") {
        inputs.files(crateInputs)
        outputs.dir(jniOut)
        cargo("ndk", "-t", "arm64-v8a", "-t", "x86_64", "-o", jniOut.get().asFile.absolutePath,
            "build", "--locked", "--release", "--lib", *features.toTypedArray())
    }
    val kotlin = tasks.register<UniffiKotlin>("${name}Kotlin") {
        dependsOn(hostLib)
        hostLibDir.set(cargoTarget.map { it.dir("release") })
        out.set(layout.buildDirectory.dir("generated/$name/kotlin"))
        val crate = crateDir
        val cargoPath = cargoBin
        val path = rustPath
        // the generator builds with its own features: in the host library's target dir it would overwrite that
        // library, so every later build (the signed release step too) would run the Rust tasks again
        val target = layout.buildDirectory.dir("$name/bindgen-target").get().asFile.absolutePath
        doLast {
            val ext = if (System.getProperty("os.name").startsWith("Mac")) "dylib" else "so"
            exec.exec {
                workingDir = crate
                environment("PATH", path)
                environment("CARGO_TARGET_DIR", target)
                commandLine(listOf(cargoPath, "run", "-q", "--locked", "--release") + bindgenFeatures + listOf("--bin", "uniffi-bindgen", "generate",
                    "--library", "${hostLibDir.get().asFile}/lib$lib.$ext", "--language", "kotlin",
                    "--no-format", "--out-dir", out.get().asFile.absolutePath))
            }
        }
    }
    return RustCrate(hostLib, androidLibs, kotlin, jniOut, cargoTarget.map { it.dir("release") })
}

val rustCrates = listOf(
    rustCrate("yrs", "yrs-bridge", "yrs_bridge", emptyList(), emptyList()),
    rustCrate("calcore", "cal-core", "cal_core", listOf("--features", "uniffi"), listOf("--features", "bindgen")),
)
androidComponents {
    onVariants { v ->
        rustCrates.forEach { c ->
            v.sources.kotlin?.addGeneratedSourceDirectory(c.kotlin, UniffiKotlin::out)
            v.sources.jniLibs?.addStaticSourceDirectory(c.jniLibs.get().asFile.path)
        }
    }
}
tasks.configureEach {
    if (name.startsWith("merge") && name.endsWith("JniLibFolders")) rustCrates.forEach { dependsOn(it.androidLibs) }
}
tasks.withType<Test>().configureEach {
    rustCrates.forEach { dependsOn(it.hostLib) }
    systemProperty("jna.library.path", rustCrates.joinToString(File.pathSeparator) { it.hostLibDir.get().asFile.absolutePath })
    systemProperty("calcore.vectors", rootProject.file("../cal-core/tests/vectors").absolutePath) // shared with the web and Apple
    systemProperty("sync.vectors", rootProject.file("../vectors/sync.json").absolutePath) // shared with the server and Apple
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
