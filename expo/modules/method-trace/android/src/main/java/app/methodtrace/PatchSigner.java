package app.methodtrace;

import com.android.apksig.ApkSigner;

import java.io.File;
import java.io.InputStream;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.cert.Certificate;
import java.security.cert.X509Certificate;
import java.util.Collections;
import java.util.List;

/**
 * Signs a patched APK with the bundled Method Trace test key so it can be installed.
 * The key is a dedicated self-signed test identity shipped inside the app; a patched
 * package is never installable over the original because the identity always differs.
 */
public final class PatchSigner {
  public static final String ALIAS = "patchkey";
  public static final char[] PASSWORD = "method-trace-test".toCharArray();
  public static final String SIGNER_NAME = "Method Trace test key";

  private PatchSigner() {}

  public static KeyStore loadKeyStore(InputStream raw) throws Exception {
    KeyStore keyStore = KeyStore.getInstance("PKCS12");
    keyStore.load(raw, PASSWORD);
    return keyStore;
  }

  public static void sign(File in, File out, KeyStore keyStore) throws Exception {
    KeyStore.PrivateKeyEntry entry = (KeyStore.PrivateKeyEntry) keyStore.getEntry(ALIAS, new KeyStore.PasswordProtection(PASSWORD));
    PrivateKey privateKey = entry.getPrivateKey();
    List<X509Certificate> certificates = Collections.singletonList((X509Certificate) entry.getCertificate());
    ApkSigner.SignerConfig signer = new ApkSigner.SignerConfig.Builder(SIGNER_NAME, privateKey, certificates).build();
    new ApkSigner.Builder(Collections.singletonList(signer))
        .setInputApk(in)
        .setOutputApk(out)
        .setMinSdkVersion(26)
        .setV1SigningEnabled(true)
        .setV2SigningEnabled(true)
        .setV3SigningEnabled(false)
        .setV4SigningEnabled(false)
        .build()
        .sign();
  }
}
