#!/usr/bin/env bash
# リリース用ビルド：dist/QuickLauncher.zip と dist/version.json を作る
# 使い方: 1) src/QuickLauncher/QuickLauncher.csproj の <Version> を上げる  2) ./build.sh "変更点"  3) main に push
set -euo pipefail
cd "$(dirname "$0")"
NOTES="${1:-}"
VER=$(sed -n 's:.*<Version>\(.*\)</Version>.*:\1:p' src/QuickLauncher/QuickLauncher.csproj)
rm -rf build && mkdir -p build/app dist
dotnet build src/QuickLauncher/QuickLauncher.csproj -c Release -o build/out -nologo -v q
cp -r build/out/QuickLauncher.exe build/out/QuickLauncher.exe.config build/out/Microsoft.Web.WebView2.Core.dll \
      build/out/Microsoft.Web.WebView2.WinForms.dll build/out/runtimes build/out/ui build/app/
(cd build/app && rm -f ../../dist/QuickLauncher.zip && zip -qr -X ../../dist/QuickLauncher.zip .)
SHA=$(sha256sum dist/QuickLauncher.zip | cut -d' ' -f1)
python3 - "$VER" "$SHA" "$NOTES" > dist/version.json <<'PY'
import json, sys
v, sha, notes = sys.argv[1:4]
print(json.dumps({
  "version": v,
  "url": "https://raw.githubusercontent.com/kiwiman0706-beep/QuickLauncher/main/dist/QuickLauncher.zip",
  "sha256": sha,
  "notes": notes,
}, ensure_ascii=False, indent=2))
PY
echo "built v$VER  sha256=$SHA"
ls -la dist
