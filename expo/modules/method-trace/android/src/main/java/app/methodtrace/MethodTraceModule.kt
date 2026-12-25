package app.methodtrace

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

class MethodTraceModule : Module() {
  private val worker = Executors.newSingleThreadExecutor()
  private val busy = AtomicBoolean(false)
  private val cancelled = AtomicBoolean(false)
  private var picker: Promise? = null
  @Volatile private var rootProcess: Process? = null
  private val context get() = requireNotNull(appContext.reactContext)

  override fun definition() = ModuleDefinition {
    Name("MethodTrace")
    Events("onProgress")

    Function("device") { mapOf("model" to Build.MODEL, "manufacturer" to Build.MANUFACTURER, "apiLevel" to Build.VERSION.SDK_INT) }
    Function("cancel") { cancelled.set(true) }

    AsyncFunction("pickApk") { promise: Promise ->
      val activity = appContext.currentActivity
      if (picker != null || busy.get()) promise.reject("busy", "An operation is already in progress.", null)
      else if (activity == null) promise.reject("no_activity", "Open the app and try again.", null)
      else {
        picker = promise
        try {
          activity.startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/vnd.android.package-archive", "application/octet-stream", "application/zip"))
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
          }, 26104)
        } catch (_: Exception) {
          picker = null
          promise.reject("picker_failed", "The Android file chooser could not open.", null)
        }
      }
    }.runOnQueue(Queues.MAIN)

    OnActivityResult { _, result ->
      if (result.requestCode == 26104) {
        val promise = picker
        picker = null
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) promise?.resolve(null)
        else promise?.resolve(uri.toString())
      }
    }

    AsyncFunction("installedApps") {
      val pm = context.packageManager
      val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
      @Suppress("DEPRECATION")
      pm.queryIntentActivities(intent, 0).map { it.activityInfo.applicationInfo }
        .distinctBy { it.packageName }.filter { it.packageName != context.packageName }
        .map { mapOf("packageName" to it.packageName, "name" to pm.getApplicationLabel(it).toString()) }
        .sortedBy { it["name"]?.lowercase() }
    }

    AsyncFunction("requestRoot") {
      // Fixed diagnostic command; does not accept user input.
      try {
        val process = ProcessBuilder("su", "-c", "id").redirectErrorStream(true).start()
        rootProcess = process
        try {
          if (!process.waitFor(30, TimeUnit.SECONDS)) { process.destroyForcibly(); "timeout" }
          else if (process.exitValue() == 0 && process.inputStream.bufferedReader().use { reader ->
            val buffer = CharArray(4096)
            val size = reader.read(buffer)
            size > 0 && Regex("""(?m)^uid=0(?:\(|\s|$)""").containsMatchIn(String(buffer, 0, size))
          }) "granted"
          else "denied"
        } finally { rootProcess = null; process.destroy() }
      } catch (_: Exception) { "unavailable" }
    }

    AsyncFunction("analyze") { source: String, installed: Boolean, promise: Promise ->
      if (!busy.compareAndSet(false, true)) promise.reject("busy", "Another scan is running.", null)
      else {
        cancelled.set(false)
        worker.execute {
          var temporary: File? = null
          try {
            val pm = context.packageManager
            val files: List<File>
            val packageName: String
            val name: String
            val version: String
            val filename: String
            if (installed) {
              @Suppress("DEPRECATION") val info = pm.getPackageInfo(source, 0)
              val app = requireNotNull(info.applicationInfo)
              // PackageManager supplies paths, never a JS-supplied path or shell command.
              files = listOf(File(app.sourceDir)) + (app.splitSourceDirs?.map { File(it) } ?: emptyList())
              if (files.any { !it.canRead() }) throw DexScanner.ScanStopped("apk_unreadable")
              packageName = info.packageName
              name = pm.getApplicationLabel(app).toString()
              version = info.versionName ?: "Unknown"
              filename = "Installed package (${files.size} APK files)"
            } else {
              val uri = Uri.parse(source)
              if (uri.scheme != "content") throw DexScanner.ScanStopped("invalid_apk")
              val copy = File.createTempFile("method-trace-", ".apk", context.cacheDir)
              temporary = copy
              sendEvent("onProgress", mapOf("stage" to "Reading selected APK", "current" to 0, "total" to 0))
              context.contentResolver.openInputStream(uri).use { input ->
                requireNotNull(input)
                copy.outputStream().use { out ->
                  val buffer = ByteArray(16384)
                  var total = 0L
                  while (true) {
                    if (cancelled.get()) throw DexScanner.ScanStopped("cancelled")
                    val n = input.read(buffer)
                    if (n < 0) break
                    total += n
                    if (total > DexScanner.MAX_APK) throw DexScanner.ScanStopped("apk_limit")
                    out.write(buffer, 0, n)
                  }
                }
              }
              @Suppress("DEPRECATION") val info = pm.getPackageArchiveInfo(copy.path, 0)
                ?: throw DexScanner.ScanStopped("invalid_apk")
              val app = info.applicationInfo
              app?.sourceDir = copy.path
              app?.publicSourceDir = copy.path
              packageName = info.packageName
              name = app?.let { pm.getApplicationLabel(it).toString() } ?: packageName
              version = info.versionName ?: "Unknown"
              // A readable document need not support a separate metadata query.
              filename = try {
                context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                  val column = it.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                  if (column >= 0 && it.moveToFirst()) it.getString(column) else null
                }
              } catch (_: RuntimeException) {
                null
              }?.takeIf { it.isNotBlank() } ?: "Selected APK"
              files = listOf(copy)
            }
            val id = "apk-" + UUID.randomUUID().toString()
            val report = DexScanner.scan(files, id, cancelled) { stage, current, total ->
              sendEvent("onProgress", mapOf("stage" to stage, "current" to current, "total" to total))
            }.toMutableMap()
            report["app"] = mapOf("id" to id, "name" to name, "packageName" to packageName,
              "version" to version, "size" to "%.1f MB".format(java.util.Locale.US, files.sumOf { it.length() } / 1048576.0),
              "file" to filename, "icon" to "shippingbox", "date" to java.time.Instant.now().toString(), "origin" to "apk")
            report["device"] = mapOf("model" to Build.MODEL, "apiLevel" to Build.VERSION.SDK_INT)
            report["installed"] = installed
            if (!installed) {
              @Suppress("UNCHECKED_CAST")
              report["limitations"] = (report["limitations"] as List<String>) + "Only the selected APK was inspected. Other split APKs, if any, were not supplied."
            }
            if (cancelled.get()) throw DexScanner.ScanStopped("cancelled")
            promise.resolve(report)
          } catch (e: DexScanner.ScanStopped) {
            promise.reject(e.message, "The scan did not complete.", null)
          } catch (_: android.content.pm.PackageManager.NameNotFoundException) {
            promise.reject("apk_unreadable", "The selected app is no longer available.", null)
          } catch (_: SecurityException) {
            promise.reject("apk_unreadable", "Android denied access to this APK.", null)
          } catch (_: OutOfMemoryError) {
            promise.reject("memory_limit", "This APK exceeds the available analysis memory.", null)
          } catch (_: Exception) {
            promise.reject("invalid_apk", "The APK could not be read with this parser.", null)
          } finally {
            temporary?.delete()
            busy.set(false)
          }
        }
      }
    }

    OnDestroy {
      cancelled.set(true)
      picker?.reject("cancelled", "The app was closed.", null)
      picker = null
      rootProcess?.destroyForcibly()
      worker.shutdownNow()
    }
  }
}