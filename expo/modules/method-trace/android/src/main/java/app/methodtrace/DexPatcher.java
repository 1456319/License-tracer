package app.methodtrace;

import org.jf.dexlib2.Opcode;
import org.jf.dexlib2.Opcodes;
import org.jf.dexlib2.dexbacked.DexBackedDexFile;
import org.jf.dexlib2.iface.ClassDef;
import org.jf.dexlib2.iface.DexFile;
import org.jf.dexlib2.iface.Method;
import org.jf.dexlib2.iface.MethodImplementation;
import org.jf.dexlib2.iface.instruction.Instruction;
import org.jf.dexlib2.iface.instruction.formats.Instruction11n;
import org.jf.dexlib2.iface.instruction.formats.Instruction21c;
import org.jf.dexlib2.iface.instruction.formats.Instruction21ih;
import org.jf.dexlib2.iface.instruction.formats.Instruction21lh;
import org.jf.dexlib2.iface.instruction.formats.Instruction21s;
import org.jf.dexlib2.iface.instruction.formats.Instruction21t;
import org.jf.dexlib2.iface.instruction.formats.Instruction22t;
import org.jf.dexlib2.iface.instruction.formats.Instruction31c;
import org.jf.dexlib2.iface.instruction.formats.Instruction31i;
import org.jf.dexlib2.iface.instruction.formats.Instruction51l;
import org.jf.dexlib2.immutable.ImmutableClassDef;
import org.jf.dexlib2.immutable.ImmutableDexFile;
import org.jf.dexlib2.immutable.ImmutableMethod;
import org.jf.dexlib2.immutable.ImmutableMethodImplementation;
import org.jf.dexlib2.immutable.instruction.ImmutableInstruction;
import org.jf.dexlib2.immutable.instruction.ImmutableInstruction10x;
import org.jf.dexlib2.immutable.instruction.ImmutableInstruction11n;
import org.jf.dexlib2.immutable.instruction.ImmutableInstruction21c;
import org.jf.dexlib2.immutable.instruction.ImmutableInstruction21ih;
import org.jf.dexlib2.immutable.instruction.ImmutableInstruction21lh;
import org.jf.dexlib2.immutable.instruction.ImmutableInstruction21s;
import org.jf.dexlib2.immutable.instruction.ImmutableInstruction21t;
import org.jf.dexlib2.immutable.instruction.ImmutableInstruction22t;
import org.jf.dexlib2.immutable.instruction.ImmutableInstruction31c;
import org.jf.dexlib2.immutable.instruction.ImmutableInstruction31i;
import org.jf.dexlib2.immutable.instruction.ImmutableInstruction51l;
import org.jf.dexlib2.immutable.reference.ImmutableStringReference;
import org.jf.dexlib2.writer.io.MemoryDataStore;
import org.jf.dexlib2.writer.pool.DexPool;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.zip.CRC32;
import java.util.zip.DeflaterOutputStream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * Applies explicit user edits to DEX bytecode of a single APK and rebuilds it.
 *
 * Only three size-preserving edit kinds exist, so every other code-unit offset in the
 * file stays valid: re-value a constant, replace an API call with nops, or invert a
 * conditional comparison. The rebuilt DEX is written by dexlib2 (checksums, maps and
 * string indices recomputed), the APK is re-zipped without the old signature, and the
 * caller must sign the result before installation. Writing the file is followed by an
 * internal re-parse, and the caller is expected to run a fresh read-only scan of the
 * output as the user-visible verification step.
 */
public final class DexPatcher {
  public static final int MAX_EDITS = 16;
  public static final int MAX_STRING_CHARS = 512;
  private static final long MAX_DEX = 32L * 1024 * 1024;

  /** Thrown with a stable machine code the UI maps to a readable message. */
  public static final class PatchError extends IOException {
    public final String code;
    public PatchError(String code, String message) { super(message); this.code = code; }
  }

  /** One requested change. Value is a decimal/0x numeric string, or replacement text for const-string. */
  public static final class Edit {
    public final String id, dexEntry, owner, signature, op, value;
    public final int instructionOffset;
    public Edit(String id, String dexEntry, String owner, String signature, int instructionOffset, String op, String value) {
      this.id = id; this.dexEntry = dexEntry; this.owner = owner; this.signature = signature;
      this.instructionOffset = instructionOffset; this.op = op; this.value = value;
    }
  }

  private static final Map<String, Opcode> FLIPPED_BRANCH = buildFlippedBranches();

  private static Map<String, Opcode> buildFlippedBranches() {
    Map<String, Opcode> map = new HashMap<>();
    String[][] pairs = {
        {"if-eqz", "IF_NEZ"}, {"if-nez", "IF_EQZ"}, {"if-eq", "IF_NE"}, {"if-ne", "IF_EQ"},
        {"if-ltz", "IF_GEZ"}, {"if-gez", "IF_LTZ"}, {"if-gtz", "IF_LEZ"}, {"if-lez", "IF_GTZ"},
        {"if-lt", "IF_GE"}, {"if-ge", "IF_LT"}, {"if-gt", "IF_LE"}, {"if-le", "IF_GT"}};
    for (String[] pair : pairs) map.put(pair[0], Opcode.valueOf(pair[1]));
    return map;
  }

  // ------------------------------------------------------------------ APK layer

  /** Rewrites the APK with patched DEX entries and without old signatures. Returns applied-edit summaries. */
  public static Map<String, Object> patchApk(File in, File out, List<Edit> edits, AtomicBoolean cancelled) throws IOException {
    if (edits.isEmpty() || edits.size() > MAX_EDITS)
      throw new PatchError("patch_limit", "A patch needs 1 to " + MAX_EDITS + " edits.");
    Map<String, List<Edit>> byDex = new HashMap<>();
    for (Edit edit : edits) {
      if (!edit.dexEntry.startsWith("apk[0]/"))
        throw new PatchError("unsupported_archive", "Only a single APK file can be patched; split packages are not supported.");
      String entryName = edit.dexEntry.substring("apk[0]/".length());
      if (!entryName.matches("classes([2-9]|[1-9][0-9]+)?\\.dex"))
        throw new PatchError("edit_not_found", "The edit names an unknown DEX entry.");
      byDex.computeIfAbsent(entryName, k -> new ArrayList<>()).add(edit);
    }
    List<Map<String, Object>> applied = new ArrayList<>();
    List<ZipSource> sources = new ArrayList<>();
    try (ZipFile zip = new ZipFile(in)) {
      for (Enumeration<? extends ZipEntry> files = zip.entries(); files.hasMoreElements(); ) {
        if (cancelled.get()) throw new DexScanner.ScanStopped("cancelled");
        ZipEntry entry = files.nextElement();
        if (isSignatureFile(entry.getName())) continue;
        byte[] data = readEntry(zip, entry);
        List<Edit> dexEdits = byDex.remove(entry.getName());
        if (dexEdits != null) {
          sources.add(new ZipSource(entry.getName(), false, patchDex(data, entry.getName(), dexEdits, applied)));
        } else {
          sources.add(new ZipSource(entry.getName(), entry.getMethod() == ZipEntry.STORED, data));
        }
      }
    }
    if (!byDex.isEmpty())
      throw new PatchError("edit_not_found", "A named DEX entry is not present in this package: " + byDex.keySet());
    if (sources.isEmpty()) throw new PatchError("edit_not_found", "The package has no DEX entries.");
    writeApk(out, sources);
    Map<String, Object> result = new LinkedHashMap<>();
    result.put("applied", applied);
    return result;
  }

  private static boolean isSignatureFile(String name) {
    if (!name.startsWith("META-INF/")) return false;
    String upper = name.toUpperCase();
    return upper.equals("META-INF/MANIFEST.MF") || upper.endsWith(".SF")
        || upper.endsWith(".RSA") || upper.endsWith(".DSA") || upper.endsWith(".EC");
  }

  private static byte[] readEntry(ZipFile zip, ZipEntry entry) throws IOException {
    try (InputStream input = zip.getInputStream(entry)) {
      ByteArrayOutputStream bytes = new ByteArrayOutputStream();
      byte[] buffer = new byte[16384];
      for (int n; (n = input.read(buffer)) != -1; ) bytes.write(buffer, 0, n);
      return bytes.toByteArray();
    }
  }

  // Minimal ZIP writer so STORED entries (resources.arsc) keep 4-byte alignment after patching.
  private static final class ZipSource {
    final String name; final boolean stored; final byte[] data; final long crc;
    ZipSource(String name, boolean stored, byte[] data) {
      this.name = name; this.stored = stored; this.data = data;
      CRC32 crc32 = new CRC32();
      crc32.update(data);
      this.crc = crc32.getValue();
    }
  }

  private static void writeApk(File out, List<ZipSource> sources) throws IOException {
    int dosTime = 0;
    int dosDate = (46 << 9) | (1 << 5) | 1; // 2026-01-01
    ByteArrayOutputStream body = new ByteArrayOutputStream();
    List<long[]> central = new ArrayList<>();
    List<byte[]> centralNames = new ArrayList<>();
    CountingOutputStream output = new CountingOutputStream(body);
    for (ZipSource source : sources) {
      byte[] data = source.data;
      int method = source.stored ? ZipEntry.STORED : ZipEntry.DEFLATED;
      if (!source.stored) {
        ByteArrayOutputStream deflated = new ByteArrayOutputStream();
        // ZIP entries carry raw deflate streams, not zlib-wrapped ones.
        try (DeflaterOutputStream compressor = new DeflaterOutputStream(deflated, new java.util.zip.Deflater(-1, true))) {
          compressor.write(data);
        }
        data = deflated.toByteArray();
      }
      long offset = output.count;
      byte[] nameBytes = source.name.getBytes(StandardCharsets.UTF_8);
      // Data begins at offset + 30 (fixed local header) + name; pad the extra field so it lands 4-aligned.
      int pad = source.stored ? (int) ((4 - ((offset + 30 + nameBytes.length) % 4)) % 4) : 0;
      output.write(u32(0x04034b50)); output.write(u16(20)); output.write(u16(0x0800));
      output.write(u16(method)); output.write(u16(dosTime)); output.write(u16(dosDate));
      output.write(u32(source.crc));
      output.write(u32(data.length)); output.write(u32(source.data.length));
      output.write(u16(nameBytes.length)); output.write(u16(pad));
      output.write(nameBytes);
      for (int i = 0; i < pad; i++) output.write(0);
      output.write(data);
      central.add(new long[]{offset, source.crc, data.length, source.data.length, method, nameBytes.length});
      centralNames.add(nameBytes);
    }
    long centralStart = output.count;
    for (int i = 0; i < central.size(); i++) {
      long[] row = central.get(i);
      output.write(u32(0x02014b50)); output.write(u16(20)); output.write(u16(20)); output.write(u16(0x0800));
      output.write(u16((int) row[4])); output.write(u16(dosTime)); output.write(u16(dosDate));
      output.write(u32(row[1])); output.write(u32(row[2])); output.write(u32(row[3]));
      output.write(u16((int) row[5])); output.write(u16(0)); output.write(u16(0)); output.write(u16(0)); output.write(u16(0));
      output.write(u32(0)); output.write(u32(row[0]));
      output.write(centralNames.get(i));
    }
    long centralSize = output.count - centralStart;
    output.write(u32(0x06054b50)); output.write(u16(0)); output.write(u16(0));
    output.write(u16(central.size())); output.write(u16(central.size()));
    output.write(u32(centralSize)); output.write(u32(centralStart)); output.write(u16(0));
    output.close();
    try (OutputStream file = new FileOutputStream(out)) {
      body.writeTo(file);
    }
  }

  private static byte[] u16(int v) { return new byte[]{(byte) v, (byte) (v >>> 8)}; }

  private static byte[] u32(long v) {
    return new byte[]{(byte) v, (byte) (v >>> 8), (byte) (v >>> 16), (byte) (v >>> 24)};
  }

  private static final class CountingOutputStream extends OutputStream {
    private final OutputStream target;
    long count;

    CountingOutputStream(OutputStream target) { this.target = target; }

    @Override public void write(int b) throws IOException { target.write(b); count++; }

    @Override public void write(byte[] b, int off, int len) throws IOException { target.write(b, off, len); count += len; }
  }

  // ------------------------------------------------------------------ DEX layer

  /**
   * Applies edits to one DEX image and re-serializes it. Appends a summary of each applied
   * edit to appliedOut and re-verifies the written bytes before returning.
   */
  public static byte[] patchDex(byte[] dexBytes, String dexName, List<Edit> edits, List<Map<String, Object>> appliedOut) throws IOException {
    if (dexBytes.length > MAX_DEX) throw new PatchError("dex_limit", "This DEX exceeds the 32 MB patch limit.");
    Map<String, Edit> unique = new HashMap<>();
    for (Edit edit : edits) {
      if (unique.put(edit.signature + "@" + edit.instructionOffset, edit) != null)
        throw new PatchError("invalid_edit", "Two edits target the same instruction.");
    }
    DexBackedDexFile dex = new DexBackedDexFile((Opcodes) null, dexBytes);
    Map<String, ClassDef> classes = new HashMap<>();
    for (ClassDef def : dex.getClasses()) classes.put(def.getType(), def);

    // class type -> plan: signature -> {edit, replacement, before, after, expected opcode name}
    Map<String, Map<String, List<Object[]>>> plan = new HashMap<>();
    // edit id -> {expected opcode name, expected caption}; not consumed by the rebuild.
    Map<String, String[]> checks = new HashMap<>();
    for (Edit edit : edits) {
      Object[] located = locate(classes, edit);
      Method method = (Method) located[0];
      MethodImplementation impl = method.getImplementation();
      if (impl == null) throw new PatchError("edit_not_found", "The edited method has no code: " + edit.signature);
      Instruction target = (Instruction) located[1];
      List<ImmutableInstruction> replacement = replacementFor(edit, target);
      long targetUnits = target.getCodeUnits(), afterUnits = 0;
      for (ImmutableInstruction i : replacement) afterUnits += i.getCodeUnits();
      if (afterUnits != targetUnits)
        throw new PatchError("edit_unsupported", "The edit would change code size; only size-preserving edits are supported.");
      plan.computeIfAbsent(method.getDefiningClass(), k -> new HashMap<>())
          .computeIfAbsent(signatureOf(method), k -> new ArrayList<>())
          .add(new Object[]{edit, replacement,
              DexText.describe(target, edit.instructionOffset),
              DexText.describe(replacement.get(0), edit.instructionOffset),
              replacement.get(0).getOpcode().name});
      checks.put(edit.id, new String[]{replacement.get(0).getOpcode().name,
          DexText.describe(replacement.get(0), edit.instructionOffset)});
    }

    List<ClassDef> rebuilt = new ArrayList<>();
    for (ClassDef def : dex.getClasses()) {
      Map<String, List<Object[]>> methodPlan = plan.get(def.getType());
      if (methodPlan == null) { rebuilt.add(def); continue; }
      rebuilt.add(new ImmutableClassDef(def.getType(), def.getAccessFlags(), def.getSuperclass(), def.getInterfaces(),
          def.getSourceFile(), def.getAnnotations(), def.getStaticFields(), def.getInstanceFields(),
          rebuildMethods(def.getDirectMethods(), methodPlan, appliedOut),
          rebuildMethods(def.getVirtualMethods(), methodPlan, appliedOut)));
      if (!methodPlan.isEmpty()) throw new PatchError("edit_not_found", "A planned method disappeared during rebuild.");
    }
    DexFile modified = new ImmutableDexFile(dex.getOpcodes(), rebuilt);
    MemoryDataStore store = new MemoryDataStore();
    try {
      DexPool.writeTo(store, modified);
    } catch (RuntimeException error) {
      throw new PatchError("patch_failed", "The edited DEX could not be written: " + error.getMessage());
    }
    byte[] result = store.getData();
    verify(dexName, result, edits, checks);
    return result;
  }

  /** Rebuilds one method list, swapping planned instruction replacements in and summarizing them. */
  private static List<Method> rebuildMethods(Iterable<? extends Method> originals,
      Map<String, List<Object[]>> methodPlan, List<Map<String, Object>> appliedOut) throws PatchError {
    List<Method> methods = new ArrayList<>();
    for (Method method : originals) {
      List<Object[]> changes = methodPlan.remove(signatureOf(method));
      if (changes == null) { methods.add(method); continue; }
      MethodImplementation impl = method.getImplementation();
      Map<Integer, List<ImmutableInstruction>> replacements = new HashMap<>();
      for (Object[] change : changes) {
        Edit edit = (Edit) change[0];
        @SuppressWarnings("unchecked") List<ImmutableInstruction> swap = (List<ImmutableInstruction>) change[1];
        replacements.put(edit.instructionOffset, swap);
      }
      List<ImmutableInstruction> instructions = new ArrayList<>();
      int offset = 0;
      for (Instruction instruction : impl.getInstructions()) {
        List<ImmutableInstruction> swap = replacements.remove(offset);
        if (swap == null) instructions.add(ImmutableInstruction.of(instruction));
        else instructions.addAll(swap);
        offset += instruction.getCodeUnits();
      }
      if (!replacements.isEmpty())
        throw new PatchError("edit_not_found", "An edit offset no longer matches an instruction boundary.");
      ImmutableMethodImplementation newImpl = new ImmutableMethodImplementation(
          impl.getRegisterCount(), instructions, impl.getTryBlocks(), impl.getDebugItems());
      methods.add(new ImmutableMethod(method.getDefiningClass(), method.getName(), method.getParameters(),
          method.getReturnType(), method.getAccessFlags(), method.getAnnotations(), method.getHiddenApiRestrictions(), newImpl));
      for (Object[] change : changes) {
        Edit edit = (Edit) change[0];
        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("id", edit.id); summary.put("op", edit.op); summary.put("dexEntry", edit.dexEntry);
        summary.put("method", edit.signature); summary.put("offset", edit.instructionOffset);
        summary.put("before", change[2]); summary.put("after", change[3]);
        appliedOut.add(summary);
      }
    }
    return methods;
  }

  /** Re-parses the written DEX and confirms every edit landed exactly as planned. */
  private static void verify(String dexName, byte[] result, List<Edit> edits, Map<String, String[]> checks) throws IOException {
    DexBackedDexFile dex = new DexBackedDexFile((Opcodes) null, result);
    Map<String, ClassDef> classes = new HashMap<>();
    for (ClassDef def : dex.getClasses()) classes.put(def.getType(), def);
    for (Edit edit : edits) {
      Instruction now;
      try {
        now = (Instruction) locate(classes, edit)[1];
      } catch (PatchError error) {
        throw new PatchError("patch_failed", "Verification failed: " + error.getMessage());
      }
      String[] expected = checks.get(edit.id);
      String after = DexText.describe(now, edit.instructionOffset);
      if (expected == null || !now.getOpcode().name.equals(expected[0]) || !after.equals(expected[1])) {
        throw new PatchError("patch_failed", "Verification failed for " + edit.signature
            + " at 0x" + Integer.toHexString(edit.instructionOffset) + " in " + dexName + ".");
      }
    }
  }

  /** Finds the class, method and exact instruction an edit points at. */
  private static Object[] locate(Map<String, ClassDef> classes, Edit edit) throws PatchError {
    String signature = edit.signature;
    int arrow = signature.indexOf("->");
    if (arrow <= 0) throw new PatchError("invalid_edit", "The edit signature is malformed.");
    String owner = signature.substring(0, arrow);
    ClassDef def = classes.get(owner);
    if (def == null || !owner.equals(edit.owner))
      throw new PatchError("edit_not_found", "The edited class is not present: " + owner);
    String rest = signature.substring(arrow + 2);
    int paren = rest.indexOf('(');
    if (paren < 0) throw new PatchError("invalid_edit", "The edit signature is malformed.");
    String name = rest.substring(0, paren);
    String expected = rest.substring(paren);
    Method found = null;
    for (Method method : def.getMethods()) {
      if (!method.getName().equals(name)) continue;
      StringBuilder proto = new StringBuilder("(");
      for (CharSequence parameter : method.getParameterTypes()) proto.append(parameter);
      proto.append(')').append(method.getReturnType());
      if (proto.toString().equals(expected)) { found = method; break; }
    }
    if (found == null) throw new PatchError("edit_not_found", "The edited method is not present: " + signature);
    MethodImplementation impl = found.getImplementation();
    if (impl != null) {
      int offset = 0;
      for (Instruction instruction : impl.getInstructions()) {
        if (offset == edit.instructionOffset) return new Object[]{found, instruction};
        offset += instruction.getCodeUnits();
      }
    }
    throw new PatchError("edit_not_found", "No instruction starts at offset 0x" + Integer.toHexString(edit.instructionOffset)
        + " in " + signature + ".");
  }

  private static String signatureOf(Method method) {
    StringBuilder s = new StringBuilder(method.getDefiningClass()).append("->").append(method.getName()).append('(');
    for (CharSequence type : method.getParameterTypes()) s.append(type);
    return s.append(')').append(method.getReturnType()).toString();
  }

  private static List<ImmutableInstruction> replacementFor(Edit edit, Instruction instruction) throws PatchError {
    Opcode opcode = instruction.getOpcode();
    String op = edit.op;
    if ("nopCall".equals(op)) {
      if (!opcode.name.startsWith("invoke-"))
        throw new PatchError("edit_unsupported", "Only invoke-kind instructions can be removed.");
      ImmutableInstruction[] nops = new ImmutableInstruction[instruction.getCodeUnits()];
      for (int i = 0; i < nops.length; i++) nops[i] = new ImmutableInstruction10x(Opcode.NOP);
      return Arrays.asList(nops);
    }
    if ("flipBranch".equals(op)) {
      Opcode flipped = FLIPPED_BRANCH.get(opcode.name);
      if (flipped == null) throw new PatchError("edit_unsupported", "Only conditional comparisons can be inverted.");
      if (instruction instanceof Instruction21t)
        return Arrays.asList((ImmutableInstruction) new ImmutableInstruction21t(flipped,
            ((Instruction21t) instruction).getRegisterA(), ((Instruction21t) instruction).getCodeOffset()));
      if (instruction instanceof Instruction22t)
        return Arrays.asList((ImmutableInstruction) new ImmutableInstruction22t(flipped,
            ((Instruction22t) instruction).getRegisterA(), ((Instruction22t) instruction).getRegisterB(),
            ((Instruction22t) instruction).getCodeOffset()));
      throw new PatchError("edit_unsupported", "This comparison format cannot be inverted.");
    }
    if ("setValue".equals(op)) {
      if (instruction instanceof Instruction11n) { // const/4
        require(opcode == Opcode.CONST_4, "Only const/4 fits this slot.");
        long value = parseNumber(edit.value);
        require(value >= -8 && value <= 7, "const/4 holds -8 through 7.");
        return Arrays.asList((ImmutableInstruction) new ImmutableInstruction11n(opcode, ((Instruction11n) instruction).getRegisterA(), (int) value));
      }
      if (instruction instanceof Instruction21s) { // const/16, const-wide/16
        require(opcode == Opcode.CONST_16 || opcode == Opcode.CONST_WIDE_16, "Unexpected instruction in a 16-bit literal slot.");
        long value = parseNumber(edit.value);
        require(value >= -32768 && value <= 32767, "This slot holds -32768 through 32767.");
        return Arrays.asList((ImmutableInstruction) new ImmutableInstruction21s(opcode, ((Instruction21s) instruction).getRegisterA(), (int) value));
      }
      if (instruction instanceof Instruction21ih) { // const/high16
        require(opcode == Opcode.CONST_HIGH16, "Unexpected instruction in a high-16 literal slot.");
        long value = parseNumber(edit.value);
        require((value & 0xFFFFL) == 0 && value <= 0x7FFFFFFFL && value >= 0xFFFFFFFF80000000L,
            "const/high16 needs a 32-bit multiple of 0x10000.");
        return Arrays.asList((ImmutableInstruction) new ImmutableInstruction21ih(opcode, ((Instruction21ih) instruction).getRegisterA(), (int) (value >>> 16)));
      }
      if (instruction instanceof Instruction21lh) { // const-wide/high16
        require(opcode == Opcode.CONST_WIDE_HIGH16, "Unexpected instruction in a wide high-16 slot.");
        long value = parseNumber(edit.value);
        require((value & 0xFFFFFFFFL) == 0, "const-wide/high16 needs a multiple of 0x100000000.");
        return Arrays.asList((ImmutableInstruction) new ImmutableInstruction21lh(opcode, ((Instruction21lh) instruction).getRegisterA(), (int) (value >>> 48)));
      }
      if (instruction instanceof Instruction31i) { // const, const-wide/32
        require(opcode == Opcode.CONST || opcode == Opcode.CONST_WIDE_32, "Unexpected instruction in a 32-bit literal slot.");
        long value = parseNumber(edit.value);
        require(value <= 0x7FFFFFFFL && value >= 0xFFFFFFFF80000000L, "This slot holds a 32-bit value.");
        return Arrays.asList((ImmutableInstruction) new ImmutableInstruction31i(opcode, ((Instruction31i) instruction).getRegisterA(), (int) value));
      }
      if (instruction instanceof Instruction51l) { // const-wide
        require(opcode == Opcode.CONST_WIDE, "Unexpected instruction in a 64-bit literal slot.");
        return Arrays.asList((ImmutableInstruction) new ImmutableInstruction51l(opcode, ((Instruction51l) instruction).getRegisterA(), parseNumber(edit.value)));
      }
      if (instruction instanceof Instruction21c && opcode == Opcode.CONST_STRING) { // const-string
        String text = edit.value == null ? "" : edit.value;
        require(!text.isEmpty() && text.length() <= MAX_STRING_CHARS, "Replacement text must be 1-512 characters.");
        return Arrays.asList((ImmutableInstruction) new ImmutableInstruction21c(opcode, ((Instruction21c) instruction).getRegisterA(), new ImmutableStringReference(text)));
      }
      if (instruction instanceof Instruction31c && opcode == Opcode.CONST_STRING_JUMBO) { // const-string/jumbo
        String text = edit.value == null ? "" : edit.value;
        require(!text.isEmpty() && text.length() <= MAX_STRING_CHARS, "Replacement text must be 1-512 characters.");
        return Arrays.asList((ImmutableInstruction) new ImmutableInstruction31c(opcode, ((Instruction31c) instruction).getRegisterA(), new ImmutableStringReference(text)));
      }
      throw new PatchError("edit_unsupported", "This instruction kind cannot be re-valued: " + opcode.name + ".");
    }
    throw new PatchError("invalid_edit", "Unknown edit kind: " + op + ".");
  }

  private static void require(boolean condition, String message) throws PatchError {
    if (!condition) throw new PatchError("value_out_of_range", message);
  }

  private static long parseNumber(String raw) throws PatchError {
    try {
      String s = raw == null ? "" : raw.trim();
      if (s.startsWith("0x") || s.startsWith("0X")) return Long.parseLong(s.substring(2), 16);
      if (s.startsWith("-0x") || s.startsWith("-0X")) return -Long.parseLong(s.substring(3), 16);
      return Long.parseLong(s);
    } catch (NumberFormatException error) {
      throw new PatchError("value_invalid", "The new value is not a number: " + raw);
    }
  }
}
