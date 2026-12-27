package app.methodtrace.fixture;

import android.app.Activity;
import android.content.*;
import android.content.pm.*;
import android.database.Cursor;
import android.net.Uri;
import android.os.*;
import java.io.*;
import java.util.List;

/** A separate UID reproduces MP Manager's public file-menu contract with its own APK. */
public final class PluginSender extends Activity {
  private static final String MP = "io.github.abdurazaaqmohammed.MPManager.";
  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    Intent action = new Intent(MP + "action.FILE_MENU").addCategory(Intent.CATEGORY_DEFAULT)
        .setPackage(getIntent().getStringExtra("target"));
    List<ResolveInfo> plugins = getPackageManager().queryIntentActivities(action, PackageManager.GET_META_DATA);
    if (plugins.size() != 1) throw new AssertionError("Missing or ambiguous plugin");
    ActivityInfo plugin = plugins.get(0).activityInfo;
    Bundle meta = plugin.metaData;
    if (!"methodtrace.inspect".equals(meta.getString(MP + "PLUGIN_ID")) ||
        !"Inspect with Method Trace".equals(meta.getString(MP + "TITLE")) ||
        !"Fixture.apk".matches(meta.getString(MP + "FILE_PATTERN")) ||
        "Fixture.zip".matches(meta.getString(MP + "FILE_PATTERN"))) throw new AssertionError("File metadata mismatch");
    String path = getIntent().getBooleanExtra("stall", false) ? "Stall.apk" : "Fixture.apk";
    Uri apk = Uri.parse("content://app.methodtrace.fixture.input/" + path);
    ClipData clip = ClipData.newRawUri("Fixture", apk);
    if (getIntent().getBooleanExtra("multiple", false)) clip.addItem(new ClipData.Item(apk));
    action.setClassName(plugin.packageName, plugin.name);
    action.setData(apk);
    action.setClipData(clip);
    action.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
    startActivityForResult(action, 1);
  }

  @Override protected void onActivityResult(int request, int result, Intent data) {
    finish();
  }

  public static final class Source extends ContentProvider {
    public boolean onCreate() { return true; }
    public String getType(Uri uri) { return "application/vnd.android.package-archive"; }
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
      if ("r".equals(mode) && "/Stall.apk".equals(uri.getPath())) {
        try {
          ParcelFileDescriptor[] pipe = ParcelFileDescriptor.createPipe();
          new Thread(() -> {
            // Keep the read pending until well after the test cancels the import.
            try { Thread.sleep(120_000); } catch (InterruptedException ignored) { }
            try { pipe[1].close(); } catch (IOException ignored) { }
          }).start();
          return pipe[0];
        } catch (IOException e) { throw new FileNotFoundException(e.toString()); }
      }
      if (!"r".equals(mode) || !"/Fixture.apk".equals(uri.getPath())) throw new FileNotFoundException();
      return ParcelFileDescriptor.open(new File(getContext().getApplicationInfo().sourceDir), ParcelFileDescriptor.MODE_READ_ONLY);
    }
    public Cursor query(Uri uri, String[] columns, String selection, String[] args, String sort) {
      throw new UnsupportedOperationException("Deliberately missing display metadata");
    }
    public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
    public int update(Uri uri, ContentValues values, String selection, String[] args) { return 0; }
    public int delete(Uri uri, String selection, String[] args) { return 0; }
  }
}
