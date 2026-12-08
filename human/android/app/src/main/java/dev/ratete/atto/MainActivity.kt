package dev.ratete.atto

import android.Manifest
import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.ActivityInfo
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.util.Log
import android.view.HapticFeedbackConstants
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.FileProvider
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import java.io.File
import java.net.URLDecoder
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import org.json.JSONObject

/**
 * 場の画面をWebViewでそのまま開くだけの殻。画面はWeb側が持つ。
 * 所有者のアクセスキーはAPKに埋め込み、起動のたびにログイン状態のCookieとして置くので、アプリにはログインの操作がない。
 */
class MainActivity : ComponentActivity() {
    private lateinit var web: WebView
    private lateinit var root: FrameLayout
    private class Fullscreen(val view: View, val callback: WebChromeClient.CustomViewCallback, val orientation: Int)
    private var fullscreen: Fullscreen? = null
    private var pendingFiles: ValueCallback<Array<Uri>>? = null
    /** 最後に測った余白をページへ渡す式。ページを読み直すと消えるため、読み終えるたびに渡し直す。 */
    private var insetsScript: String? = null
    private val origin = Uri.parse(BuildConfig.APP_URL)

    private val pickFiles = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        deliver(WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data))
    }
    private val pickMedia = registerForActivityResult(ActivityResultContracts.PickMultipleVisualMedia()) { uris ->
        deliver(uris.toTypedArray().takeIf { it.isNotEmpty() })
    }
    /** 通知の許可を求めた結果は使わない。断られたら通知が出ないだけで、OSの設定からいつでも変えられる。 */
    private val askNotifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) {}
    private var pendingAudioPermission: PermissionRequest? = null
    private val askMicrophone = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val req = pendingAudioPermission ?: return@registerForActivityResult
        pendingAudioPermission = null
        if (granted) req.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) else req.deny()
    }
    private var photoUri: Uri? = null
    private val takePhoto = registerForActivityResult(ActivityResultContracts.TakePicture()) { saved ->
        deliver(photoUri?.takeIf { saved }?.let { arrayOf(it) })
        photoUri = null
    }

    /** 選ばなかったときもnullを返す。返さないとWebViewは次の選択を開かない。 */
    private fun deliver(uris: Array<Uri>?) {
        pendingFiles?.onReceiveValue(uris)
        pendingFiles = null
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // システムバーは画面の地と同じ色にし、アイコンは暗い地に合わせて明るくする。色は画面の色の定義からGradleが作る。
        val background = getColor(R.color.app_background)
        val bars = SystemBarStyle.dark(background)
        enableEdgeToEdge(statusBarStyle = bars, navigationBarStyle = bars)

        web = WebView(this).apply {
            setBackgroundColor(background)
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            // 端末の文字の大きさで画面の寸法が崩れないようにする。
            settings.textZoom = 100
            webViewClient = AppClient()
            webChromeClient = ChromeClient()
            // 画面の保存のボタンは、添付を attachment の指定で返すURLへ移る。WebViewは自分では保存しないので、端末の保存の仕組みに渡す。
            setDownloadListener { url, userAgent, disposition, mime, _ -> download(url, userAgent, disposition, mime) }
        }
        // 画面は送信・コピー・選択の切り替えのときに、この窓口で指への反応を求める（human/web/src/client/haptics.ts）。
        web.addJavascriptInterface(Haptics(), "AttoHaptics")
        // 画面は起動してキーが通るたびに、この窓口で発言の通知の登録を求める（human/web/src/client/push.ts）。
        web.addJavascriptInterface(PushBridge(), "AttoPush")
        web.addJavascriptInterface(AppBridge(), "AttoApp")
        Push.createChannel(this)
        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            // サーバーはCookieを発行せず、この名前のCookieから所有者のキーを読む。Max-Age は400日で、ブラウザが受け付ける最長である。
            setCookie(BuildConfig.APP_URL, "atto_session=${BuildConfig.ACCESS_KEY}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=34560000")
            flush()
        }

        // 画面は端から端まで描き、システムバーとキーボードの分はページのCSSの --inset-* で避ける。
        // キーボードの分をWebViewにも渡すと、WebViewが見える領域を縮めて二重に避けるため、WebViewには渡さない。
        ViewCompat.setOnApplyWindowInsetsListener(web) { view, insets ->
            pushInsets(
                insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()),
                insets.getInsets(WindowInsetsCompat.Type.ime()).bottom,
            )
            val withoutKeyboard = WindowInsetsCompat.Builder(insets)
                .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                .build()
            ViewCompat.onApplyWindowInsets(view, withoutKeyboard)
        }
        root = FrameLayout(this).apply { addView(web) }
        setContentView(root)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            // ページがサイドバーや設定などを重ねていれば、まずそれを閉じさせる。閉じるものが無ければ前の画面へ戻る。
            override fun handleOnBackPressed() {
                if (fullscreen != null) return exitFullscreen()
                web.evaluateJavascript("window.attoBack?.() === true") { handled ->
                    if (handled == "true") return@evaluateJavascript
                    if (web.canGoBack()) web.goBack() else finish()
                }
            }
        })

        // 通知から開かれたときは、その発言から始める。
        val start = Push.threadHash(intent?.data)
        if (start != null) web.loadUrl("${BuildConfig.APP_URL}/$start")
        else if (savedInstanceState == null || web.restoreState(savedInstanceState) == null) web.loadUrl(BuildConfig.APP_URL)
    }

    /** 開いている間に通知を押されたら、読み込み直さずに画面の遷移でその発言へ移る。 */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        val hash = Push.threadHash(intent.data) ?: return
        web.evaluateJavascript("window.attoOpen(${JSONObject.quote(hash)})", null)
    }

    override fun onResume() {
        super.onResume()
        if (fullscreen != null) hideSystemBars(true)
        ViewCompat.requestApplyInsets(web)
        Push.foreground = true
    }

    /** 余白はAndroidの画素で届くので、ページのCSSの px（dp）に直して渡す。 */
    private fun pushInsets(bars: Insets, ime: Int) {
        val density = resources.displayMetrics.density
        val values = mapOf("top" to bars.top, "bottom" to bars.bottom, "left" to bars.left, "right" to bars.right, "ime" to ime)
        val script = values.entries.joinToString("", prefix = "(function(s){", postfix = "})(document.documentElement.style)") { (name, px) ->
            "s.setProperty('--inset-$name','${px / density}px');"
        }
        insetsScript = script
        web.evaluateJavascript(script, null)
    }

    /**
     * 添付を「ダウンロード」フォルダへ保存する。DownloadManagerはWebViewとは別に取りに行くので、ログイン状態のCookieを付けて渡す。
     * 「ダウンロード」フォルダへの保存は、Android 10以降は許可なしでできる。
     */
    private fun download(url: String, userAgent: String, disposition: String, mime: String) {
        val name = fileNameOf(disposition) ?: URLUtil.guessFileName(url, disposition, mime)
        val request = DownloadManager.Request(Uri.parse(url))
            .addRequestHeader("User-Agent", userAgent)
            .setMimeType(mime)
            .setTitle(name)
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
            .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
        CookieManager.getInstance().getCookie(url)?.let { request.addRequestHeader("Cookie", it) }
        getSystemService(DownloadManager::class.java).enqueue(request)
        Toast.makeText(this, "${name}を保存しています", Toast.LENGTH_SHORT).show()
    }

    /** URLUtil.guessFileName は版によって filename* を読まず、日本語の名前が崩れるので、サーバーが付ける filename* を先に読む。 */
    private fun fileNameOf(disposition: String): String? {
        val encoded = Regex("""filename\*=UTF-8''([^;]+)""", RegexOption.IGNORE_CASE).find(disposition)?.groupValues?.get(1) ?: return null
        return URLDecoder.decode(encoded.trim(), "UTF-8").replace('/', '_').ifBlank { null }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    // ログイン状態のCookieを、アプリが止められる前に保存へ書き出す。
    override fun onPause() {
        super.onPause()
        Push.foreground = false
        CookieManager.getInstance().flush()
    }

    override fun onDestroy() {
        exitFullscreen()
        web.destroy()
        super.onDestroy()
    }

    private inner class AppClient : WebViewClient() {
        override fun onPageFinished(view: WebView, url: String) {
            insetsScript?.let { view.evaluateJavascript(it, null) }
        }

        // 場の中の移動はWebViewで、外へのリンクはブラウザなど他のアプリで開く。
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val url = request.url
            if (url.scheme == origin.scheme && url.host == origin.host && url.port == origin.port) return false
            try {
                startActivity(Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE))
            } catch (e: ActivityNotFoundException) {
                Log.w(TAG, "No app can open $url", e)
            }
            return true
        }
    }

    /**
     * 画面の添付のボタンは、accept と capture で開く先を伝える。撮影を求められたらカメラを、写真と動画だけなら写真の選択を、
     * それ以外は端末のファイルの選択を開く。WebViewの createIntent は capture を見ずにファイルの選択を開くので、ここで開き分ける。
     */
    private fun hideSystemBars(hide: Boolean) {
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        if (hide) {
            controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            controller.hide(WindowInsetsCompat.Type.systemBars())
        } else controller.show(WindowInsetsCompat.Type.systemBars())
    }

    private fun enterFullscreen(view: View, callback: WebChromeClient.CustomViewCallback) {
        if (fullscreen != null) {
            callback.onCustomViewHidden()
            return
        }
        fullscreen = Fullscreen(view, callback, requestedOrientation)
        view.setBackgroundColor(Color.BLACK)
        view.keepScreenOn = true
        root.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        hideSystemBars(true)
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR
    }

    private fun exitFullscreen() {
        val current = fullscreen ?: return
        fullscreen = null
        root.removeView(current.view)
        hideSystemBars(false)
        requestedOrientation = current.orientation
        current.callback.onCustomViewHidden()
        ViewCompat.requestApplyInsets(web)
    }

    private inner class ChromeClient : WebChromeClient() {
        override fun onShowCustomView(view: View, callback: CustomViewCallback) = enterFullscreen(view, callback)

        override fun onHideCustomView() = exitFullscreen()

        /** Web画面の音声入力からマイクを求められたとき、この場のオリジンに限り端末の許可を取って渡す。 */
        override fun onPermissionRequest(request: PermissionRequest) {
            val reqOrigin = request.origin
            val sameOrigin = reqOrigin.scheme == origin.scheme && reqOrigin.host == origin.host && reqOrigin.port == origin.port
            if (!sameOrigin || !request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) {
                request.deny()
                return
            }
            pendingAudioPermission?.deny()
            pendingAudioPermission = request
            runOnUiThread { askMicrophone.launch(Manifest.permission.RECORD_AUDIO) }
        }

        /**
         * 動画に表紙の画像が無いと、WebViewは最初の場面の代わりに既定の灰色の再生アイコンを重ねる。
         * 透明な画像を返し、読み込んだ最初の場面をそのまま見せる。
         */
        override fun getDefaultVideoPoster(): Bitmap = Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888)

        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            pendingFiles?.onReceiveValue(null)
            pendingFiles = callback
            val types = params.acceptTypes.flatMap { it.split(',') }.map { it.trim() }.filter { it.isNotEmpty() }
            val media = types.isNotEmpty() && types.all { it.startsWith("image/") || it.startsWith("video/") }
            return try {
                when {
                    params.isCaptureEnabled && types.isNotEmpty() && types.all { it.startsWith("image/") } -> takePhoto.launch(newPhotoUri().also { photoUri = it })
                    media -> {
                        val kind = if (types.all { it.startsWith("image/") }) ActivityResultContracts.PickVisualMedia.ImageOnly else ActivityResultContracts.PickVisualMedia.ImageAndVideo
                        pickMedia.launch(PickVisualMediaRequest(kind))
                    }
                    else -> pickFiles.launch(params.createIntent())
                }
                true
            } catch (e: ActivityNotFoundException) {
                Log.w(TAG, "No app can pick files for $types", e)
                pendingFiles = null
                false
            }
        }
    }

    /** 撮った写真を置く先。送ったら要らないので、端末が消してよいキャッシュに置く。名前は添付の名前としてそのまま画面に出る。 */
    private fun newPhotoUri(): Uri {
        val dir = File(cacheDir, "camera").apply { mkdirs() }
        val name = "IMG_${SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())}.jpg"
        return FileProvider.getUriForFile(this, "${packageName}.files", File(dir, name))
    }

    /**
     * 画面から呼ぶ、指への反応の窓口。震え方は端末に任せ、端末の設定で切っていれば震えない。振動の許可は要らない。
     * 窓口は添付のHTMLを開く枠の中からも見えるが、できるのは端末を短く震わせることだけである。
     */
    private inner class Haptics {
        @JavascriptInterface
        fun perform(kind: String) {
            val feedback = when (kind) {
                "tick" -> HapticFeedbackConstants.CLOCK_TICK
                // 成功と失敗の震え方はAndroid 11からで、それより前は押したときの震え方で代える。
                "confirm" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.CONTEXT_CLICK
                "reject" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) HapticFeedbackConstants.REJECT else HapticFeedbackConstants.LONG_PRESS
                else -> return
            }
            // 画面からの呼び出しは別のスレッドで届くので、画面のスレッドへ渡す。
            web.post { web.performHapticFeedback(feedback) }
        }
    }

    /**
     * 画面から呼ぶ、発言の通知の登録の窓口。端末の登録トークンを場へ届け、通知の許可がまだなら求める。
     * 窓口は添付のHTMLを開く枠の中からも見えるが、できるのは同じ登録をもう一度送らせることだけで、引数も受け取らない。
     */
    private inner class PushBridge {
        @JavascriptInterface
        fun register() {
            Push.register(this@MainActivity)
            if (!Push.allowed(this@MainActivity)) runOnUiThread { askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS) }
        }
    }

    private inner class AppBridge {
        @JavascriptInterface
        fun exit() {
            runOnUiThread { finish() }
        }
    }

    private companion object {
        const val TAG = "atto"
    }
}
