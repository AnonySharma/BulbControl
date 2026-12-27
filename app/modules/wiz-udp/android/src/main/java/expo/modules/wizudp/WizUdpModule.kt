package expo.modules.wizudp

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.SocketTimeoutException
import java.util.concurrent.atomic.AtomicInteger

private const val WIZ_PORT = 38899

/**
 * Minimal UDP transport for WiZ bulbs (JSON over UDP port 38899).
 * All functions run off the main thread (AsyncFunction).
 */
class WizUdpModule : Module() {
  private val fadeGen = AtomicInteger(0)
  private var fastSocket: DatagramSocket? = null
  private val mic = MicMeter()
  private val updater = java.util.concurrent.atomic.AtomicReference<ApkUpdater?>(null)

  override fun definition() = ModuleDefinition {
    Name("WizUdp")

    /** Send one message and wait for a reply. Returns null on timeout. */
    AsyncFunction("request") { ip: String, message: String, timeoutMs: Int, retries: Int ->
      request(ip, message, timeoutMs, retries)
    }

    /** Fire-and-forget send (used by music mode, ~10 msgs/sec). */
    AsyncFunction("send") { ip: String, message: String ->
      val s = fastSocket ?: DatagramSocket().also { fastSocket = it }
      val bytes = message.toByteArray()
      s.send(DatagramPacket(bytes, bytes.size, InetAddress.getByName(ip), WIZ_PORT))
    }

    /**
     * Send the message to every target (broadcast and/or unicast addresses) and
     * collect replies for waitMs. Returns [{ ip, data }], one per responding host.
     */
    AsyncFunction("sweep") { targets: List<String>, message: String, waitMs: Int ->
      sweep(targets, message, waitMs)
    }

    /**
     * Sends each message in order, intervalMs apart, on a native thread so it keeps
     * running when the app is backgrounded. Starting a new fade cancels the old one.
     */
    AsyncFunction("startFade") { ip: String, messages: List<String>, intervalMs: Int ->
      val gen = fadeGen.incrementAndGet()
      Thread {
        for (m in messages) {
          try { Thread.sleep(intervalMs.toLong()) } catch (_: InterruptedException) { return@Thread }
          if (fadeGen.get() != gen) return@Thread
          request(ip, m, 800, 3)
        }
      }.apply { isDaemon = true }.start()
    }

    AsyncFunction("cancelFade") {
      fadeGen.incrementAndGet()
    }

    /** Mic level meter for music mode. micStart returns an error message or null. */
    AsyncFunction("micStart") { -> mic.start() }
    Function("micLevel") { mic.read() }
    AsyncFunction("micStop") { mic.stop() }

    /** Pushes bulb address, power state and favourites to the home-screen widget. */
    Function("widgetSync") { json: String ->
      appContext.reactContext?.let { GlowWidget.save(it, json) }
      Unit
    }

    /** Asks the launcher to pin the widget. Returns false if the launcher can't. */
    Function("widgetPin") {
      val ctx = appContext.reactContext ?: return@Function false
      val mgr = android.appwidget.AppWidgetManager.getInstance(ctx)
      if (!mgr.isRequestPinAppWidgetSupported) return@Function false
      mgr.requestPinAppWidget(android.content.ComponentName(ctx, GlowWidget::class.java), null, null)
    }

    /** In-app update: download the release APK, poll progress, then open the installer. */
    Function("apkStart") { url: String, sha256: String? ->
      val c = appContext.reactContext ?: return@Function "App is not ready."
      updater.get() ?: ApkUpdater(c).also { updater.set(it) }
      updater.get()!!.start(url, sha256)
    }
    AsyncFunction("apkProgress") { -> updater.get()?.progress() ?: mapOf("state" to "idle", "pct" to 0, "error" to "") }
    Function("apkInstall") { updater.get()?.install() ?: "No download to install." }

    OnDestroy {
      mic.stop()
      fadeGen.incrementAndGet()
      fastSocket?.close()
    }
  }

  private fun request(ip: String, message: String, timeoutMs: Int, retries: Int): String? {
    DatagramSocket().use { s ->
      s.soTimeout = timeoutMs
      val bytes = message.toByteArray()
      val addr = InetAddress.getByName(ip)
      val buf = ByteArray(4096)
      repeat(maxOf(1, retries)) {
        try {
          s.send(DatagramPacket(bytes, bytes.size, addr, WIZ_PORT))
          val reply = DatagramPacket(buf, buf.size)
          s.receive(reply)
          return String(reply.data, 0, reply.length)
        } catch (_: SocketTimeoutException) {
        } catch (_: java.io.IOException) {
          Thread.sleep(200)
        }
      }
    }
    return null
  }

  private fun sweep(targets: List<String>, message: String, waitMs: Int): List<Map<String, String>> {
    val found = LinkedHashMap<String, String>()
    DatagramSocket().use { s ->
      s.broadcast = true
      s.soTimeout = 150
      val bytes = message.toByteArray()
      repeat(2) {
        for (t in targets) {
          try {
            s.send(DatagramPacket(bytes, bytes.size, InetAddress.getByName(t), WIZ_PORT))
          } catch (_: java.io.IOException) {
          }
        }
      }
      val buf = ByteArray(4096)
      val end = System.currentTimeMillis() + waitMs
      while (System.currentTimeMillis() < end) {
        try {
          val p = DatagramPacket(buf, buf.size)
          s.receive(p)
          found[p.address.hostAddress ?: continue] = String(p.data, 0, p.length)
        } catch (_: SocketTimeoutException) {
        } catch (_: java.io.IOException) {
        }
      }
    }
    return found.map { (ip, data) -> mapOf("ip" to ip, "data" to data) }
  }
}
