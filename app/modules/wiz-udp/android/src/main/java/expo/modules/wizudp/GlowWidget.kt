package expo.modules.wizudp

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.SocketTimeoutException

/**
 * Home-screen widget: power toggle plus the first three favourites.
 * It talks to the bulb directly over UDP, so the app doesn't need to be running.
 * The app pushes the bulb address and favourites in via [GlowWidget.save].
 */
class GlowWidget : AppWidgetProvider() {

  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    render(context, manager, ids)
  }

  override fun onReceive(context: Context, intent: Intent) {
    super.onReceive(context, intent)
    val action = intent.action ?: return
    if (action != ACTION_TOGGLE && action != ACTION_FAV) return
    val pending = goAsync()
    // Optimistic UI first so the tap feels instant, then talk to the bulb.
    val prefs = prefs(context)
    val data = readData(context) ?: run { pending.finish(); return }
    if (action == ACTION_FAV) {
      val fav = data.optJSONArray("favs")?.optJSONObject(intent.getIntExtra(EXTRA_INDEX, -1))
      if (fav == null) { pending.finish(); return }
      prefs.edit().putBoolean(KEY_ON, true).putInt(KEY_COLOR, parseColor(fav.optString("color"))).putString(KEY_LABEL, fav.optString("name")).apply()
    }
    refreshAll(context)
    Thread {
      try {
        if (action == ACTION_TOGGLE) toggle(context, data) else applyFav(context, data, intent.getIntExtra(EXTRA_INDEX, -1))
      } catch (_: Exception) {
      } finally {
        refreshAll(context)
        pending.finish()
      }
    }.start()
  }

  private fun toggle(context: Context, data: JSONObject) {
    val prefs = prefs(context)
    val ip = reachableIp(context, data) ?: run {
      prefs.edit().putString(KEY_LABEL, "Not reachable").apply(); return
    }
    val pilot = request(ip, """{"method":"getPilot","params":{}}""", 700, 2)?.let { JSONObject(it).optJSONObject("result") }
    val wasOn = pilot?.optBoolean("state", prefs.getBoolean(KEY_ON, false)) ?: prefs.getBoolean(KEY_ON, false)
    val ok = request(ip, """{"method":"setPilot","params":{"state":${!wasOn}}}""", 700, 3) != null
    if (ok) prefs.edit().putBoolean(KEY_ON, !wasOn).putString(KEY_LABEL, if (wasOn) "Off" else "On").apply()
  }

  private fun applyFav(context: Context, data: JSONObject, index: Int) {
    val fav = data.optJSONArray("favs")?.optJSONObject(index) ?: return
    val ip = reachableIp(context, data) ?: run {
      prefs(context).edit().putString(KEY_LABEL, "Not reachable").apply(); return
    }
    val params = fav.optJSONObject("params") ?: return
    request(ip, JSONObject().put("method", "setPilot").put("params", params).toString(), 700, 3)
  }

  /** Last known IP, or rediscover the bulb by MAC if DHCP moved it. */
  private fun reachableIp(context: Context, data: JSONObject): String? {
    val ip = data.optString("ip")
    if (ip.isNotEmpty() && request(ip, """{"method":"getDevInfo","params":{}}""", 600, 2) != null) return ip
    val mac = data.optString("mac").lowercase()
    val found = discover(mac) ?: return null
    data.put("ip", found)
    prefs(context).edit().putString(KEY_DATA, data.toString()).apply()
    return found
  }

  companion object {
    private const val PREFS = "glow_widget"
    private const val KEY_DATA = "data"
    private const val KEY_ON = "on"
    private const val KEY_COLOR = "color"
    private const val KEY_LABEL = "label"
    private const val ACTION_TOGGLE = "expo.modules.wizudp.GLOW_TOGGLE"
    private const val ACTION_FAV = "expo.modules.wizudp.GLOW_FAV"
    private const val EXTRA_INDEX = "index"
    private const val PORT = 38899

    private val FAV_IDS = arrayOf(
      Triple(R.id.glow_fav0, R.id.glow_fav0_dot, R.id.glow_fav0_name),
      Triple(R.id.glow_fav1, R.id.glow_fav1_dot, R.id.glow_fav1_name),
      Triple(R.id.glow_fav2, R.id.glow_fav2_dot, R.id.glow_fav2_name),
    )

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    private fun readData(context: Context): JSONObject? =
      prefs(context).getString(KEY_DATA, null)?.let { runCatching { JSONObject(it) }.getOrNull() }

    /** Called from JS: { ip, mac, name, on, color, label, favs: [{ name, color, params }] } */
    fun save(context: Context, json: String) {
      val d = JSONObject(json)
      prefs(context).edit()
        .putString(KEY_DATA, json)
        .putBoolean(KEY_ON, d.optBoolean("on"))
        .putInt(KEY_COLOR, parseColor(d.optString("color")))
        .putString(KEY_LABEL, d.optString("label"))
        .apply()
      refreshAll(context)
    }

    fun refreshAll(context: Context) {
      val manager = AppWidgetManager.getInstance(context)
      val ids = manager.getAppWidgetIds(ComponentName(context, GlowWidget::class.java))
      if (ids.isNotEmpty()) render(context, manager, ids)
    }

    private fun render(context: Context, manager: AppWidgetManager, ids: IntArray) {
      val prefs = prefs(context)
      val data = readData(context)
      val on = prefs.getBoolean(KEY_ON, false)
      val color = prefs.getInt(KEY_COLOR, Color.WHITE)
      val views = RemoteViews(context.packageName, R.layout.glow_widget)

      views.setTextViewText(R.id.glow_name, data?.optString("name")?.ifEmpty { null } ?: "Glow")
      val label = prefs.getString(KEY_LABEL, null)
      views.setTextViewText(R.id.glow_status, when {
        data == null -> "Open Glow once to connect"
        !on -> "Off"
        label.isNullOrEmpty() -> "On"
        else -> label
      })
      views.setInt(R.id.glow_power_bg, "setColorFilter", if (on) color else 0xFF2C2C33.toInt())
      views.setInt(R.id.glow_power_icon, "setColorFilter", if (on && isLight(color)) 0xCC000000.toInt() else Color.WHITE)

      views.setOnClickPendingIntent(R.id.glow_power, broadcast(context, ACTION_TOGGLE, 0))
      context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
        views.setOnClickPendingIntent(R.id.glow_title,
          PendingIntent.getActivity(context, 100, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
      }

      val favs = data?.optJSONArray("favs")
      FAV_IDS.forEachIndexed { i, (box, dot, name) ->
        val f = favs?.optJSONObject(i)
        if (f == null) {
          views.setViewVisibility(box, View.GONE)
        } else {
          views.setViewVisibility(box, View.VISIBLE)
          views.setInt(dot, "setColorFilter", parseColor(f.optString("color")))
          views.setTextViewText(name, f.optString("name"))
          views.setOnClickPendingIntent(box, broadcast(context, ACTION_FAV, i))
        }
      }
      manager.updateAppWidget(ids, views)
    }

    private fun broadcast(context: Context, action: String, index: Int): PendingIntent {
      val intent = Intent(context, GlowWidget::class.java).setAction(action).putExtra(EXTRA_INDEX, index)
      return PendingIntent.getBroadcast(context, if (action == ACTION_TOGGLE) 0 else 1 + index, intent,
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    private fun parseColor(s: String?): Int = runCatching { Color.parseColor(s) }.getOrDefault(Color.WHITE)

    private fun isLight(c: Int): Boolean =
      (0.299 * Color.red(c) + 0.587 * Color.green(c) + 0.114 * Color.blue(c)) > 150

    private fun request(ip: String, message: String, timeoutMs: Int, retries: Int): String? {
      DatagramSocket().use { s ->
        s.soTimeout = timeoutMs
        val bytes = message.toByteArray()
        val addr = InetAddress.getByName(ip)
        val buf = ByteArray(2048)
        repeat(retries) {
          try {
            s.send(DatagramPacket(bytes, bytes.size, addr, PORT))
            val p = DatagramPacket(buf, buf.size)
            s.receive(p)
            return String(p.data, 0, p.length)
          } catch (_: SocketTimeoutException) {
          } catch (_: java.io.IOException) {
            Thread.sleep(150)
          }
        }
      }
      return null
    }

    /** Broadcast getDevInfo and return the IP of the bulb with this MAC. */
    private fun discover(mac: String): String? {
      if (mac.isEmpty()) return null
      DatagramSocket().use { s ->
        s.broadcast = true
        s.soTimeout = 200
        val bytes = """{"method":"getDevInfo","params":{}}""".toByteArray()
        val buf = ByteArray(2048)
        val end = System.currentTimeMillis() + 1500
        var sent = 0
        while (System.currentTimeMillis() < end) {
          if (sent < 3) {
            s.send(DatagramPacket(bytes, bytes.size, InetAddress.getByName("255.255.255.255"), PORT)); sent++
          }
          try {
            val p = DatagramPacket(buf, buf.size)
            s.receive(p)
            val reply = String(p.data, 0, p.length)
            if (reply.lowercase().contains(mac)) return p.address.hostAddress
          } catch (_: SocketTimeoutException) {
          }
        }
      }
      return null
    }
  }
}
