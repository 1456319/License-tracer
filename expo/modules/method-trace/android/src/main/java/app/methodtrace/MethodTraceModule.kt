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
import java.io.FileInputStream
import java.security.DigestInputStream
import java.security.MessageDigest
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
            val resolved = resolve(source, installed)
            temporary = resolved.temporary
            val id = "apk-" + UUID.randomUUID().toString()
            val report = DexScanner.scan(resolved.files, id, cancelled) { stage, current, total ->
              sendEvent("onProgress", mapOf("stage" to stage, "current" to current, "total" to total))
            }.toMutableMap()
            val appMeta = linkedMapOf<String, Any>(
              "id" to id, "name" to resolved.name, "packageName" to resolved.packageName,
              "version" to resolved.version, "size" to "%.1f MB".format(java.util.Locale.US, resolved.files.sumOf { it.length() } / 1048576.0),
              "file" to resolved.filename, "icon" to "shippingbox", "date" to java.time.Instant.now().toString(), "origin" to "apk")
            if (!installed) appMeta["sourceUri"] = source
            report["app"] = appMeta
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

    AsyncFunction("patch") { source: String, installed: Boolean, editsJson: String, reportId: String, promise: Promise ->
      if (!busy.compareAndSet(false, true)) promise.reject("busy", "Another operation is running.", null)
      else {
        cancelled.set(false)
        worker.execute {
          var temporary: File? = null
          var unsigned: File? = null
          try {
            if (!Regex("^apk-[a-zA-Z0-9-]{1,64}$").matches(reportId)) throw DexPatcher.PatchError("invalid_edit", "The report id is malformed.")
            val edits = parseEdits(editsJson)
            val resolved = resolve(source, installed)
            temporary = resolved.temporary
            if (resolved.files.size != 1) throw DexPatcher.PatchError("unsupported_archive", "Split packages cannot be patched yet. Import a single APK file and patch that.")
            sendProgress("Patching DEX")
            unsigned = File.createTempFile("method-trace-patch-", ".apk", context.cacheDir)
            val outputDir = File(context.filesDir, "patched").apply { mkdirs() }
            val signed = File(outputDir, reportId + "-" + System.currentTimeMillis() + ".apk")
            val result = DexPatcher.patchApk(resolved.files[0], unsigned, edits, cancelled).toMutableMap()
            sendProgress("Signing patched APK")
            PatchSigner.sign(unsigned, signed, PatchSigner.loadKeyStore(context.resources.openRawResource(R.raw.patch_key)))
            sendProgress("Verifying patch")
            val verification = DexScanner.scan(listOf(signed), reportId + "-patched", cancelled) { stage, current, total ->
              sendEvent("onProgress", mapOf("stage" to stage, "current" to current, "total" to total))
            }.toMutableMap()
            verification["app"] = mapOf("id" to (reportId + "-patched"), "name" to (resolved.name + " (patched)"),
              "packageName" to resolved.packageName, "version" to resolved.version,
              "size" to "%.1f MB".format(java.util.Locale.US, signed.length() / 1048576.0),
              "file" to signed.name, "icon" to "shippingbox", "date" to java.time.Instant.now().toString(), "origin" to "apk")
            verification["device"] = mapOf("model" to Build.MODEL, "apiLevel" to Build.VERSION.SDK_INT)
            verification["installed"] = false
            verification["limitations"] = listOf(
              "This report was produced by re-scanning the patched APK built from " + resolved.filename + ".",
              "The patched file is signed with " + PatchSigner.SIGNER_NAME + ", so it installs as a separate app, never over the original.")
            result["artifact"] = mapOf("name" to signed.name, "path" to signed.absolutePath, "sizeBytes" to signed.length(),
              "sha256" to sha256(signed), "signedWith" to PatchSigner.SIGNER_NAME)
            pruneOldArtifacts(outputDir, signed)
            if (cancelled.get()) throw DexScanner.ScanStopped("cancelled")
            promise.resolve(result)
          } catch (e: DexPatcher.PatchError) {
            promise.reject(e.code, "The patch could not be completed.", null)
          } catch (e: DexScanner.ScanStopped) {
            promise.reject(e.message, "The patch did not complete.", null)
          } catch (_: android.content.pm.PackageManager.NameNotFoundException) {
            promise.reject("apk_unreadable", "The selected app is no longer available.", null)
          } catch (_: SecurityException) {
            promise.reject("apk_unreadable", "Android denied access to this APK.", null)
          } catch (_: OutOfMemoryError) {
            promise.reject("memory_limit", "This APK exceeds the available patching memory.", null)
          } catch (_: Exception) {
            promise.reject("patch_failed", "The patch could not be completed.", null)
          } finally {
            temporary?.delete()
            unsigned?.delete()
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

  private fun sendProgress(stage: String) {
    sendEvent("onProgress", mapOf("stage" to stage, "current" to 0, "total" to 0))
  }

  /** Shared source resolution for scanning and patching. PackageManager supplies installed paths; JS never supplies a file path. */
  private fun resolve(source: String, installed: Boolean): Resolved {
    val pm = context.packageManager
    if (installed) {
      @Suppress("DEPRECATION") val info = pm.getPackageInfo(source, 0)
      val app = requireNotNull(info.applicationInfo)
      val files = listOf(File(app.sourceDir)) + (app.splitSourceDirs?.map { File(it) } ?: emptyList())
      if (files.any { !it.canRead() }) throw DexScanner.ScanStopped("apk_unreadable")
      return Resolved(files, info.packageName, pm.getApplicationLabel(app).toString(),
        info.versionName ?: "Unknown", "Installed package (${files.size} APK files)", null)
    }
    val uri = Uri.parse(source)
    if (uri.scheme != "content") throw DexScanner.ScanStopped("invalid_apk")
    val copy = File.createTempFile("method-trace-", ".apk", context.cacheDir)
    sendProgress("Reading selected APK")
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
    val name = app?.let { pm.getApplicationLabel(it).toString() } ?: info.packageName
    // A readable document need not support a separate metadata query.
    val filename = try {
      context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
        val column = it.getColumnIndex(OpenableColumns.DISPLAY_NAME)
        if (column >= 0 && it.moveToFirst()) it.getString(column) else null
      }
    } catch (_: RuntimeException) {
      null
    }?.takeIf { it.isNotBlank() } ?: "Selected APK"
    return Resolved(listOf(copy), info.packageName, name, info.versionName ?: "Unknown", filename, copy)
  }

  private class Resolved(
    val files: List<File>, val packageName: String, val name: String,
    val version: String, val filename: String, val temporary: File?,
  )

  private fun parseEdits(json: String): List<DexPatcher.Edit> {
    val array = org.json.JSONArray(json)
    if (array.length() !in 1..DexPatcher.MAX_EDITS)
      throw DexPatcher.PatchError("patch_limit", "A patch needs 1 to " + DexPatcher.MAX_EDITS + " edits.")
    val edits = ArrayList<DexPatcher.Edit>()
    for (i in 0 until array.length()) {
      val item = array.getJSONObject(i)
      val id = item.optString("id", "")
      val dexEntry = item.optString("dexEntry", "")
      val owner = item.optString("owner", "")
      val signature = item.optString("signature", "")
      val op = item.optString("op", "")
      val value = if (item.has("value")) item.getString("value") else null
      val offset = item.optInt("instructionOffset", -1)
      if (id.isEmpty() || owner.isEmpty() || signature.isEmpty() || op.isEmpty())
        throw DexPatcher.PatchError("invalid_edit", "An edit is malformed.")
      if (offset < 0 || offset > (1 shl 30)) throw DexPatcher.PatchError("invalid_edit", "An edit offset is out of range.")
      if (op !in listOf("setValue", "nopCall", "flipBranch")) throw DexPatcher.PatchError("invalid_edit", "Unknown edit kind.")
      edits.add(DexPatcher.Edit(id, dexEntry, owner, signature, offset, op, value))
    }
    return edits
  }

  private fun sha256(file: File): String {
    val digest = MessageDigest.getInstance("SHA-256")
    DigestInputStream(FileInputStream(file), digest).use { input ->
      val buffer = ByteArray(65536)
      while (input.read(buffer) >= 0) { /* digest updates via the stream */ }
    }
    return digest.digest().joinToString("") { "%02x".format(it) }
  }

  /** Keeps the newest artifacts (including the one just written) so patched files cannot fill the disk. */
  private fun pruneOldArtifacts(outputDir: File, keep: File) {
    val files = outputDir.listFiles()?.sortedByDescending { it.lastModified() } ?: return
    files.drop(4).forEach { if (it != keep) it.delete() }
  }
}
