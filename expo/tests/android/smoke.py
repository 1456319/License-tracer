"""Exercise the packaged app against our generated fixture on a clean CI emulator."""
import glob
import json
import re
import subprocess
import time
import xml.etree.ElementTree as ET

package = json.load(open("app.json"))["expo"]["android"]["package"]


def adb(*args, timeout=60):
    return subprocess.check_output(["adb", *args], timeout=timeout, text=True).strip()


def nodes(deadline):
    def remaining():
        return max(0.01, min(7, deadline - time.monotonic()))

    adb("shell", "uiautomator", "dump", "/sdcard/window.xml", timeout=remaining())
    xml = adb("exec-out", "cat", "/sdcard/window.xml", timeout=remaining())
    return list(ET.fromstring(xml).iter("node"))


def tap_node(node):
    x, y, right, bottom = map(int, re.findall(r"\d+", node.get("bounds")))
    adb("shell", "input", "tap", str((x + right) // 2), str((y + bottom) // 2), timeout=5)


def scroll_down():
    width, height = map(int, re.findall(r"(\d+)x(\d+)", adb("shell", "wm", "size"))[-1])
    x = str(width // 2)
    adb("shell", "input", "swipe", x, str(height * 3 // 4), x, str(height // 3), "450")


def find(label, tap=False, timeout=40, *, startup=False, scrolls=0):
    deadline = time.monotonic() + timeout
    last_screen, last_error = [], None
    closed_launcher = False
    while time.monotonic() < deadline:
        try:
            screen = nodes(deadline)
            if screen:
                last_screen = screen
        except (ET.ParseError, subprocess.CalledProcessError, subprocess.TimeoutExpired) as error:
            last_error = str(error)
            screen = []
        # On a cold API 35 emulator the system launcher can stall during boot.
        # Only its exact system dialog can be retried, once, within this deadline.
        messages = [n.get("text", "") for n in screen if n.get("package") == "android"
                    and n.get("text", "").endswith(" isn't responding")]
        if messages:
            close = [n for n in screen if n.get("package") == "android"
                     and n.get("text") == "Close app" and n.get("clickable") == "true"]
            if (not startup or closed_launcher or messages != ["Quickstep isn't responding"]
                    or len(close) != 1 or not adb("get-serialno", timeout=3).startswith("emulator-")):
                raise AssertionError(("Android app not responding", messages))
            print("Quickstep isn't responding during startup. Closing the frozen emulator launcher once.", flush=True)
            closed_launcher = True
            tap_node(close[0])
            time.sleep(0.5)
            continue
        for n in screen:
            values = [n.get("text", ""), n.get("content-desc", "")]
            if not any(label.casefold() in v.casefold() for v in values):
                continue
            print("Tap" if tap else "Found", label, flush=True)
            if tap:
                tap_node(n)
            return
        if scrolls and any(n.get("package") == package for n in screen):
            # The combined evidence and test result can extend below the fold.
            scroll_down()
            scrolls -= 1
        time.sleep(min(0.5, max(0, deadline - time.monotonic())))
    raise AssertionError((label, last_error, [(n.get("text"), n.get("content-desc")) for n in last_screen if n.get("text") or n.get("content-desc")][:80]))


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


def send_plugin(stall=False):
    # The sender launches once in onCreate. A normal 'am start' can just bring
    # its previous task forward to deliver the pending activity result. Give the
    # sender a fresh task each time (NEW_TASK | MULTIPLE_TASK), never restart the
    # receiving Method Trace process to make the second request succeed.
    print(adb("shell", "am", "start", "-W", "-f", "0x18000000", "-n",
              "app.methodtrace.fixture/.PluginSender", "--es", "target", package,
              "--ez", "stall", str(stall).lower()), flush=True)
    find("Inspect shared APK?")
    find("Scan APK", tap=True)
    if stall:
        find("Reading shared APK")
        find("Cancel", tap=True)
        find("Saved (1)", timeout=15)
        return
    find("APK REPORT")
    find("app.methodtrace.fixture")
    find("Explore APK findings", tap=True)
    find("Saved (0)")
    find("closeFixture()")


def test():
    [apk] = glob.glob("Method-Trace-*.apk")
    # Give the native tab bar and method actions room on small test profiles.
    adb("shell", "wm", "density", "340")
    adb("install", "-r", apk)
    adb("install", "-r", "fixture/fixture.apk")
    launch()
    find("No APK selected", startup=True)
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
    find("Set to 2", scrolls=3, tap=True)
    # The action can appear in the accessibility tree under the transient toast.
    find("Pending edits (1)", scrolls=2)
    scroll_down()
    find("Patch APK", scrolls=3, tap=True)
    find("Patched APK verified", scrolls=3, timeout=120)
    find("const/4 0x1 (1) → const/4 0x2 (2)", scrolls=3)
    adb("shell", "am", "force-stop", package)
    launch()
    find("Change package,", tap=True)
    find("AAA Trace Fixture (patched)", tap=True)
    find("Explore APK findings", tap=True)
    find("closeFixture()", tap=True)
    find("const/4 0x2")
    print("Value edit → patched APK → re-scan verification passed", flush=True)

    # The synthetic sender grants one URI only during the exported activity.
    # Clear just this disposable emulator installation before the cold start.
    adb("shell", "pm", "clear", package)
    send_plugin()
    find("closeFixture()", tap=True)
    find("Save method", tap=True)
    find("Unsave method")
    adb("shell", "input", "keyevent", "KEYCODE_BACK")
    find("Saved (1)")
    before = adb("shell", "pidof", package)
    send_plugin(stall=True)
    send_plugin()
    print("Cancelled a stalled provider and imported a fresh file", flush=True)
    assert before and adb("shell", "pidof", package) == before, "Method Trace restarted during handoff"
    print("MP file-menu contract → cold and warm scans passed", flush=True)


def main():
    try:
        test()
    except Exception:
        for lines, filters, limit in [
            ("800", ("ActivityTaskManager:I", "ActivityManager:I"), 6000),
            ("500", ("AndroidRuntime:E", "ReactNativeJS:V"), 4000),
        ]:
            try:
                print(adb("logcat", "-d", "-t", lines, *filters, "*:S", timeout=5)[-limit:])
            except (subprocess.SubprocessError, OSError) as error:
                print("Log collection failed", error)
        raise


if __name__ == "__main__":
    main()
