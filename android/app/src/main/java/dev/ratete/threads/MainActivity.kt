package dev.ratete.threads

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.util.Log
import android.webkit.CookieManager
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature

/**
 * 場の画面をWebViewでそのまま開くだけの殻。画面・ログイン状態・パスキーはWeb側が持ち、ここは持たない。
 * WebViewのWebAuthnをアプリとして有効にし、Workerが配る assetlinks.json がこのアプリにそのドメインのパスキーを使わせる。
 */
class MainActivity : ComponentActivity() {
    private lateinit var web: WebView
    private var pendingFiles: ValueCallback<Array<Uri>>? = null
    private val origin = Uri.parse(BuildConfig.THREADS_URL)

    private val pickFiles = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        pendingFiles?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data))
        pendingFiles = null
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        check(BuildConfig.THREADS_URL.isNotEmpty()) { "THREADS_URL was not embedded at build time" }
        enableEdgeToEdge()

        web = WebView(this).apply {
            setBackgroundColor(Color.BLACK)
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            // 画面はこの印でアプリだと知り、パスキーのログインを出す。
            settings.userAgentString = "${settings.userAgentString} ThreadsAndroid"
            webViewClient = ThreadsClient()
            webChromeClient = FilePicker()
        }
        enableWebAuthentication(web)
        CookieManager.getInstance().setAcceptCookie(true)

        // 端から端まで描くので、システムバーとキーボードの分だけ内側に寄せる。
        val frame = FrameLayout(this).apply { addView(web) }
        ViewCompat.setOnApplyWindowInsetsListener(frame) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime() or WindowInsetsCompat.Type.displayCutout())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
        setContentView(frame)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (web.canGoBack()) web.goBack() else finish()
            }
        })

        if (savedInstanceState == null || web.restoreState(savedInstanceState) == null) web.loadUrl(BuildConfig.THREADS_URL)
    }

    private fun enableWebAuthentication(view: WebView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_AUTHENTICATION)) {
            Log.w(TAG, "This WebView does not support WebAuthn; passkey login will fail")
            return
        }
        WebSettingsCompat.setWebAuthenticationSupport(view.settings, WebSettingsCompat.WEB_AUTHENTICATION_SUPPORT_FOR_APP)
        // WebViewは対応を外すことがあるため、実際に有効になったかを記録して確かめられるようにする。
        Log.i(TAG, "WebAuthn support: ${WebSettingsCompat.getWebAuthenticationSupport(view.settings)}")
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    // ログイン状態のCookieを、アプリが止められる前に保存へ書き出す。
    override fun onPause() {
        super.onPause()
        CookieManager.getInstance().flush()
    }

    override fun onDestroy() {
        web.destroy()
        super.onDestroy()
    }

    private inner class ThreadsClient : WebViewClient() {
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

    private inner class FilePicker : WebChromeClient() {
        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            pendingFiles?.onReceiveValue(null)
            pendingFiles = callback
            return try {
                pickFiles.launch(params.createIntent())
                true
            } catch (e: ActivityNotFoundException) {
                pendingFiles = null
                false
            }
        }
    }

    private companion object {
        const val TAG = "Threads"
    }
}
