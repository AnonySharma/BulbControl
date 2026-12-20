package expo.modules.wizudp

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.audiofx.AutomaticGainControl
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.sqrt

/**
 * Reads raw PCM from the microphone on a background thread and keeps the
 * loudest RMS level (dBFS) seen since the last read. No file, no encoder.
 */
class MicMeter {
  private val rate = 16000
  @Volatile private var running = false
  @Volatile private var loudest = 0.0   // linear RMS, 0..1, since last read
  private var thread: Thread? = null

  /** Returns null on success, or an error message. Permission must already be granted. */
  @SuppressLint("MissingPermission")
  @Synchronized
  fun start(): String? {
    if (running) return null
    val minBuf = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
    if (minBuf <= 0) return "Microphone not supported on this phone"
    val rec = try {
      AudioRecord(MediaRecorder.AudioSource.MIC, rate, AudioFormat.CHANNEL_IN_MONO,
        AudioFormat.ENCODING_PCM_16BIT, max(minBuf, 4096))
    } catch (e: Exception) {
      return "Could not open the microphone: ${e.message}"
    }
    if (rec.state != AudioRecord.STATE_INITIALIZED) {
      rec.release()
      return "Microphone is busy or permission was denied"
    }
    // Phone auto-gain flattens music dynamics; turn it off where possible.
    try { if (AutomaticGainControl.isAvailable()) AutomaticGainControl.create(rec.audioSessionId)?.enabled = false } catch (_: Exception) {}
    try { rec.startRecording() } catch (e: Exception) { rec.release(); return "Could not start the microphone: ${e.message}" }
    if (rec.recordingState != AudioRecord.RECORDSTATE_RECORDING) { rec.release(); return "Microphone is being used by another app" }

    running = true
    loudest = 0.0
    thread = Thread {
      val buf = ShortArray(512) // 32 ms at 16 kHz
      try {
        while (running) {
          val n = rec.read(buf, 0, buf.size)
          if (n <= 0) continue
          var sum = 0.0
          for (i in 0 until n) { val v = buf[i] / 32768.0; sum += v * v }
          val rms = sqrt(sum / n)
          if (rms > loudest) loudest = rms
        }
      } finally {
        try { rec.stop() } catch (_: Exception) {}
        rec.release()
      }
    }.apply { isDaemon = true; name = "glow-mic"; start() }
    return null
  }

  /** Loudest level since the previous call, in dBFS (-100 = silence). */
  fun read(): Double {
    val v = loudest
    loudest = 0.0
    return if (v < 1e-5) -100.0 else 20 * log10(v)
  }

  @Synchronized
  fun stop() {
    running = false
    thread?.join(500)
    thread = null
  }
}
