"""Check bundled app identity and read-only scanner markers, including R8 builds."""
import io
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
        root = Path(__file__).resolve().parents[2]
        expected = json.loads((root / 'app.json').read_text())['expo']
        version = json.loads((root / 'package.json').read_text())['version']
        assert config['version'] == expected['version'] == version
        for key in ('package', 'versionCode'):
            assert config['android'][key] == expected['android'][key]
        for action in (b'Import APK', b'Choose installed app', b'Request root check', b'Patch APK', b'Patched APK verified'):
            assert action in bundle, action
