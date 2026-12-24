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


def test():
    [apk] = glob.glob("Method-Trace-*.apk")
    adb("install", "-r", apk)
    adb("install", "-r", "fixture/fixture.apk")
    launch()
    find("Choose installed app", tap=True)
    find("app.methodtrace.fixture", tap=True)
    find("APK REPORT")
    find("AAA Trace Fixture")
    find("Explore APK findings", tap=True)
    find("closeFixture()", tap=True)
    find("debug line 4")
    find("Direct callers", tap=True)
    find("onDone()V")
    find("Save method", tap=True)
    find("Unsave method")
    adb("shell", "am", "force-stop", package)
    launch()
    find("APK REPORT")
    find("AAA Trace Fixture")
    find("Explore APK findings", tap=True)
    find("Saved (1)")
    print("Installed APK → DEX → callers → persisted bookmark passed", flush=True)


try:
    test()
except Exception:
    print(adb("logcat", "-d", "-t", "500", "AndroidRuntime:E", "ReactNativeJS:V", "*:S")[-4000:])
    raise
