#!/usr/bin/env bash
# Build a small, inert launcher app with known references. No store SDK or account is used.
set -euo pipefail
build_tools=$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)
platform=$(find "$ANDROID_HOME/platforms" -name android.jar | sort -V | tail -1)
out=${1:?supply an output directory}
mkdir -p "$out/classes"
cp "$(dirname "$0")/PluginSender.java" "$out/"
cd "$out"
cat > AndroidManifest.xml <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="app.methodtrace.fixture" android:versionCode="1" android:versionName="1.0">
  <uses-sdk android:minSdkVersion="26" android:targetSdkVersion="35"/>
  <queries><intent><action android:name="io.github.abdurazaaqmohammed.MPManager.action.FILE_MENU"/></intent></queries>
  <application android:label="AAA Trace Fixture">
    <activity android:name=".PluginSender" android:exported="true" />
    <provider android:name=".PluginSender$Source" android:authorities="app.methodtrace.fixture.input"
              android:exported="false" android:grantUriPermissions="true" />
    <activity android:name=".Fixture" android:exported="true">
      <intent-filter>
        <action android:name="android.intent.action.MAIN"/>
        <category android:name="android.intent.category.LAUNCHER"/>
      </intent-filter>
    </activity>
  </application>
</manifest>
XML
cat > Fixture.java <<'JAVA'
package app.methodtrace.fixture;
public final class Fixture extends android.app.ListActivity {
  public static int fixtureValue;
  public void onDone() { closeFixture(); }
  public void closeFixture() { fixtureValue = 1; finish(); }
}
JAVA
javac --release 8 -g -cp "$platform" -d classes Fixture.java PluginSender.java
"$build_tools/d8" --min-api 26 --lib "$platform" --output . classes/app/methodtrace/fixture/*.class
"$build_tools/aapt2" link -I "$platform" --manifest AndroidManifest.xml -o fixture-raw.apk
zip -q fixture-raw.apk classes.dex
"$build_tools/zipalign" -f 4 fixture-raw.apk fixture-aligned.apk
keytool -genkeypair -alias fixture -keystore fixture.jks -storepass android -keypass android \
  -keyalg RSA -keysize 2048 -validity 10 -dname "CN=Test Fixture"
"$build_tools/apksigner" sign --ks fixture.jks --ks-pass pass:android --out fixture.apk fixture-aligned.apk
