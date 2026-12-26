package app.methodtrace

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.os.CancellationSignal
import android.os.Process
import android.provider.OpenableColumns
import android.widget.Toast
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.util.UUID
import java.util.concurrent.ExecutionException
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

// MP's FILE_MENU grant lasts only as long as this activity. Stage a bounded private
// copy before returning. Neither a path nor an intent extra is a scan capability.
internal object ApkInput {
  data class Pending(val file: File, val name: String, val token: String = "mp:" + UUID.randomUUID())
  val pending = AtomicReference<Pending?>(null)

  // A remote provider may ignore interruption or block even during open/query.
  // Bound both pools so abandoned providers cannot create unbounded threads.
  private fun pool() = ThreadPoolExecutor(0, 3, 10L, TimeUnit.SECONDS, SynchronousQueue<Runnable>())
  private val readers = pool()
  private val cleanup = pool()

  private fun displayName(context: Context, uri: Uri, signal: CancellationSignal): String {
    val name = try {
      context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null, signal)?.use {
        val column = it.getColumnIndex(OpenableColumns.DISPLAY_NAME)
        if (column >= 0 && it.moveToFirst()) it.getString(column) else null
      }
    } catch (_: RuntimeException) { null }
    return name?.takeIf { it.isNotBlank() }?.take(255) ?: "Selected APK"
  }

  // The caller owns the destination. Cancellation must release the scan worker
  // even when the provider will not return from a blocking read.
  fun copy(context: Context, uri: Uri, cancelled: AtomicBoolean): Pending {
    if (uri.scheme != "content") throw DexScanner.ScanStopped("invalid_apk")
    val file = File.createTempFile("method-trace-", ".apk", context.cacheDir)
    try {
      val name = file.outputStream().use { out -> readProvider(context, uri, out, cancelled) }
      return Pending(file, name)
    } catch (failure: Throwable) {
      file.delete()
      throw failure
    }
  }

  private fun readProvider(context: Context, uri: Uri, out: OutputStream, cancelled: AtomicBoolean): String {
    val signal = CancellationSignal()
    val abandoned = AtomicBoolean()
    val stream = AtomicReference<InputStream?>(null)
    val started = System.nanoTime()
    val task = try {
      readers.submit<String> {
        val name = displayName(context, uri, signal)
        if (abandoned.get()) throw DexScanner.ScanStopped("cancelled")
        val descriptor = context.contentResolver.openAssetFileDescriptor(uri, "r", signal)
          ?: throw DexScanner.ScanStopped("apk_unreadable")
        descriptor.use {
          it.createInputStream().use { input ->
            stream.set(input)
            val buffer = ByteArray(16384)
            var total = 0L
            while (!abandoned.get()) {
              val n = input.read(buffer)
              if (n < 0) break
              total += n
              if (total > DexScanner.MAX_APK) throw DexScanner.ScanStopped("apk_limit")
              if (!abandoned.get()) out.write(buffer, 0, n)
            }
          }
        }
        name
      }
    } catch (_: RejectedExecutionException) {
      throw DexScanner.ScanStopped("provider_busy")
    }
    try {
      while (true) {
        if (cancelled.get()) throw DexScanner.ScanStopped("cancelled")
        if (System.nanoTime() - started >= 90_000_000_000L) throw DexScanner.ScanStopped("copy_timeout")
        try {
          return task.get(100, TimeUnit.MILLISECONDS)
        } catch (_: TimeoutException) {
          // Recheck cancellation and the deadline independently of read progress.
        } catch (e: ExecutionException) {
          throw e.cause ?: e
        }
      }
    } finally {
      abandoned.set(true)
      if (task.cancel(true)) {
        try {
          cleanup.execute {
            try { stream.get()?.close() } catch (_: Exception) { /* Best effort. */ }
            signal.cancel()
          }
        } catch (_: RejectedExecutionException) {
          // The reader still owns its descriptor and closes it on return.
        }
      }
    }
  }
}

class MpFileActivity : Activity() {
  private val cancelled = AtomicBoolean(false)

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (intent.action != "io.github.abdurazaaqmohammed.MPManager.action.FILE_MENU") {
      finish()
      return
    }
    val clip = intent.clipData
    val uri = if (clip == null) intent.data else if (clip.itemCount == 1) clip.getItemAt(0).uri else null
    if (uri == null || uri.scheme != "content" || (intent.data != null && intent.data != uri) ||
      checkUriPermission(uri, Process.myPid(), Process.myUid(), Intent.FLAG_GRANT_READ_URI_PERMISSION) != PackageManager.PERMISSION_GRANTED) {
      fail("Select one readable APK in MP Manager.")
      return
    }
    if (ApkInput.pending.get() != null) {
      fail("Finish the previous import in Method Trace first.")
      return
    }
    // Exported activities can be invoked by other apps. Require an explicit choice
    // before reading or replacing any report, regardless of the intent's labels.
    AlertDialog.Builder(this)
      .setTitle("Inspect shared APK?")
      .setMessage("Method Trace will scan one file locally. A new report may replace the oldest saved report.")
      .setNegativeButton("Cancel") { _, _ -> finish() }
      .setOnCancelListener { finish() }
      .setPositiveButton("Scan APK") { _, _ -> stage(uri) }
      .show()
  }

  private fun stage(uri: Uri) {
    val progress = AlertDialog.Builder(this).setMessage("Reading shared APK…")
      .setNegativeButton("Cancel") { _, _ -> finish() }.setOnCancelListener { finish() }.show()
    Thread {
      try {
        val pending = ApkInput.copy(applicationContext, uri, cancelled)
        runOnUiThread {
          if (isFinishing || isDestroyed) {
            pending.file.delete()
            return@runOnUiThread
          }
          progress.dismiss()
          if (!ApkInput.pending.compareAndSet(null, pending)) {
            pending.file.delete()
            fail("Finish the previous import in Method Trace first.")
            return@runOnUiThread
          }
          try {
            val launch = requireNotNull(packageManager.getLaunchIntentForPackage(packageName))
            startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP))
            setResult(RESULT_OK)
            finish()
          } catch (_: RuntimeException) {
            if (ApkInput.pending.compareAndSet(pending, null)) pending.file.delete()
            fail("Could not open Method Trace.")
          }
        }
      } catch (e: Exception) {
        runOnUiThread {
          if (!isFinishing && !isDestroyed) {
            progress.dismiss()
            fail(when (e.message) {
              "apk_limit" -> "This APK exceeds 200 MiB."
              "copy_timeout", "provider_busy" -> "The source did not respond. Try a local APK copy."
              else -> "Could not read the shared APK."
            })
          }
        }
      }
    }.start()
  }

  private fun fail(message: String) {
    Toast.makeText(this, message, Toast.LENGTH_LONG).show()
    finish()
  }

  override fun onDestroy() {
    cancelled.set(true)
    super.onDestroy()
  }
}
