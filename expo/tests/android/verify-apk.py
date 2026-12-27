"""Check bundled app identity and scanner markers, including R8 builds."""
import io
import os
import subprocess
import json
from pathlib import Path
import re
import sys
import zipfile


def inspect(archive):
    bundle = archive.read('assets/index.android.bundle')
    config = json.loads(archive.read('assets/app.config'))
    print(config['name'], config['version'], config['android']['versionCode'], config['android']['package'])
    # R8 can rename Java classes. Expo method exports and stage names survive that transformation.
    required = {b'MethodTrace', b'pickApk', b'installedApps', b'requestRoot', b'Finding API references', b'Indexing direct callers',
                b'Patching DEX', b'Signing patched APK', b'Verifying patch'}
    for path in archive.namelist():
        if re.fullmatch(r'classes[0-9]*\.dex', path):
            data = archive.read(path)
            found = {needle for needle in required if needle in data}
            print(path, sorted(item.decode() for item in found))
            required -= found
    assert not required, required
    return config, bundle


def verify_install(path, expected):
    """Read Android's binary manifest independently of the embedded JS config."""
    tools = Path(os.environ['ANDROID_HOME']) / 'build-tools'
    versions = [d for d in tools.iterdir() if re.fullmatch(r'\d+(?:\.\d+)*', d.name) and (d / 'aapt').is_file()]
    aapt = max(versions, key=lambda d: tuple(map(int, d.name.split('.')))) / 'aapt'
    badging = subprocess.check_output([str(aapt), 'dump', 'badging', str(path)], text=True, timeout=30)
    verify_badging(badging, expected)


def verify_badging(badging, expected):
    package = next((line for line in badging.splitlines() if line.startswith('package: ')), '')
    fields = dict(re.findall(r"(\w+)='([^']*)'", package))
    for key, value in [('name', expected['android']['package']), ('versionName', expected['version']),
                       ('versionCode', str(expected['android']['versionCode']))]:
        if fields.get(key) != value:
            raise ValueError(f"Manifest {key} expected {value}, got {fields.get(key)}")
    platforms = next((line for line in badging.splitlines() if line.startswith('native-code:')), '')
    missing = {'arm64-v8a', 'x86_64'} - set(re.findall(r"'([^']+)'", platforms))
    if missing:
        raise ValueError(f"Missing required native architectures {sorted(missing)}")
    print(package, platforms)


if __name__ == '__main__':
    path = Path(sys.argv[1])
    if path.suffix == '.zip':
        with zipfile.ZipFile(path) as archive:
            [entry] = [item for item in archive.namelist() if item.endswith('.apk')]
            with zipfile.ZipFile(io.BytesIO(archive.read(entry))) as original:
                _, bundle = inspect(original)
                print('Original UI markers', {key: key.encode() in bundle for key in
                      ('Import APK', 'Explore APK findings', 'Choose installed app', 'Request root check')})
    else:
        with zipfile.ZipFile(path) as apk:
            config, bundle = inspect(apk)
            manifest = apk.read('AndroidManifest.xml')
            for marker in ('app.methodtrace.MpFileActivity', 'methodtrace.inspect',
                           'io.github.abdurazaaqmohammed.MPManager.action.FILE_MENU'):
                assert marker.encode('utf-16le') in manifest or marker.encode() in manifest, marker
            assert b'pendingPluginFile' in bundle, 'Missing MP Manager handoff'
        root = Path(__file__).resolve().parents[2]
        expected = json.loads((root / 'app.json').read_text())['expo']
        version = json.loads((root / 'package.json').read_text())['version']
        verify_install(path, expected)
        assert config['version'] == expected['version'] == version
        for key in ('package', 'versionCode'):
            assert config['android'][key] == expected['android'][key]
        for action in (b'Import APK', b'Choose installed app', b'Request root check', b'Patch APK', b'Patched APK verified'):
            assert action in bundle, action
