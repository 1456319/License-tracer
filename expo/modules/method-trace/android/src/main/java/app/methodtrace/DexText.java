package app.methodtrace;

import org.jf.dexlib2.iface.instruction.Instruction;
import org.jf.dexlib2.iface.instruction.NarrowLiteralInstruction;
import org.jf.dexlib2.iface.instruction.ReferenceInstruction;
import org.jf.dexlib2.iface.instruction.WideLiteralInstruction;
import org.jf.dexlib2.iface.instruction.formats.Instruction21t;
import org.jf.dexlib2.iface.instruction.formats.Instruction22t;
import org.jf.dexlib2.iface.reference.MethodReference;
import org.jf.dexlib2.iface.reference.StringReference;

/** Compact, lossless-enough instruction captions shared by the scanner and the patcher. */
public final class DexText {
  private DexText() {}

  public static String key(MethodReference method) {
    StringBuilder s = new StringBuilder(method.getDefiningClass()).append("->").append(method.getName()).append('(');
    for (CharSequence type : method.getParameterTypes()) s.append(type);
    return s.append(')').append(method.getReturnType()).toString();
  }

  /** One-line caption: opcode plus the operand a reviewer would need. Never multi-line. */
  public static String describe(Instruction instruction, int offset) {
    String name = instruction.getOpcode().name;
    if (instruction instanceof ReferenceInstruction) {
      Object reference = ((ReferenceInstruction) instruction).getReference();
      if (reference instanceof MethodReference) return name + " " + clip(key((MethodReference) reference), 160);
      if (reference instanceof StringReference) return name + " \"" + clip(((StringReference) reference).getString(), 64) + "\"";
      return name;
    }
    if (instruction instanceof WideLiteralInstruction) {
      long value = ((WideLiteralInstruction) instruction).getWideLiteral();
      return name + " 0x" + Long.toHexString(value) + " (" + value + ")";
    }
    if (instruction instanceof NarrowLiteralInstruction) {
      long value = ((NarrowLiteralInstruction) instruction).getNarrowLiteral();
      return name + " 0x" + Long.toHexString(value) + " (" + value + ")";
    }
    if (instruction instanceof Instruction21t) return name + " -> 0x" + Integer.toHexString(offset + ((Instruction21t) instruction).getCodeOffset());
    if (instruction instanceof Instruction22t) return name + " -> 0x" + Integer.toHexString(offset + ((Instruction22t) instruction).getCodeOffset());
    return name;
  }

  private static String clip(String text, int max) {
    return text.length() <= max ? text : text.substring(0, max - 1) + "…";
  }
}
