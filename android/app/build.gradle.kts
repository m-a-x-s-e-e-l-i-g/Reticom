import java.io.File
import java.security.MessageDigest
import java.net.URI
import java.nio.file.Files
import java.nio.file.StandardCopyOption

plugins {
    id("com.android.application")
    id("com.chaquo.python")
}

// Use only the MIT-licensed native engine from the pinned Maven Central AAR.
// Our tiny Java JNI adapter avoids pulling its Kotlin/UI/model stack into Reticom.
val valhallaNative by configurations.creating { isTransitive = false }
val unpackValhalla by tasks.registering(Sync::class) {
    from({ zipTree(valhallaNative.singleFile) }) { include("jni/arm64-v8a/*.so") }
    into(layout.buildDirectory.dir("generated/valhalla"))
}
tasks.named("preBuild") { dependsOn(unpackValhalla) }

// Build-time download only: recognition works offline after installation.
val whisperAssets = layout.buildDirectory.dir("generated/whisperSmallAssets")
val whisperModelCache = layout.buildDirectory.file("whisper-models/ggml-small-q5_1.bin")
val prepareWhisperModel by tasks.registering {
    val model = whisperAssets.map { it.file("whisper/ggml-small-q5_1.bin") }
    outputs.file(model)
    doLast {
        val output = model.get().asFile
        val expected = "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb"
        fun digest(file: File): String {
            val hash = MessageDigest.getInstance("SHA-256")
            file.inputStream().use { stream ->
                val buffer = ByteArray(65536)
                while (true) { val count = stream.read(buffer); if (count < 0) break; hash.update(buffer, 0, count) }
            }
            return hash.digest().joinToString("") { "%02x".format(it) }
        }
        if (!output.isFile || digest(output) != expected) {
            val cached = whisperModelCache.get().asFile
            if (!cached.isFile || digest(cached) != expected) {
                cached.parentFile.mkdirs()
                val staging = File(cached.parentFile, "model.download")
                val connection = URI("https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-small-q5_1.bin").toURL().openConnection().apply {
                    connectTimeout = 30_000
                    readTimeout = 30_000
                }
                connection.getInputStream().use { input -> staging.outputStream().use { input.copyTo(it) } }
                check(digest(staging) == expected) { "Whisper model checksum mismatch" }
                Files.move(staging.toPath(), cached.toPath(), StandardCopyOption.REPLACE_EXISTING)
            }
            output.parentFile.mkdirs()
            cached.copyTo(output, overwrite = true)
        }
    }
}
tasks.named("preBuild") { dependsOn(prepareWhisperModel) }

val reticomTransportHost = providers.gradleProperty("reticomTransportHost").orNull?.trim().orEmpty()
val reticomTransportPort = providers.gradleProperty("reticomTransportPort").orNull?.toIntOrNull() ?: 4242
val reticomVersionName = providers.gradleProperty("reticomVersionName").orNull?.trim().orEmpty().ifBlank { "0.1.0" }
val reticomVersionCode = providers.gradleProperty("reticomVersionCode").orNull?.toIntOrNull() ?: 1

require(reticomVersionName.matches(Regex("^[0-9]+\\.[0-9]+\\.[0-9]+(?:[-+][0-9A-Za-z.-]+)?$"))) {
    "reticomVersionName must be a semantic version without a leading v"
}
require(reticomVersionCode in 1..2_100_000_000) {
    "reticomVersionCode must be between 1 and 2100000000"
}

android {
    namespace = "com.retium.field"
    compileSdk = 35
    ndkVersion = "27.0.12077973"
    externalNativeBuild { cmake { path = file("src/main/cpp/CMakeLists.txt"); version = "3.22.1" } }
    sourceSets.getByName("main").assets.srcDir(whisperAssets)
    androidResources { noCompress += "bin" }

    defaultConfig {
        applicationId = "com.retium.field"
        minSdk = 26
        targetSdk = 35
        versionCode = reticomVersionCode
        versionName = reticomVersionName
        buildConfigField("String", "RETICOM_TRANSPORT_HOST", "\"${reticomTransportHost.replace("\\", "\\\\").replace("\"", "\\\"")}\"")
        buildConfigField("int", "RETICOM_TRANSPORT_PORT", reticomTransportPort.toString())

        externalNativeBuild { cmake { arguments += "-DCMAKE_BUILD_TYPE=Release" } }
        ndk {
            abiFilters += listOf("arm64-v8a")
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        buildConfig = true
    }
    sourceSets.getByName("main").jniLibs.srcDir(layout.buildDirectory.dir("generated/valhalla/jni"))
}

chaquopy {
    defaultConfig {
        version = "3.11"
        System.getenv("RETIUM_BUILD_PYTHON")?.let { buildPython(it) }
        pip {
            install("rns==1.5.2")
            install("lxmf==1.1.1")
            install("cryptography==42.0.8")
            install("pyserial==3.5")
            install("fastapi==0.99.1")
            install("pydantic==1.10.13")
            install("uvicorn==0.23.2")
            install("wsproto==1.2.0")
            install("websockets==15.0.1")
            install("qrcode==8.2")
            // Latest Chaquopy cp311 Android wheel (arm64-v8a and x86_64).
            // Desktop's Pillow pin has no cp311 Android wheel in this index.
            // https://chaquo.com/pypi-13.1/pillow/
            install("Pillow==11.0.0")
        }
        pyc {
            src = true
            pip = true
        }
        extractPackages("retium")
    }
    sourceSets {
        getByName("main") {
            srcDir("../../src")
            srcDir("src/main/python")
        }
    }
}

dependencies {
    valhallaNative("io.github.rallista:valhalla-mobile:0.6.3@aar")
    implementation("com.google.android.gms:play-services-code-scanner:16.1.0")
}
