import groovy.json.JsonOutput
import groovy.json.JsonSlurper
import java.net.URI

plugins {
    id("com.android.application")
    kotlin("android")
}

// アプリのパッケージ名。Workerが配る assetlinks.json と共有する正本から読む。パスキーは、この名前と署名の組にだけ使わせる。
val androidPackage = (JsonSlurper().parseText(providers.fileContents(rootProject.layout.projectDirectory.file("../shared/android-app.json")).asText.get()) as Map<*, *>)["packageName"] as String

// 開く場のURL。試作のURLをリポジトリに置かないため、ビルドの時に環境変数で渡し、APKに埋め込む。
val threadsUrl = providers.environmentVariable("THREADS_URL").orNull?.let { raw ->
    val url = URI(raw)
    require(url.scheme == "https" && !url.host.isNullOrBlank() && url.path.orEmpty().let { it.isEmpty() || it == "/" } && url.query == null) {
        "THREADS_URL must be an HTTPS origin such as https://threads.example.workers.dev"
    }
    "https://${url.host}${if (url.port == -1) "" else ":${url.port}"}"
}
if (threadsUrl == null && gradle.startParameter.taskNames.any { it.contains("assemble", ignoreCase = true) || it.contains("install", ignoreCase = true) }) {
    throw GradleException("Set THREADS_URL to the HTTPS origin of the Worker to build the app")
}

android {
    namespace = "dev.ratete.threads"
    compileSdk = 36

    defaultConfig {
        applicationId = androidPackage
        minSdk = 29
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
        buildConfigField("String", "THREADS_URL", JsonOutput.toJson(threadsUrl.orEmpty()))
    }

    buildFeatures { buildConfig = true }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin {
    compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) }
}

dependencies {
    implementation("androidx.activity:activity-ktx:1.11.0")
    implementation("androidx.core:core-ktx:1.17.0")
    implementation("androidx.webkit:webkit:1.14.0")
}
