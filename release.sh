#!/usr/bin/env bash
# release.sh — 打包 + 校验 + 写 latest.json + 发 GitHub Release
# 用法：./release.sh "发布说明"
set -euo pipefail

REPO="cnshenyi/vevor-agent-skills"
ROOT="$(cd "$(dirname "$0")" && pwd)"
NOTES="${1:-}"

VERSION="$(node -p 'require("./version.json").version')"
[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "version.json 版本号不合法：$VERSION" >&2; exit 1; }

TARBALL="vevor-agent-skills-${VERSION}.tar.gz"
DIST="$ROOT/dist"
mkdir -p "$DIST"

# 打包（只打正式文件，排除临时）
tar -czf "$DIST/$TARBALL" \
  --exclude='.DS_Store' --exclude='*.bak-*' --exclude='dist' --exclude='.git' --exclude='.gitignore' --exclude='credentials.env' \
  -C "$ROOT" \
  README.md CHANGELOG.md version.json install.sh release.sh \
  shared vevor-ads vevor-marketing-image vevor-obs vevor-sem vevor-product-scraper vevor-product-images

SHA256="$(shasum -a 256 "$DIST/$TARBALL" | awk '{print $1}')"

# 写 latest.json 到仓库根（提交后 raw.githubusercontent.com 可读）
cat > "$ROOT/latest.json" <<EOF
{
  "version": "$VERSION",
  "publishedAt": "$(date '+%Y-%m-%dT%H:%M:%S%z')",
  "notes": "$NOTES",
  "download": "https://github.com/$REPO/releases/download/v$VERSION/$TARBALL",
  "sha256": "$SHA256"
}
EOF

echo "打包完成：$DIST/$TARBALL"
echo "SHA256：$SHA256"

# 提交并推送（version.json / CHANGELOG.md / latest.json 都要进 main）
cd "$ROOT"
git add version.json CHANGELOG.md latest.json
if git diff --cached --quiet; then
  echo "（无未提交变更，跳过 commit）"
else
  git commit -m "release: v$VERSION"
  git push origin main
fi

# 发 GitHub Release（需 gh 认证）
if command -v gh >/dev/null 2>&1; then
  gh release create "v$VERSION" "$DIST/$TARBALL" \
    --repo "$REPO" --title "v$VERSION" --notes "${NOTES:-见 CHANGELOG.md}"
  echo "✅ GitHub Release v$VERSION 已发布"
else
  echo "⚠️ 未安装 gh CLI，跳过 GitHub Release 上传（手动上传 $DIST/$TARBALL）"
fi

# 镜像到 vevor.nextai.pub（公司内网入口，运营网络访问 GitHub 不稳时的兜底）
if ssh -o ConnectTimeout=15 nextai-tencent 'true' 2>/dev/null; then
  ssh nextai-tencent 'mkdir -p /opt/vevor-studio-shared/skills'
  scp -q "$DIST/$TARBALL" nextai-tencent:/opt/vevor-studio-shared/skills/
  # 生成镜像 latest.json（download 指向 vevor.nextai.pub）并上传
  cat > "$DIST/mirror-latest.json" <<EOF
{
  "version": "$VERSION",
  "publishedAt": "$(date '+%Y-%m-%dT%H:%M:%S%z')",
  "notes": "$NOTES",
  "download": "https://vevor.nextai.pub/skills/$TARBALL",
  "sha256": "$SHA256"
}
EOF
  scp -q "$DIST/mirror-latest.json" nextai-tencent:/opt/vevor-studio-shared/skills/latest.json
  ssh nextai-tencent "cd /opt/vevor-studio-shared/skills && ln -sf $TARBALL latest.tar.gz"
  echo "✅ 已镜像到 vevor.nextai.pub/skills（latest.json + latest.tar.gz）"
else
  echo "⚠️ 无法连服务器，跳过镜像（GitHub 仍可用）"
fi
