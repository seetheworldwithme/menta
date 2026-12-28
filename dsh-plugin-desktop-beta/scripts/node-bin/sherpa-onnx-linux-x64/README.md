# sherpa-onnx-linux-x64/sherpa-onnx.node 重编说明

npm 上游 `sherpa-onnx-linux-x64@1.13.8` 的 `sherpa-onnx.node` 在 GitHub runner 的新工具链下编译，
引用 `__libc_single_threaded`（GLIBC_2.32），麒麟 V10 x86（glibc 2.31）加载即失败，SenseVoice 语音不可用。
上游 2.0.x 已换旧工具链，但 `speech-to-text-sensevoice` 插件固定 1.13.8，故在打包侧替换本文件。

- 来源：sherpa-onnx `v1.13.8` 源码 `scripts/node-addon-api`（cmake-js），仅重编 JS↔C 桥接壳。
- 工具链：Ubuntu 20.04（gcc 9.4，glibc 2.31 头文件）+ Node v22.14.0 头文件；链接发行包原样的
  `libsherpa-onnx-c-api.so` / `libonnxruntime.so`（未重编任何 sherpa/onnxruntime 本体）。
- DT_NEEDED/RUNPATH 与上游产物一致（`libsherpa-onnx-c-api.so` + 系统库；RUNPATH 仅 `$ORIGIN`）。
- 验证：GLIBC 符号上限 2.14（原为 2.32）；glibc 2.31 容器内加载 SenseVoice + Silero VAD 并真实转写通过，
  同环境原版壳加载失败。
- 重编步骤（amd64 容器）：apt 安装 build-essential/cmake/python3，nodejs.org 装 Node 22，
  用源码头文件 + 发行包 so 拼 `SHERPA_ONNX_INSTALL_DIR`（include/sherpa-onnx/c-api + lib），
  `npm install`（自带 cmake-js compile），产物经 `patchelf --force-rpath --set-rpath '$ORIGIN'` 收尾。

替换发生在打包期：`scripts/prepare-bundled-tools.ts` 的 `patchSherpaLinuxNode` 仅在 linux x64 打包时
把本文件落到 `node_modules/sherpa-onnx-linux-x64/sherpa-onnx.node`，并复用 glibc 上限检查兜底。
ARM64 壳本身要求 ≤ GLIBC_2.30，无需替换。
