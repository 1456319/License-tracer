"""Exercise the packaged app against our generated fixture on a clean CI emulator."""
import glob
import json
import re
import subprocess
import time
import xml.etree.ElementTree as ET

package = json.load(open("app.json"))["expo"]["android"]["package"]


def adb(*args):
    return subprocess.check_output(["adb", *args], timeout=60, text=True).strip()


def nodes():
    try:
        adb("shell", "uiautomator", "dump", "/sdcard/window.xml")
        return list(ET.fromstring(adb("exec-out", "cat", "/sdcard/window.xml")).iter("node"))
    except (ET.ParseError, subprocess.CalledProcessError):
        return []


def find(label, tap=False, timeout=40):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        screen = nodes()
        for n in screen:
            values = [n.get("text", ""), n.get("content-desc", "")]
            if not any(label in v for v in values):
                continue
            print("Tap" if tap else "Found", label, flush=True)
            if tap:
                x, y, right, bottom = map(int, re.findall(r"\d+", n.get("bounds")))
                adb("shell", "input", "tap", str((x + right) // 2), str((y + bottom) // 2))
            return
        time.sleep(0.5)
    raise AssertionError((label, [(n.get("text"), n.get("content-desc")) for n in screen][:60]))


def launch():
    adb("shell", "am", "start", "-W", "-n", package + "/.MainActivity")


def import_file(source, name):
    path = "/sdcard/Download/" + name + ".apk"
    adb("push", source, path)
    adb("shell", "am", "broadcast", "-a", "android.intent.action.MEDIA_SCANNER_SCAN_FILE",
        "-d", "file://" + path)
    find("Import APK", tap=True)
    try:
        find(name, tap=True, timeout=8)
    except AssertionError:
        find("Show roots", tap=True)
        find("Downloads", tap=True)
        find(name, tap=True)


def test():
    [apk] = glob.glob("Method-Trace-*.apk")
    # Give the native tab bar and method actions room on small test profiles.
    adb("shell", "wm", "density", "340")
    adb("install", "-r", apk)
    adb("install", "-r", "fixture/fixture.apk")
    launch()
    find("No APK selected")
    find("Choose installed app", tap=True)
    find("app.methodtrace.fixture", tap=True)
    find("APK REPORT")
    find("app.methodtrace.fixture")
    find("Explore APK findings", tap=True)
    find("closeFixture()", tap=True)
    find("debug line 5")
    find("Direct callers", tap=True)
    find("onDone()V")
    find("Save method", tap=True)
    find("Unsave method")
    adb("shell", "am", "force-stop", package)
    launch()
    find("APK REPORT")
    find("app.methodtrace.fixture")
    find("Explore APK findings", tap=True)
    find("Saved (1)")
    print("Installed APK → DEX → callers → persisted bookmark passed", flush=True)

    # A bad document must not displace the selected report or leave the picker busy.
    adb("shell", "am", "force-stop", package)
    launch()
    import_file("app.json", "InvalidFixture")
    find("Choose a readable Android APK")
    find("APK REPORT")
    find("app.methodtrace.fixture")
    print("Invalid document preserved the selected report", flush=True)

    # Retrying with the same package must produce a separate report.
    import_file("fixture/fixture.apk", "TraceFixture")
    find("APK REPORT")
    find("app.methodtrace.fixture")
    find("Explore APK findings", tap=True)
    find("Saved (0)")
    find("closeFixture()")
    print("Document picker → independent APK report passed", flush=True)

    # Value editing: plan a const change, build the patched APK and verify it by re-scan.
    find("closeFixture()", tap=True)
    find("const/4 0x1", tap=True)
    find("Set to 2", tap=True)
    find("Patch APK", tap=True)
    find("Patched APK verified", timeout=120)
    find("const/4 0x1 (1) → const/4 0x2 (2)")
    adb("shell", "am", "force-stop", package)
    launch()
    find("AAA Trace Fixture (patched)", tap=True)
    find("Explore APK findings", tap=True)
    find("closeFixture()", tap=True)
    find("const/4 0x2")
    print("Value edit → patched APK → re-scan verification passed", flush=True)


try:
    test()
except Exception:
    print(adb("logcat", "-d", "-t", "500", "AndroidRuntime:E", "ReactNativeJS:V", "*:S")[-4000:])
    raise
