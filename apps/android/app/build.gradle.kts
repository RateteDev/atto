import groovy.json.JsonOutput
import groovy.json.JsonSlurper
import java.net.URI

plugins {
    id("com.android.application")
    kotlin("android")
}

// 持ち主ごとに違う値は、リポジトリに置かず環境変数で受ける。欠けていればビルドを止める。
fun required(name: String): String = providers.environmentVariable(name).orNull?.takeIf { it.isNotBlank() } ?: error("Set $name (see AGENTS.md)")

// 開く場のURL。サーバーの前に置いた仕組みが受ける公開のURLで、APKに埋め込む。
val appUrl = required("ITOGUCHI_URL").trimEnd('/')
    .also { url -> URI(url).let { require(it.scheme == "https" && !it.host.isNullOrBlank() && it.path.isNullOrEmpty()) { "ITOGUCHI_URL must be an https origin without a path" } } }

// 所有者のアクセスキー。ファイルの置き場を受け、APKに埋め込んでアプリが自分でログインする。APKは配らず、持ち主だけが入れる前提である。
val accessKey = file(required("ITOGUCHI_ACCESS_KEY_FILE")).readText().trim().also { require(it.isNotEmpty()) { "ITOGUCHI_ACCESS_KEY_FILE is empty" } }

// 通知を受け取るためのFirebaseの設定。google-services.json はリポジトリに入れず、置き場を環境変数で渡す。
// アプリのパッケージ名はこのファイルから読む。Androidのアプリが複数あるときだけ、ITOGUCHI_ANDROID_PACKAGE で選ぶ。
// Googleのプラグインが同じファイルから作る文字列の資源をここで作り、FirebaseはアプリのFirebaseInitProviderがそれを読んで始まる。
val googleServices = JsonSlurper().parse(file(required("ITOGUCHI_GOOGLE_SERVICES_JSON"))) as Map<*, *>
val clients = (googleServices["client"] as List<*>).map { it as Map<*, *> }
fun packageOf(client: Map<*, *>) = ((client["client_info"] as Map<*, *>)["android_client_info"] as Map<*, *>)["package_name"] as String
val androidPackage = providers.environmentVariable("ITOGUCHI_ANDROID_PACKAGE").orNull?.takeIf { it.isNotBlank() }
    ?: clients.map(::packageOf).singleOrNull()
    ?: error("google-services.json has ${clients.size} Android apps; set ITOGUCHI_ANDROID_PACKAGE to pick one")
val firebase = run {
    val project = googleServices["project_info"] as Map<*, *>
    val client = clients.find { packageOf(it) == androidPackage } ?: error("google-services.json has no Android app for $androidPackage")
    mapOf(
        "google_app_id" to (client["client_info"] as Map<*, *>)["mobilesdk_app_id"] as String,
        "google_api_key" to ((client["api_key"] as List<*>).first() as Map<*, *>)["current_key"] as String,
        "gcm_defaultSenderId" to project["project_number"] as String,
        "project_id" to project["project_id"] as String,
    )
}

// 画面の地の色。正本は画面の色の定義（apps/web/src/styles/tokens.css の --color-background）で、WebViewが描くまでの地とシステムバーに使う。
val backgroundColor = Regex("""--color-background:\s*(#[0-9a-fA-F]{6})\s*;""")
    .find(providers.fileContents(rootProject.layout.projectDirectory.file("../web/src/styles/tokens.css")).asText.get())
    ?.groupValues?.get(1)
    ?: error("--color-background in apps/web/src/styles/tokens.css must be a #rrggbb color")

android {
    namespace = "dev.ratete.itoguchi"
    compileSdk = 36

    defaultConfig {
        applicationId = androidPackage
        minSdk = 29
        targetSdk = 36
        versionCode = 2
        versionName = "0.2.0"
        buildConfigField("String", "APP_URL", JsonOutput.toJson(appUrl))
        buildConfigField("String", "ACCESS_KEY", JsonOutput.toJson(accessKey))
        resValue("color", "app_background", backgroundColor)
        firebase.forEach { (name, value) -> resValue("string", name, value) }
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
    // アプリのコードはFragmentを使わない。firebase-messagingが引くplay-servicesが2019年版のfragment 1.1.0を要求し、そのままだと実行時が古い版に下がるため、下限だけを引き上げる。
    constraints {
        implementation("androidx.fragment:fragment:1.8.9") { because("activity 1.11 does not work with fragment 1.1.0 pulled in by play-services") }
    }
    implementation("com.google.firebase:firebase-messaging:26.0.0")
    implementation("androidx.activity:activity-ktx:1.11.0")
    implementation("androidx.core:core-ktx:1.17.0")
    implementation("androidx.webkit:webkit:1.14.0")
}
