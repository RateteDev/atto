import groovy.json.JsonOutput
import groovy.json.JsonParserType
import groovy.json.JsonSlurper
import java.net.URI

plugins {
    id("com.android.application")
    kotlin("android")
}

// アプリのパッケージ名。Workerが配る assetlinks.json と共有する正本から読む。パスキーは、この名前と署名の組にだけ使わせる。
val androidPackage = (JsonSlurper().parseText(providers.fileContents(rootProject.layout.projectDirectory.file("../shared/android-app.json")).asText.get()) as Map<*, *>)["packageName"] as String

// 開く場のURL。正本はWorkerのカスタムドメイン（wrangler.jsonc の routes）で、ここで読んでAPKに埋め込む。
// wrangler.jsonc はコメントを含みうるため、コメントを読み飛ばす LAX で読む。
val appUrl = (JsonSlurper().setType(JsonParserType.LAX).parseText(providers.fileContents(rootProject.layout.projectDirectory.file("../wrangler.jsonc")).asText.get()) as Map<*, *>)
    .let { config -> ((config["routes"] as List<*>).first() as Map<*, *>)["pattern"] as String }
    .let { host -> URI("https://$host").let { require(!it.host.isNullOrBlank() && it.path.isNullOrEmpty()) { "routes[0].pattern in wrangler.jsonc must be a bare host" }; "https://${it.host}" } }

// 画面の地の色。正本は画面の色の定義（ui/styles/tokens.css の --color-background）で、WebViewが描くまでの地とシステムバーに使う。
val backgroundColor = Regex("""--color-background:\s*(#[0-9a-fA-F]{6})\s*;""")
    .find(providers.fileContents(rootProject.layout.projectDirectory.file("../ui/styles/tokens.css")).asText.get())
    ?.groupValues?.get(1)
    ?: error("--color-background in ui/styles/tokens.css must be a #rrggbb color")

android {
    namespace = "dev.ratete.itoguchi"
    compileSdk = 36

    defaultConfig {
        applicationId = androidPackage
        minSdk = 29
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
        buildConfigField("String", "APP_URL", JsonOutput.toJson(appUrl))
        resValue("color", "app_background", backgroundColor)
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
