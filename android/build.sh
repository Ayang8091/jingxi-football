#!/usr/bin/env bash
# =============================================================================
# 竞析 · 安卓 APK 构建（不依赖 Gradle / Android Studio，直接用 SDK 里的
# aapt2 + javac + d8 + zipalign + apksigner，一个 WebView 壳够用了）
#
# 用法：
#   JAVA_HOME=/path/to/jdk17 ANDROID_SDK=/path/to/sdk bash android/build.sh
# 输出：
#   dist/jingxi-<version>.apk
# =============================================================================
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
APP="$HERE/app/src/main"
BUILD="$HERE/build"
DIST="$ROOT/dist"
KS="$HERE/keystore/jingxi.jks"
KS_PASS="${JX_KS_PASS:-jingxi2026}"
KS_ALIAS="${JX_KS_ALIAS:-jingxi}"

VERSION="$(grep -o 'android:versionName="[^"]*"' "$APP/AndroidManifest.xml" | head -1 | sed 's/.*="//;s/"//')"
VERSION_CODE="$(grep -o 'android:versionCode="[^"]*"' "$APP/AndroidManifest.xml" | head -1 | sed 's/.*="//;s/"//')"
MIN_SDK=24
TARGET_SDK=34

: "${JAVA_HOME:?需要 JAVA_HOME（JDK 17）}"
: "${ANDROID_SDK:?需要 ANDROID_SDK（Android SDK 根目录）}"

# 自动挑最新的 build-tools / platform（本机与 GitHub 构建机版本不一致也能跑）
BT_VER="${JX_BT_VERSION:-$(ls "$ANDROID_SDK/build-tools" 2>/dev/null | sort -V | tail -1)}"
[ -n "$BT_VER" ] || { echo "Android SDK 里没有 build-tools"; exit 1; }
BT="$ANDROID_SDK/build-tools/$BT_VER"
PLATFORM=""
for d in $(ls "$ANDROID_SDK/platforms" 2>/dev/null | sort -V -r); do
  if [ -f "$ANDROID_SDK/platforms/$d/android.jar" ]; then
    PLATFORM="$ANDROID_SDK/platforms/$d/android.jar"; break
  fi
done
[ -n "$PLATFORM" ] || { echo "Android SDK 里没有 platform（android.jar）"; exit 1; }
for f in "$BT/aapt2" "$BT/d8" "$BT/zipalign" "$BT/apksigner" "$PLATFORM"; do
  [ -e "$f" ] || { echo "缺少构建组件：$f"; exit 1; }
done
export PATH="$JAVA_HOME/bin:$PATH"
echo "build-tools=$BT_VER  platform=$(basename $(dirname $PLATFORM))"

echo "== 清理"
rm -rf "$BUILD"; mkdir -p "$BUILD/res" "$BUILD/gen" "$BUILD/cls" "$BUILD/dex" "$DIST"

echo "== 0/6 把网页打进 App（界面本地化，只有数据走网络）"
WEB="$APP/assets/web"
rm -rf "$WEB"
mkdir -p "$WEB/assets" "$WEB/api/inbox"
cp "$ROOT"/*.html "$WEB"/
cp "$ROOT/manifest.webmanifest" "$WEB"/ 2>/dev/null || true
cp -r "$ROOT/assets/css" "$ROOT/assets/js" "$WEB/assets"/
cp "$ROOT"/assets/icon-*.png "$WEB/assets/" 2>/dev/null || true
cp "$ROOT"/api/*.json "$WEB/api/" 2>/dev/null || true
cp "$ROOT"/api/inbox/*.json "$WEB/api/inbox/" 2>/dev/null || true
echo "   内置页面 $(ls "$WEB"/*.html | wc -l | tr -d ' ') 个，数据快照 $(du -sh "$WEB/api" | cut -f1)"

echo "== 1/6 编译资源（aapt2 compile）"
"$BT/aapt2" compile --dir "$APP/res" -o "$BUILD/res.zip"

echo "== 2/6 链接资源（aapt2 link，生成 R.java + 基础 APK）"
"$BT/aapt2" link \
  -o "$BUILD/base.apk" \
  -I "$PLATFORM" \
  --manifest "$APP/AndroidManifest.xml" \
  --java "$BUILD/gen" \
  -A "$APP/assets" \
  --min-sdk-version "$MIN_SDK" \
  --target-sdk-version "$TARGET_SDK" \
  --version-code "$VERSION_CODE" \
  --version-name "$VERSION" \
  "$BUILD/res.zip"

echo "== 3/6 编译 Java（javac，只依赖 android.jar）"
javac -encoding UTF-8 -source 8 -target 8 -nowarn \
  -classpath "$PLATFORM" \
  -d "$BUILD/cls" \
  $(find "$APP/java" "$BUILD/gen" -name '*.java')

echo "== 4/6 转 dex（d8）"
( cd "$BUILD/cls" && jar cf "$BUILD/classes.jar" . )
"$BT/d8" --release --min-api "$MIN_SDK" --lib "$PLATFORM" \
  --output "$BUILD/dex" "$BUILD/classes.jar"

echo "== 5/6 打包 + 对齐"
cp "$BUILD/base.apk" "$BUILD/unsigned.apk"
( cd "$BUILD/dex" && zip -q -X "$BUILD/unsigned.apk" classes.dex )
"$BT/zipalign" -f -p 4 "$BUILD/unsigned.apk" "$BUILD/aligned.apk"

echo "== 6/6 签名（正式密钥，可覆盖安装升级）"
if [ ! -f "$KS" ]; then
  mkdir -p "$(dirname "$KS")"
  keytool -genkeypair -v \
    -keystore "$KS" -storepass "$KS_PASS" -keypass "$KS_PASS" \
    -alias "$KS_ALIAS" -keyalg RSA -keysize 2048 -validity 10950 \
    -dname "CN=Jingxi, OU=Jingxi, O=Jingxi, L=Beijing, S=Beijing, C=CN" >/dev/null 2>&1
  echo "   已生成签名密钥：$KS（请备份，丢了就无法覆盖升级）"
fi

OUT="$DIST/jingxi-$VERSION.apk"
"$BT/apksigner" sign \
  --ks "$KS" --ks-pass "pass:$KS_PASS" --key-pass "pass:$KS_PASS" \
  --ks-key-alias "$KS_ALIAS" \
  --v1-signing-enabled true --v2-signing-enabled true \
  --out "$OUT" "$BUILD/aligned.apk"
"$BT/apksigner" verify --print-certs "$OUT" | head -3

echo
echo "✓ 完成：$OUT"
ls -lh "$OUT" | awk '{print "  大小：" $5}'
"$BT/aapt2" dump badging "$OUT" | head -6
