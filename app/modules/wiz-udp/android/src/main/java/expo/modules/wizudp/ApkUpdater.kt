package expo.modules.wizudp

import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.Settings
import androidx.core.content.FileProvider
import java.io.File
import java.security.MessageDigest

/**
 * In-app update: downloads the release APK with the system DownloadManager (into the app's own
 * Download folder), checks its SHA-256 when GitHub gave one, then hands it to the system installer.
 * Only github.com/AnonySharma/BulbControl download links are accepted.
 */
class ApkUpdater(private val ctx: Context) {
  private val dm get() = ctx.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
  private var id = -1L
  private var sha: String? = null
  private var failure: String? = null
  private var verified = false

  private fun file() = File(ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "Glow-update.apk")

  /** Starts the download. Returns an error message, or null when it started. */
  fun start(url: String, sha256: String?): String? {
    if (!url.startsWith("https://github.com/AnonySharma/BulbControl/")) return "Unexpected download address."
    if (id >= 0) dm.remove(id)
    file().delete()
    failure = null; verified = false
    sha = sha256?.removePrefix("sha256:")?.lowercase()
    val req = DownloadManager.Request(Uri.parse(url))
      .setTitle("Glow update")
      .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
      .setDestinationInExternalFilesDir(ctx, Environment.DIRECTORY_DOWNLOADS, "Glow-update.apk")
    id = dm.enqueue(req)
    return null
  }

  /** state: idle | running | done | failed. */
  fun progress(): Map<String, Any> {
    if (id < 0) return mapOf("state" to "idle", "pct" to 0, "error" to "")
    dm.query(DownloadManager.Query().setFilterById(id))?.use { c ->
      if (!c.moveToFirst()) return mapOf("state" to "failed", "pct" to 0, "error" to "Download was cancelled.")
      val status = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
      val got = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR))
      val total = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES))
      val pct = if (total > 0) (got * 100 / total).toInt() else 0
      return when (status) {
        DownloadManager.STATUS_SUCCESSFUL -> {
          if (!verified && failure == null) check()
          if (failure != null) mapOf("state" to "failed", "pct" to 100, "error" to failure!!)
          else mapOf("state" to "done", "pct" to 100, "error" to "")
        }
        DownloadManager.STATUS_FAILED -> mapOf("state" to "failed", "pct" to pct, "error" to "Download failed. Check your connection.")
        else -> mapOf("state" to "running", "pct" to pct, "error" to "")
      }
    }
    return mapOf("state" to "failed", "pct" to 0, "error" to "Download was cancelled.")
  }

  private fun check() {
    val f = file()
    if (!f.exists()) { failure = "Downloaded file is missing."; return }
    val want = sha
    if (want != null) {
      val md = MessageDigest.getInstance("SHA-256")
      f.inputStream().use { s -> val b = ByteArray(65536); while (true) { val n = s.read(b); if (n < 0) break; md.update(b, 0, n) } }
      val got = md.digest().joinToString("") { "%02x".format(it) }
      if (got != want) { f.delete(); failure = "The download did not match its checksum, so it was discarded."; return }
    }
    verified = true
  }

  /** "ok" when the installer opened, "permission" when the user must first allow installs, else an error. */
  fun install(): String {
    val f = file()
    if (!f.exists() || !verified) return "No verified download to install."
    if (Build.VERSION.SDK_INT >= 26 && !ctx.packageManager.canRequestPackageInstalls()) {
      ctx.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${ctx.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      return "permission"
    }
    val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.glowfiles", f)
    ctx.startActivity(
      Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    )
    return "ok"
  }
}
