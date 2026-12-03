package dev.ratete.itoguchi

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.util.Log
import android.webkit.CookieManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread
import org.json.JSONObject

/**
 * 発言の通知。アプリを背面に置くとOSが画面への繋がりを止めるので、その間の発言は場がFCMで送り、ここで通知にする。
 * 前面にいる間は画面が自分で知らせる（上から降りる行と指への反応）ので、通知は出さない。
 */
internal object Push {
    private const val TAG = "ItoguchiPush"
    private const val CHANNEL = "posts"
    private val THREAD_ID = Regex("""\w{1,64}""")

    /** 画面が前面にあるか。MainActivity が出入りのたびに書き換える。 */
    @Volatile
    var foreground = false

    /** スレッドの発言を開くURL。通知を押したときの行き先で、画面の遷移の書き方（apps/web/src/client/router.ts）と同じ形である。 */
    fun threadUrl(thread: String, seq: Int): Uri? =
        if (THREAD_ID.matches(thread) && seq > 0) Uri.parse("${BuildConfig.APP_URL}/#/t/$thread?seq=$seq") else null

    /** 通知から渡されたURLが、この場のスレッドを指していれば、画面に渡す#以降を返す。 */
    fun threadHash(uri: Uri?): String? {
        val origin = Uri.parse(BuildConfig.APP_URL)
        if (uri == null || uri.scheme != origin.scheme || uri.host != origin.host) return null
        val fragment = uri.fragment ?: return null
        return if (Regex("""/t/\w{1,64}(\?seq=\d{1,12})?""").matches(fragment)) "#$fragment" else null
    }

    fun createChannel(context: Context) {
        // 見逃すと話が止まる知らせなので、音を鳴らして画面の上にも出す重要度にする。鳴らし方は所有者がOSの設定で変えられる。
        context.getSystemService(NotificationManager::class.java)
            .createNotificationChannel(NotificationChannel(CHANNEL, "発言の通知", NotificationManager.IMPORTANCE_HIGH))
    }

    fun allowed(context: Context): Boolean =
        Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    /** スレッドごとに1つの通知にし、同じスレッドの次の発言は前の通知を置き換える。 */
    fun show(context: Context, thread: String, seq: Int, author: String, body: String, title: String) {
        val url = threadUrl(thread, seq) ?: return
        if (!allowed(context)) return
        createChannel(context)
        // 行き先をIntentのdataに置く。dataが違えば別のPendingIntentになり、スレッドごとの通知が互いの行き先を上書きしない。
        val open = Intent(Intent.ACTION_VIEW, url, context, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        val notification = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(author)
            .setContentText(body)
            .setSubText(title.ifBlank { null })
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
            .build()
        context.getSystemService(NotificationManager::class.java).notify(thread, 0, notification)
    }

    /** アプリを開いたら、出ていた発言の通知を消す。返事が要るスレッドは、一覧の行のアイコンで分かる。 */
    fun cancelAll(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.activeNotifications.filter { it.notification.channelId == CHANNEL }.forEach { manager.cancel(it.tag, it.id) }
    }

    /** この端末のFCMの登録トークンを、場へ届ける。画面がログインを確かめるたびに呼ぶ。 */
    fun register(context: Context) {
        val app = context.applicationContext
        FirebaseMessaging.getInstance().token
            .addOnSuccessListener { token -> thread { send(app, token) } }
            .addOnFailureListener { e -> Log.w(TAG, "No FCM token: ${e.javaClass.simpleName}") }
    }

    /**
     * 登録はWebViewと同じログイン状態（Cookie）で送る。ログインしていなければ場が断り、次に画面がログインを確かめたときに送り直す。
     * トークンとCookieは記録に出さない。
     */
    fun send(context: Context, token: String) {
        val url = "${BuildConfig.APP_URL}/api/devices"
        try {
            val cookie = CookieManager.getInstance().getCookie(url) ?: return
            val connection = URL(url).openConnection() as HttpURLConnection
            try {
                connection.requestMethod = "POST"
                connection.doOutput = true
                connection.connectTimeout = 15_000
                connection.readTimeout = 15_000
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                connection.setRequestProperty("Cookie", cookie)
                connection.outputStream.use { it.write(JSONObject().put("token", token).toString().toByteArray(Charsets.UTF_8)) }
                if (connection.responseCode !in 200..299) Log.w(TAG, "Device registration was refused (HTTP ${connection.responseCode})")
            } finally {
                connection.disconnect()
            }
        } catch (e: Exception) {
            Log.w(TAG, "Device registration failed: ${e.javaClass.simpleName}")
        }
    }
}

class PushService : FirebaseMessagingService() {
    // FCMがトークンを替えたとき。画面を開いていなくても、場の登録を新しいトークンへ替える。
    override fun onNewToken(token: String) = Push.send(applicationContext, token)

    override fun onMessageReceived(message: RemoteMessage) {
        if (Push.foreground) return
        val data = message.data
        Push.show(
            this,
            thread = data["thread"] ?: return,
            seq = data["seq"]?.toIntOrNull() ?: return,
            author = data["author"] ?: return,
            body = data["body"] ?: return,
            title = data["title"].orEmpty(),
        )
    }
}
