package app.methodtrace;

import org.jf.dexlib2.AccessFlags;
import org.jf.dexlib2.Opcodes;
import org.jf.dexlib2.Opcode;
import org.jf.dexlib2.dexbacked.DexBackedDexFile;
import org.jf.dexlib2.iface.ClassDef;
import org.jf.dexlib2.iface.Method;
import org.jf.dexlib2.iface.MethodImplementation;
import org.jf.dexlib2.iface.instruction.Instruction;
import org.jf.dexlib2.immutable.ImmutableClassDef;
import org.jf.dexlib2.immutable.ImmutableDexFile;
import org.jf.dexlib2.immutable.ImmutableMethod;
import org.jf.dexlib2.immutable.ImmutableMethodImplementation;
import org.jf.dexlib2.immutable.instruction.ImmutableInstruction;
import org.jf.dexlib2.immutable.instruction.ImmutableInstruction10x;
import org.jf.dexlib2.immutable.instruction.ImmutableInstruction11n;
import org.jf.dexlib2.immutable.instruction.ImmutableInstruction11x;
import org.jf.dexlib2.immutable.instruction.ImmutableInstruction21c;
import org.jf.dexlib2.immutable.instruction.ImmutableInstruction21t;
import org.jf.dexlib2.immutable.instruction.ImmutableInstruction35c;
import org.jf.dexlib2.immutable.reference.ImmutableMethodReference;
import org.jf.dexlib2.immutable.reference.ImmutableStringReference;
import org.jf.dexlib2.writer.io.MemoryDataStore;
import org.jf.dexlib2.writer.pool.DexPool;
import org.junit.Test;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

/** Exercises the patch engine against DEX bytes it builds itself and a hand-made APK zip. */
public class DexPatcherTest {
  private static final String TYPE = "Ltest/Fixture;";

  private static byte[] buildDex() throws IOException {
    List<ImmutableInstruction> close = Arrays.asList(
        new ImmutableInstruction35c(Opcode.INVOKE_VIRTUAL, 1, 0, 0, 0, 0, 0,
            new ImmutableMethodReference("Landroid/app/Activity;", "finish", Collections.emptyList(), "V")),
        new ImmutableInstruction10x(Opcode.RETURN_VOID));
    List<ImmutableInstruction> check = Arrays.asList(
        new ImmutableInstruction11n(Opcode.CONST_4, 0, 0),
        new ImmutableInstruction11x(Opcode.RETURN, 0));
    List<ImmutableInstruction> gate = Arrays.asList(
        new ImmutableInstruction21t(Opcode.IF_EQZ, 0, 3),
        new ImmutableInstruction11n(Opcode.CONST_4, 1, 1),
        new ImmutableInstruction10x(Opcode.RETURN_VOID));
    List<ImmutableInstruction> label = Arrays.asList(
        new ImmutableInstruction21c(Opcode.CONST_STRING, 0, new ImmutableStringReference("abc")),
        new ImmutableInstruction10x(Opcode.RETURN_VOID));
    ImmutableMethod closeMethod = new ImmutableMethod(TYPE, "close", Collections.emptyList(), "V",
        AccessFlags.PUBLIC.getValue(), Collections.emptySet(), Collections.emptySet(),
        new ImmutableMethodImplementation(1, close, Collections.emptyList(), Collections.emptyList()));
    ImmutableMethod checkMethod = new ImmutableMethod(TYPE, "check", Collections.emptyList(), "I",
        AccessFlags.PUBLIC.getValue(), Collections.emptySet(), Collections.emptySet(),
        new ImmutableMethodImplementation(1, check, Collections.emptyList(), Collections.emptyList()));
    ImmutableMethod gateMethod = new ImmutableMethod(TYPE, "gate", Collections.emptyList(), "V",
        AccessFlags.PUBLIC.getValue(), Collections.emptySet(), Collections.emptySet(),
        new ImmutableMethodImplementation(2, gate, Collections.emptyList(), Collections.emptyList()));
    ImmutableMethod labelMethod = new ImmutableMethod(TYPE, "label", Collections.emptyList(), "V",
        AccessFlags.PUBLIC.getValue(), Collections.emptySet(), Collections.emptySet(),
        new ImmutableMethodImplementation(1, label, Collections.emptyList(), Collections.emptyList()));
    ImmutableClassDef def = new ImmutableClassDef(TYPE, AccessFlags.PUBLIC.getValue(), "Ljava/lang/Object;",
        Collections.<String>emptyList(), "Fixture.java", Collections.<org.jf.dexlib2.iface.Annotation>emptySet(),
        Collections.<org.jf.dexlib2.iface.Field>emptyList(), Collections.<org.jf.dexlib2.iface.Field>emptyList(),
        Collections.<org.jf.dexlib2.iface.Method>emptyList(), Arrays.asList(closeMethod, checkMethod, gateMethod, labelMethod));
    MemoryDataStore store = new MemoryDataStore();
    DexPool.writeTo(store, new ImmutableDexFile(Opcodes.getDefault(), Collections.singletonList(def)));
    return store.getData();
  }

  private static DexPatcher.Edit edit(String op, String signature, int offset, String value) {
    return new DexPatcher.Edit("edit-" + offset + "-" + op, "apk[0]/classes.dex", TYPE, signature, offset, op, value);
  }

  private static Instruction instructionAt(byte[] dex, String method, int offset) throws IOException {
    DexBackedDexFile parsed = new DexBackedDexFile((Opcodes) null, dex);
    for (ClassDef def : parsed.getClasses()) {
      if (!def.getType().equals(TYPE)) continue;
      for (Method candidate : def.getMethods()) {
        if (!candidate.getName().equals(method)) continue;
        MethodImplementation impl = candidate.getImplementation();
        int at = 0;
        for (Instruction instruction : impl.getInstructions()) {
          if (at == offset) return instruction;
          at += instruction.getCodeUnits();
        }
      }
    }
    throw new AssertionError("instruction not found");
  }

  private static long adler32(byte[] data) {
    long a = 1, b = 0;
    for (int i = 0; i < data.length; i++) {
      a = (a + (data[i] & 0xff)) % 65521;
      b = (b + a) % 65521;
    }
    return (b << 16) | a;
  }

  @Test
  public void setValueChangesConstAndKeepsChecksumsValid() throws IOException {
    byte[] original = buildDex();
    List<Map<String, Object>> applied = new ArrayList<>();
    byte[] patched = DexPatcher.patchDex(original, "classes.dex",
        Collections.singletonList(edit("setValue", TYPE + "->check()I", 0, "7")), applied);
    assertEquals(1, applied.size());
    assertEquals("const/4 0x0 (0)", applied.get(0).get("before"));
    assertEquals("const/4 0x7 (7)", applied.get(0).get("after"));
    Instruction now = instructionAt(patched, "check", 0);
    assertEquals("const/4", now.getOpcode().name);
    org.jf.dexlib2.iface.instruction.formats.Instruction11n literal =
        (org.jf.dexlib2.iface.instruction.formats.Instruction11n) now;
    assertEquals(7, literal.getNarrowLiteral());
    // dexlib2 rewrote the header: the stored checksum must match Adler-32 over the bytes after the field.
    assertEquals(adler32(Arrays.copyOfRange(patched, 12, patched.length)), readAdler(patched));
  }

  @Test
  public void nopCallReplacesInvokeWithoutShiftingOffsets() throws IOException {
    byte[] original = buildDex();
    byte[] patched = DexPatcher.patchDex(original, "classes.dex",
        Collections.singletonList(edit("nopCall", TYPE + "->close()V", 0, null)), new ArrayList<>());
    // invoke-virtual spans 3 code units; it becomes three 1-unit nops, so every later offset is unchanged.
    assertEquals("nop", instructionAt(patched, "close", 0).getOpcode().name);
    assertEquals("nop", instructionAt(patched, "close", 1).getOpcode().name);
    assertEquals("nop", instructionAt(patched, "close", 2).getOpcode().name);
    assertEquals("return-void", instructionAt(patched, "close", 3).getOpcode().name);
  }

  @Test
  public void flipBranchInvertsComparison() throws IOException {
    byte[] patched = DexPatcher.patchDex(buildDex(), "classes.dex",
        Collections.singletonList(edit("flipBranch", TYPE + "->gate()V", 0, null)), new ArrayList<>());
    assertEquals("if-nez", instructionAt(patched, "gate", 0).getOpcode().name);
  }

  @Test
  public void constStringTextIsReplaced() throws IOException {
    byte[] patched = DexPatcher.patchDex(buildDex(), "classes.dex",
        Collections.singletonList(edit("setValue", TYPE + "->label()V", 0, "xyz")), new ArrayList<>());
    org.jf.dexlib2.iface.instruction.formats.Instruction21c string =
        (org.jf.dexlib2.iface.instruction.formats.Instruction21c) instructionAt(patched, "label", 0);
    assertEquals("xyz", ((org.jf.dexlib2.iface.reference.StringReference) string.getReference()).getString());
  }

  @Test
  public void outOfRangeValueIsRejectedWithCode() throws IOException {
    try {
      DexPatcher.patchDex(buildDex(), "classes.dex",
          Collections.singletonList(edit("setValue", TYPE + "->check()I", 0, "100")), new ArrayList<>());
      fail("const/4 must reject 100");
    } catch (DexPatcher.PatchError error) {
      assertEquals("value_out_of_range", error.code);
    }
  }

  @Test
  public void missingMethodAndUnknownOffsetsAreReported() throws IOException {
    try {
      DexPatcher.patchDex(buildDex(), "classes.dex",
          Collections.singletonList(edit("setValue", TYPE + "->missing()V", 0, "1")), new ArrayList<>());
      fail("unknown method must be rejected");
    } catch (DexPatcher.PatchError error) {
      assertEquals("edit_not_found", error.code);
    }
    try {
      DexPatcher.patchDex(buildDex(), "classes.dex",
          Collections.singletonList(edit("setValue", TYPE + "->close()V", 1, "1")), new ArrayList<>());
      fail("offset 1 is inside the invoke, not an instruction boundary");
    } catch (DexPatcher.PatchError error) {
      assertEquals("edit_not_found", error.code);
    }
  }

  @Test
  public void patchedApkDropsOldSignaturesAndKeepsArsAligned() throws Exception {
    File dir = java.nio.file.Files.createTempDirectory("patch-apk").toFile();
    byte[] dex = buildDex();
    File in = new File(dir, "in.apk");
    buildSourceZip(in, dex);
    File out = new File(dir, "out.apk");
    DexPatcher.patchApk(in, out, Collections.singletonList(
        edit("setValue", TYPE + "->check()I", 0, "1")), new AtomicBoolean(false));
    try (ZipFile zip = new ZipFile(out)) {
      assertNull(zip.getEntry("META-INF/MANIFEST.MF"));
      assertNull(zip.getEntry("META-INF/CERT.RSA"));
      assertNull(zip.getEntry("META-INF/CERT.SF"));
      ZipEntry arsc = zip.getEntry("resources.arsc");
      assertTrue(arsc != null && arsc.getMethod() == ZipEntry.STORED);
      byte[] newDex = readEntry(zip, zip.getEntry("classes.dex"));
      DexBackedDexFile parsed = new DexBackedDexFile((Opcodes) null, newDex);
      assertEquals(1, parsed.getClasses().size());
      // resources.arsc stays STORED with its data start 4-byte aligned, as Android requires.
      assertTrue(dataOffset(out, "resources.arsc") % 4 == 0);
    }
  }

  @Test
  public void patchedApkSignsWithBundledTestKeyAndVerifies() throws Exception {
    File dir = java.nio.file.Files.createTempDirectory("patch-sign").toFile();
    File in = new File(dir, "in.apk");
    buildSourceZip(in, buildDex());
    File unsigned = new File(dir, "unsigned.apk");
    DexPatcher.patchApk(in, unsigned, Collections.singletonList(
        edit("nopCall", TYPE + "->close()V", 0, null)), new AtomicBoolean(false));
    // Under gradle the working directory is this module; the harness overrides the path.
    File keyStoreFile = new File(System.getProperty("patch.key", "src/main/res/raw/patch_key.p12"));
    java.security.KeyStore keyStore;
    try (java.io.FileInputStream input = new java.io.FileInputStream(keyStoreFile)) {
      keyStore = PatchSigner.loadKeyStore(input);
    }
    File signed = new File(dir, "signed.apk");
    PatchSigner.sign(unsigned, signed, keyStore);
    com.android.apksig.ApkVerifier.Result result = new com.android.apksig.ApkVerifier.Builder(signed)
        .setMinCheckedPlatformVersion(26).build().verify();
    // minSdk 26: apksig skips v1 (only needed below API 24); the v2 signature is the installable proof.
    assertTrue("patched APK must verify", result.isVerified());
    assertTrue(result.isVerifiedUsingV2Scheme());
    // The signed artifact still contains the patched instruction.
    try (ZipFile zip = new ZipFile(signed)) {
      assertEquals("nop", instructionAt(readEntry(zip, zip.getEntry("classes.dex")), "close", 0).getOpcode().name);
    }
  }

  private static void buildSourceZip(File file, byte[] dex) throws IOException {
    ByteArrayOutputStream bytes = new ByteArrayOutputStream();
    try (ZipOutputStream zip = new ZipOutputStream(bytes)) {
      zip.putNextEntry(new ZipEntry("AndroidManifest.xml"));
      zip.write("<manifest/>".getBytes(StandardCharsets.UTF_8));
      zip.closeEntry();
      ZipEntry dexEntry = new ZipEntry("classes.dex");
      zip.putNextEntry(dexEntry);
      zip.write(dex);
      zip.closeEntry();
      ZipEntry arsc = new ZipEntry("resources.arsc");
      arsc.setMethod(ZipEntry.STORED);
      arsc.setSize(11);
      arsc.setCrc(crcOf(new byte[11]));
      zip.putNextEntry(arsc);
      zip.write(new byte[11]);
      zip.closeEntry();
      zip.putNextEntry(new ZipEntry("META-INF/MANIFEST.MF"));
      zip.write("Manifest-Version: 1.0".getBytes(StandardCharsets.UTF_8));
      zip.closeEntry();
      zip.putNextEntry(new ZipEntry("META-INF/CERT.RSA"));
      zip.write("old signature".getBytes(StandardCharsets.UTF_8));
      zip.closeEntry();
    }
    Files.write(file.toPath(), bytes.toByteArray());
  }

  private static byte[] readEntry(ZipFile zip, ZipEntry entry) throws IOException {
    ByteArrayOutputStream bytes = new ByteArrayOutputStream();
    try (InputStream input = zip.getInputStream(entry)) {
      byte[] buffer = new byte[8192];
      for (int n; (n = input.read(buffer)) != -1; ) bytes.write(buffer, 0, n);
    }
    return bytes.toByteArray();
  }

  private static long crcOf(byte[] data) {
    CRC32 crc = new CRC32();
    crc.update(data);
    return crc.getValue();
  }

  /** Start offset of an entry's data: local header + 30 fixed bytes + name + extra, like zipalign computes. */
  private static long dataOffset(File zip, String name) throws IOException {
    byte[] data = Files.readAllBytes(zip.toPath());
    int cursor = data.length - 22;
    while (cursor >= 0 && readU32(data, cursor) != 0x06054b50L) cursor--;
    int entries = readU16(data, cursor + 10);
    long offset = readU32(data, cursor + 16);
    for (int i = 0; i < entries; i++) {
      if (readU32(data, (int) offset) != 0x02014b50L) throw new AssertionError("bad central directory");
      int nameLength = readU16(data, (int) offset + 28);
      String entryName = new String(data, (int) offset + 46, nameLength, StandardCharsets.UTF_8);
      if (entryName.equals(name)) {
        long local = readU32(data, (int) offset + 42);
        int localNameLength = readU16(data, (int) local + 26);
        int localExtraLength = readU16(data, (int) local + 28);
        return local + 30 + localNameLength + localExtraLength;
      }
      offset += 46 + nameLength + readU16(data, (int) offset + 30) + readU16(data, (int) offset + 32);
    }
    throw new AssertionError("entry not found: " + name);
  }

  private static int readU16(byte[] data, int at) { return (data[at] & 0xff) | ((data[at + 1] & 0xff) << 8); }

  private static long readU32(byte[] data, int at) {
    return (data[at] & 0xffL) | ((data[at + 1] & 0xffL) << 8) | ((data[at + 2] & 0xffL) << 16) | ((data[at + 3] & 0xffL) << 24);
  }

  private static long readAdler(byte[] dex) {
    long value = 0;
    for (int i = 0; i < 4; i++) value |= (dex[8 + i] & 0xffL) << (8 * i);
    return value;
  }
}
