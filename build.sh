#!/usr/bin/env bash
# LocalBuddy installer entry point. On Windows, run this with Git Bash.
set -Eeuo pipefail
trap 'printf "\n打包失败（第 %s 行），请查看上方日志。\n" "$LINENO" >&2' ERR

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

usage() {
  cat <<'HELP'
用法：bash build.sh [目标]

不传目标时，根据当前 Node.js 所在系统选择安装包：Windows / macOS / Linux。

  win           Windows 安装包（.exe，需要在 Windows 的 Git Bash 中运行）
  win-portable  Windows 便携包（.zip，需要在 Windows 的 Git Bash 中运行）
  mac           macOS 正式签名发布包（需要在 macOS 配置签名和公证凭据）
  mac-smoke     macOS 本地测试包（需要在 macOS 运行）
  linux         Linux 安装包（需要在 Linux 运行）
  dir           当前系统的未封装应用目录
  -h, --help    显示帮助

运行前请退出正在运行的 LocalBuddy 开发程序。
需要 Node.js ^22.19.0 或 >=24.0.0、Corepack、Git，以及网络连接。
Windows 请使用 Git Bash；WSL 的 Linux Node.js 会按 Linux 打包。
脚本调用根目录发布命令，保留插件更新、Agents Anywhere 更新及完整打包校验。
更新流程可能修改产物、清单及 yarn.lock，请按仓库发布规则审阅并提交。
安装包输出：dsh-plugin-desktop-beta/dist/
HELP
}

if [[ $# -gt 1 ]]; then
  usage >&2
  exit 2
fi
target="${1:-auto}"
case "$target" in
  -h|--help) usage; exit 0 ;;
  auto|win|win-portable|mac|mac-smoke|linux|dir) ;;
  *) printf '未知打包目标：%s\n' "$target" >&2; usage >&2; exit 2 ;;
esac

for dependency in node corepack git; do
  if ! command -v "$dependency" >/dev/null 2>&1; then
    printf '缺少命令：%s，请先安装并加入 PATH。\n' "$dependency" >&2
    exit 1
  fi
done

node -e 'const [major, minor] = process.versions.node.split(".").map(Number); if (!((major === 22 && minor >= 19) || major >= 24)) { console.error("Node.js 版本不符合要求：" + process.version + "，需要 ^22.19.0 或 >=24.0.0。"); process.exit(1); }'
platform="$(node -p 'process.platform')"
if [[ "$target" == auto ]]; then
  case "$platform" in
    win32) target=win ;;
    darwin) target=mac ;;
    linux) target=linux ;;
    *) printf '不支持的系统：%s\n' "$platform" >&2; exit 1 ;;
  esac
fi

case "$target" in
  win|win-portable) required_platform=win32 ;;
  mac|mac-smoke) required_platform=darwin ;;
  linux) required_platform=linux ;;
  dir) required_platform="$platform" ;;
esac
if [[ "$platform" != "$required_platform" ]]; then
  printf '目标 %s 需要在 %s 上打包，当前 Node.js 平台为 %s。\n' "$target" "$required_platform" "$platform" >&2
  exit 1
fi

if [[ ! -f dsh-plugin-desktop-beta/src/license-public-key.ts ]]; then
  printf '缺少激活验证公钥，请恢复原公钥后再打包；不要重新生成已发布产品的密钥。\n' >&2
  exit 1
fi

printf '\n准备打包 LocalBuddy：%s\n请先退出正在运行的开发程序。\n\n' "$target"
git submodule update --init --recursive
yarn_version="$(corepack yarn --version)"
if [[ "$yarn_version" != 4.18.0 ]]; then
  printf '需要根目录 Yarn 4.18.0，当前版本为 %s。\n' "$yarn_version" >&2
  exit 1
fi
corepack yarn install --immutable

if [[ "$target" == dir ]]; then
  corepack yarn package:dir
else
  corepack yarn "dist:$target"
fi

printf '\n打包完成，输出目录：%s/dsh-plugin-desktop-beta/dist/\n' "$PWD"
