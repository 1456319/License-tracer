package app.methodtrace;

import org.jf.dexlib2.dexbacked.DexBackedDexFile;
import org.jf.dexlib2.iface.*;
import org.jf.dexlib2.iface.debug.DebugItem;
import org.jf.dexlib2.iface.debug.LineNumber;
import org.jf.dexlib2.iface.instruction.Instruction;
import org.jf.dexlib2.iface.instruction.ReferenceInstruction;
import org.jf.dexlib2.iface.reference.MethodReference;
import org.jf.dexlib2.iface.reference.StringReference;
import java.io.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.zip.*;

/** API-reference index. Does not execute or decompile app code; package changes
 *  happen only through DexPatcher on explicit user edits. */
public final class DexScanner {
  public interface Progress { void update(String stage, int current, int total); }
  public static final long MAX_APK = 200L * 1024 * 1024;
  private static final long MAX_DEX_TOTAL = 96L * 1024 * 1024;
  private static final int MAX_DEX = 32 * 1024 * 1024;
  private static final int MAX_INSTRUCTIONS = 8_000_000;
  private static final int MAX_FINDINGS = 1000;
  private static final Set<String> BILLING = new HashSet<>(Arrays.asList(
    "queryPurchasesAsync", "queryPurchaseHistoryAsync", "queryProductDetailsAsync",
    "querySkuDetailsAsync", "launchBillingFlow", "acknowledgePurchase", "consumeAsync",
    "isFeatureSupported", "queryPurchases"));
  private static final String LICENSING_SERVICE = "Lcom/android/vending/licensing/ILicensingService;";
  private static final Set<String> IAB_AIDL = new HashSet<>(Arrays.asList(
    "getBuyIntent", "getBuyIntentExtraParams", "getPurchases", "consumePurchase",
    "isBillingSupported", "isBillingSupportedExtraParams"));
  private static final Set<String> LICENSING_NAMES = new HashSet<>(Arrays.asList(
    "checkLicense", "verifyBillingState", "verifyActivationCode"));
  /** Rename-proof licensing evidence: obfuscated apps keep framework Binder interface
   *  names and log/marker strings even after R8 renames every class and method. */
  private static final String[] LICENSING_MARKERS = {
    "checkLicense", "LicenseChecker", "LicenseValidator", "FAIL_NOT_LICENSED",
    "Using cached license response", "isPurchased=", "verifyBillingState",
    "verifyActivationCode", "lvl_unlicensed"};
  private static final Set<String> FINISH_NAMES = new HashSet<>(Arrays.asList(
    "finish", "finishAffinity", "finishAndRemoveTask", "finishActivity"));

  public static final class ScanStopped extends IOException {
    public ScanStopped(String reason) { super(reason); }
  }

  /**
   * Lists the containing method's instructions for the editor, capped so reports stay small:
   * methods over 64 instructions and reports over 512 listed instructions get none, and the
   * single evidence line remains authoritative for those findings.
   */
  private static List<Map<String, Object>> listInstructions(MethodImplementation impl, int[] budget) {
    List<Instruction> captured = new ArrayList<>();
    for (Instruction instruction : impl.getInstructions()) {
      captured.add(instruction);
      if (captured.size() > 64 || captured.size() > budget[0]) return new ArrayList<>();
    }
    budget[0] -= captured.size();
    List<Map<String, Object>> rows = new ArrayList<>();
    int offset = 0;
    for (Instruction instruction : captured) {
      Map<String, Object> row = new LinkedHashMap<>();
      row.put("o", offset);
      row.put("t", instruction.getOpcode().name);
      row.put("d", DexText.describe(instruction, offset));
      rows.add(row);
      offset += instruction.getCodeUnits();
    }
    return rows;
  }

  private static String key(MethodReference method) {
    StringBuilder s = new StringBuilder(method.getDefiningClass()).append("->").append(method.getName()).append('(');
    for (CharSequence type : method.getParameterTypes()) s.append(type);
    return s.append(')').append(method.getReturnType()).toString();
  }

  private static String owner(String descriptor) {
    return descriptor.startsWith("L") && descriptor.endsWith(";")
      ? descriptor.substring(1, descriptor.length() - 1).replace('/', '.') : descriptor;
  }

  private static void guard(AtomicBoolean cancelled, long started) throws ScanStopped {
    if (cancelled.get() || Thread.currentThread().isInterrupted()) throw new ScanStopped("cancelled");
    if (System.nanoTime() - started > 90_000_000_000L) throw new ScanStopped("time_limit");
  }

  private static boolean extendsType(String type, String base, Map<String, String> supers) {
    Set<String> seen = new HashSet<>();
    while (type != null && seen.add(type)) {
      if (type.equals(base)) return true;
      type = supers.get(type);
    }
    return false;
  }

  private static boolean implementsType(String type, String base, Map<String, String> supers, Map<String, Set<String>> interfaces) {
    Set<String> seen = new HashSet<>();
    Deque<String> pending = new ArrayDeque<>();
    if (type != null) pending.push(type);
    while (!pending.isEmpty()) {
      String current = pending.pop();
      if (current == null || !seen.add(current)) continue;
      Set<String> own = interfaces.get(current);
      if (own != null) for (String parent : own) {
        if (parent.equals(base)) return true;
        pending.push(parent);
      }
      String parent = supers.get(current);
      if (parent != null) pending.push(parent);
    }
    return false;
  }

  private static String licensingMarker(String value) {
    for (String marker : LICENSING_MARKERS) if (value.contains(marker)) return marker;
    return null;
  }

  private static String category(MethodReference target, Map<String, String> supers, Map<String, Set<String>> interfaces) {
    String type = target.getDefiningClass(), name = target.getName();
    if ((type.equals("Ljava/lang/System;") && name.equals("exit")) ||
        (type.equals("Ljava/lang/Runtime;") && (name.equals("exit") || name.equals("halt"))) ||
        (type.equals("Landroid/os/Process;") && (name.equals("killProcess") || name.equals("sendSignal")))) return "Process exit";
    if (extendsType(type, "Landroid/app/Activity;", supers) && FINISH_NAMES.contains(name)) return "Activity close";
    if ((type.equals("Lcom/android/billingclient/api/BillingClient;") && BILLING.contains(name)) ||
        (type.equals("Lcom/android/vending/licensing/LicenseChecker;") && name.equals("checkAccess")) ||
        (type.equals("Lcom/android/vending/licensing/LicenseCheckerCallback;") && Arrays.asList("allow", "dontAllow", "applicationError").contains(name)) ||
        (type.equals("Lcom/android/vending/billing/IInAppBillingService;") && IAB_AIDL.contains(name)) ||
        type.equals(LICENSING_SERVICE) ||
        implementsType(type, LICENSING_SERVICE, supers, interfaces) ||
        LICENSING_NAMES.contains(name)) return "Licensing";
    return null;
  }

  public static Map<String, Object> scan(List<File> apks, String reportId, AtomicBoolean cancelled, Progress progress) throws IOException {
    long started = System.nanoTime(), totalBytes = 0;
    List<DexBackedDexFile> dexes = new ArrayList<>();
    List<String> entries = new ArrayList<>();
    Map<String, String> supers = new HashMap<>();
    Map<String, Set<String>> interfaces = new HashMap<>();
    // Framework parents are absent from the app's DEX files. Follow their
    // public Activity ancestry without loading code from the inspected APK.
    for (String parent : Arrays.asList("app/ListActivity", "app/ExpandableListActivity",
        "app/ActivityGroup", "app/TabActivity", "app/LauncherActivity", "app/NativeActivity",
        "app/AliasActivity", "preference/PreferenceActivity")) {
      supers.put("Landroid/" + parent + ";", "Landroid/app/Activity;");
    }
    int archiveIndex = 0;
    for (File apk : apks) {
      guard(cancelled, started);
      if (apk.length() > MAX_APK) throw new ScanStopped("apk_limit");
      try (ZipFile zip = new ZipFile(apk)) {
        Enumeration<? extends ZipEntry> files = zip.entries();
        while (files.hasMoreElements()) {
          guard(cancelled, started);
          ZipEntry entry = files.nextElement();
          if (!entry.getName().matches("classes([2-9]|[1-9][0-9]+)?\\.dex")) continue;
          if (dexes.size() >= 64) throw new ScanStopped("dex_limit");
          ByteArrayOutputStream bytes = new ByteArrayOutputStream();
          try (InputStream input = zip.getInputStream(entry)) {
            byte[] buffer = new byte[16384]; int n;
            while ((n = input.read(buffer)) != -1) {
              guard(cancelled, started);
              totalBytes += n;
              if (bytes.size() + n > MAX_DEX || totalBytes > MAX_DEX_TOTAL) throw new ScanStopped("dex_limit");
              bytes.write(buffer, 0, n);
            }
          }
          DexBackedDexFile dex = new DexBackedDexFile(null, bytes.toByteArray());
          dexes.add(dex);
          entries.add("apk[" + archiveIndex + "]/" + entry.getName());
          for (ClassDef cls : dex.getClasses()) {
            guard(cancelled, started);
            supers.put(cls.getType(), cls.getSuperclass());
            Set<String> implemented = new LinkedHashSet<>();
            for (CharSequence implementedType : cls.getInterfaces()) implemented.add(implementedType.toString());
            if (!implemented.isEmpty()) interfaces.put(cls.getType(), implemented);
          }
        }
      }
      archiveIndex++;
    }
    if (dexes.isEmpty()) throw new ScanStopped("no_dex");
    List<Map<String, Object>> results = new ArrayList<>();
    Map<String, List<Map<String, Object>>> hits = new HashMap<>();
    Set<String> stringSeen = new HashSet<>();
    int[] instructionBudget = {512};
    int[] activityBudget = {128};
    int methods = 0, instructions = 0;
    for (int d = 0; d < dexes.size(); d++) {
      progress.update("Finding API references", d + 1, dexes.size());
      for (ClassDef cls : dexes.get(d).getClasses()) {
        guard(cancelled, started);
        for (Method method : cls.getMethods()) {
          MethodImplementation impl = method.getImplementation();
          if (impl == null) continue;
          methods++;
          int offset = 0;
          // Debug positions are optional; never invent a Java source line.
          TreeMap<Integer, Integer> lines = new TreeMap<>();
          for (DebugItem item : impl.getDebugItems()) {
            guard(cancelled, started);
            if (item instanceof LineNumber) lines.put(item.getCodeAddress(), ((LineNumber) item).getLineNumber());
          }
          for (Instruction instruction : impl.getInstructions()) {
            if (++instructions > MAX_INSTRUCTIONS) throw new ScanStopped("instruction_limit");
            if ((instructions & 2047) == 0) guard(cancelled, started);
            if (instruction.getOpcode().name.startsWith("invoke-") && instruction instanceof ReferenceInstruction && ((ReferenceInstruction) instruction).getReference() instanceof MethodReference) {
              MethodReference target = (MethodReference) ((ReferenceInstruction) instruction).getReference();
              String cat = category(target, supers, interfaces);
              if (cat != null) {
                if (results.size() >= MAX_FINDINGS) throw new ScanStopped("finding_limit");
                String signature = key(method), targetSignature = key(target);
                Map.Entry<Integer, Integer> line = lines.floorEntry(offset);
                Map<String, Object> finding = new LinkedHashMap<>();
                finding.put("id", reportId + "-" + results.size()); finding.put("appId", reportId);
                finding.put("category", cat); finding.put("method", method.getName() + "(" + String.join("", method.getParameterTypes()) + ")");
                finding.put("owner", owner(cls.getType())); finding.put("signature", signature);
                finding.put("file", cls.getSourceFile() == null ? cls.getType() : cls.getType() + " / " + cls.getSourceFile());
                finding.put("line", line == null || line.getValue() <= 0 ? null : line.getValue()); finding.put("dexEntry", entries.get(d));
                finding.put("instructionOffset", offset); finding.put("origin", "apk");
                // Navigation-finish findings draw from a separate small budget so they cannot
                // starve licensing and process-exit findings of editable instruction rows,
                // while small methods (and the fixture edit flow) keep their rows listed.
                int[] budget = "Activity close".equals(cat) ? activityBudget : instructionBudget;
                List<Map<String, Object>> rows = listInstructions(impl, budget);
                if (!rows.isEmpty()) finding.put("instructions", rows);
                finding.put("explanation", "Static reference to " + targetSignature + ". This does not prove execution, a license failure, or a crash.");
                finding.put("evidence", "The containing method directly invokes " + targetSignature + " at DEX code-unit offset 0x" + Integer.toHexString(offset) + ".");
                finding.put("source", Arrays.asList(signature, String.format("0x%04x  %s %s", offset, instruction.getOpcode().name, targetSignature)));
                finding.put("callers", new ArrayList<Map<String, Object>>());
                finding.put("callersTruncated", false);
                results.add(finding); hits.computeIfAbsent(signature, k -> new ArrayList<>()).add(finding);
              }
            }
            if ((instruction.getOpcode().name.equals("const-string") || instruction.getOpcode().name.equals("const-string-jumbo"))
                && instruction instanceof ReferenceInstruction && ((ReferenceInstruction) instruction).getReference() instanceof StringReference) {
              String value = ((StringReference) ((ReferenceInstruction) instruction).getReference()).getString();
              String marker = licensingMarker(value);
              if (marker != null) {
                String signature = key(method);
                if (stringSeen.add(signature + "\u0000" + marker)) {
                  if (results.size() >= MAX_FINDINGS) throw new ScanStopped("finding_limit");
                  Map.Entry<Integer, Integer> line = lines.floorEntry(offset);
                  String shown = value.length() > 64 ? value.substring(0, 64) + "…" : value;
                  Map<String, Object> finding = new LinkedHashMap<>();
                  finding.put("id", reportId + "-" + results.size()); finding.put("appId", reportId);
                  finding.put("category", "Licensing"); finding.put("kind", "string");
                  finding.put("method", method.getName() + "(" + String.join("", method.getParameterTypes()) + ")");
                  finding.put("owner", owner(cls.getType())); finding.put("signature", signature);
                  finding.put("file", cls.getSourceFile() == null ? cls.getType() : cls.getType() + " / " + cls.getSourceFile());
                  finding.put("line", line == null || line.getValue() <= 0 ? null : line.getValue()); finding.put("dexEntry", entries.get(d));
                  finding.put("instructionOffset", offset); finding.put("origin", "apk");
                  List<Map<String, Object>> rows = listInstructions(impl, instructionBudget);
                  if (!rows.isEmpty()) finding.put("instructions", rows);
                  finding.put("explanation", "Const-string licensing marker (" + marker + "). Static evidence only; string presence does not prove execution or a license decision.");
                  finding.put("evidence", "The containing method loads the string \"" + shown + "\" at DEX code-unit offset 0x" + Integer.toHexString(offset) + ".");
                  finding.put("source", Arrays.asList(signature, String.format("0x%04x  const-string  \"%s\"", offset, shown)));
                  finding.put("callers", new ArrayList<Map<String, Object>>());
                  finding.put("callersTruncated", false);
                  results.add(finding);
                }
              }
            }
            offset += instruction.getCodeUnits();
          }
        }
      }
    }
    // A second pass indexes only direct callers of matched methods, with no speculative paths.
    int callerInstructions = 0;
    for (int d = 0; !hits.isEmpty() && d < dexes.size(); d++) {
      progress.update("Indexing direct callers", d + 1, dexes.size());
      for (ClassDef cls : dexes.get(d).getClasses()) {
        guard(cancelled, started);
        for (Method method : cls.getMethods()) {
          MethodImplementation impl = method.getImplementation(); if (impl == null) continue;
          int offset = 0;
          for (Instruction instruction : impl.getInstructions()) {
            if ((++callerInstructions & 2047) == 0) guard(cancelled, started);
            if (instruction.getOpcode().name.startsWith("invoke-") && instruction instanceof ReferenceInstruction && ((ReferenceInstruction) instruction).getReference() instanceof MethodReference) {
              List<Map<String, Object>> called = hits.get(key((MethodReference) ((ReferenceInstruction) instruction).getReference()));
              if (called != null) for (Map<String, Object> finding : called) {
                @SuppressWarnings("unchecked") List<Map<String, Object>> callers = (List<Map<String, Object>>) finding.get("callers");
                if (callers.size() >= 100) { finding.put("callersTruncated", true); continue; }
                Map<String, Object> caller = new LinkedHashMap<>();
                caller.put("method", key(method)); caller.put("owner", owner(cls.getType()));
                caller.put("note", entries.get(d) + " / code-unit offset 0x" + Integer.toHexString(offset) + ". Direct reference only; virtual dispatch is not resolved.");
                callers.add(caller);
              }
            }
            offset += instruction.getCodeUnits();
          }
        }
      }
    }
    guard(cancelled, started);
    Map<String, Object> output = new LinkedHashMap<>();
    output.put("findings", results); output.put("dexEntries", entries); output.put("methodsScanned", methods);
    output.put("elapsedMs", (System.nanoTime() - started) / 1_000_000L);
    output.put("limitations", Arrays.asList("Direct DEX API references only; not exhaustive control-flow or runtime tracing.", "Reflection, dynamic loading, native code and server-side decisions are not resolved. String markers are static evidence only and do not prove a license decision.", "Cryptographic checks are not analyzed. Scanning never modifies a package; changes happen only through explicit user edits in the patch engine.", "Java lines appear only when DEX debug positions exist; bytecode offsets are authoritative.", "Process and activity close APIs can represent normal navigation or affect other processes; execution is not proven.", "At most 100 direct caller sites per finding are shown; any truncation is marked."));
    progress.update("Complete", dexes.size(), dexes.size());
    return output;
  }
}
