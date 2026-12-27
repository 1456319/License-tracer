"""Failure cases for the release checks. Run from expo/ with Python 3."""
import importlib.util
from pathlib import Path
import subprocess
import unittest
from unittest.mock import patch

import smoke

spec = importlib.util.spec_from_file_location("verify", Path(__file__).with_name("verify-apk.py"))
verify = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verify)


class ReleaseChecks(unittest.TestCase):
    def test_verifies_android_package_version_and_native_libraries(self):
        config = {"version": "1.2.3", "android": {"versionCode": 6, "package": "test.app"}}
        good = ("package: name='test.app' versionCode='6' versionName='1.2.3'\n"
                "native-code: 'arm64-v8a' 'x86_64'")
        verify.verify_badging(good, config)
        for altered in ["", good.replace('test.app', 'test.old'), good.replace("'6'", "'5'"),
                        good.replace('1.2.3', '1.2.2'), good.replace("'arm64-v8a'", ""),
                        good.replace("'x86_64'", "")]:
            with self.subTest(altered=altered), self.assertRaises(ValueError):
                verify.verify_badging(altered, config)

    def test_ui_dump_recovers_after_timeout(self):
        replies = [subprocess.TimeoutExpired("adb", 1), "", '<node text="Ready"/>']
        with patch.object(smoke, "adb", side_effect=replies) as adb:
            smoke.find("Ready", timeout=3)
            self.assertEqual(adb.call_count, 3)
            self.assertTrue(all(0 < call.kwargs['timeout'] <= 3 for call in adb.call_args_list))

    def test_startup_closes_only_emulator_quickstep_once_and_requires_the_real_screen(self):
        dialog = """<hierarchy>
          <node package="android" text="Quickstep isn't responding" />
          <node package="android" text="Close app" clickable="true" bounds="[10,0][30,20]"/>
          <node package="android" text="Wait" clickable="true" bounds="[10,30][30,50]"/>
        </hierarchy>"""
        ready = '<node text="No APK selected"/>'
        # A physical device must never receive this recovery tap.
        with patch.object(smoke, 'adb', side_effect=["", dialog, "physical-device"]) as adb:
            with self.assertRaisesRegex(AssertionError, 'Quickstep'):
                smoke.find("No APK selected", startup=True)
            self.assertEqual(adb.call_count, 3)
        # The first dump, emulator check, one tap, then a fresh dump of the app.
        with patch.object(smoke, 'adb', side_effect=["", dialog, "emulator-5554", "", "", ready]) as adb:
            smoke.find("No APK selected", startup=True)
            self.assertEqual(adb.call_args_list[3].args, ("shell", "input", "tap", "20", "10"))
            self.assertEqual(adb.call_count, 6)
        with patch.object(smoke, 'adb', side_effect=["", dialog, "emulator-5554", "", "", dialog]) as adb:
            with self.assertRaisesRegex(AssertionError, 'Quickstep'):
                smoke.find("No APK selected", startup=True)
            self.assertEqual(adb.call_count, 6)

    def test_never_dismiss_app_or_unrelated_system_failures(self):
        for label in ["Method Trace", "Settings"]:
            dialog = f"""<hierarchy>
              <node package="android" text="{label} isn't responding"/>
              <node package="android" text="Close app" clickable="true" bounds="[10,30][30,50]"/>
            </hierarchy>"""
            with patch.object(smoke, 'adb', side_effect=["", dialog]) as adb:
                with self.assertRaisesRegex(AssertionError, label):
                    smoke.find("No APK selected", startup=True)
                self.assertEqual(adb.call_count, 2)

    def test_persistent_timeout_keeps_last_screen_and_original_error(self):
        replies = ["", '<node text="Previous"/>', subprocess.TimeoutExpired("adb", 0.1)]
        with patch.object(smoke, "adb", side_effect=replies):
            with self.assertRaisesRegex(AssertionError, "timed out.*Previous"):
                smoke.find("Missing", timeout=0.8)
        with patch.object(smoke, 'test', side_effect=AssertionError("original failure")), \
                patch.object(smoke, 'adb', side_effect=subprocess.TimeoutExpired("adb", 1)):
            with self.assertRaisesRegex(AssertionError, "original failure"):
                smoke.main()


if __name__ == "__main__":
    unittest.main()
