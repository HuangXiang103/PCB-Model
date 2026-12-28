# PCB Qwen3 4B

在嘉立创EDA专业版桌面客户端选中走线，按 **Ctrl + Alt + J** 用中文提问。选区、网络和几何读数来自当前 PCB。推理在本机完成，助手不会修改走线或保存工程。

[发布文件](https://github.com/HuangXiang103/PCB-Model/releases/tag/v2.0.0) · [模型校验清单](model/release-manifest.json) · [训练代码](train) · [离线测试](tests/offline.mjs)

## 在 Windows 上使用

适用于 Windows 10/11 x64，需有系统自带的 PowerShell、curl 和 tar。首次安装需要联网，建议预留 10 GB 空间。

1. 用 Git 克隆本仓库，进入 `PCB-Model` 目录。
2. 双击 **`setup.cmd`**。它会下载并校验模型分片、启动器和依赖，最后在本机试运行。首次初始化 CUDA 可能需要几分钟。中断后可以重跑，已通过校验的分片会复用。
3. 双击 **`启动PCB小模型.exe`**。打开嘉立创EDA专业版的 PCB 页面，单击一段已分配网络的走线，按 **Ctrl + Alt + J**。
4. 保持相同选区就能追问。输入 `/重置` 清空对话。快捷键被占用时双击绿色托盘图标，右键可退出。

```powershell
git clone https://github.com/HuangXiang103/PCB-Model.git
cd PCB-Model
.\setup.cmd
```

已在专业版桌面客户端 4.1.128 测试。若客户端装在其他位置，启动前将环境变量 `LCEDA_EXE` 指向本机的 `lceda-pro.exe`。离线问答需要本地可打开的工程，客户端自身的登录及同步由其设置决定。

## 可以这样问

| 选中对象 | 问法 | 如何复核 |
| --- | --- | --- |
| 差分对的一根线 | 这两根谁短？要补蛇形线吗？ | 核对 EDA 已定义的伴线，再比较收发端之间的实际延迟和偏斜预算。 |
| 双层板时钟线 | 底层有线横穿，回流会断吗？ | 按提示的交点位置查看对面铺铜，确认避让区和地铜连通性。 |
| 电源线 | 这段能持续带 2 A 吗？ | 确认成品铜厚、最窄处、回流、散热、压降和温升。 |

例如，在隔离的差分测试板上，两网平面铜长分别为 25.400 mm 和 25.781 mm，助手会报告所选网短 0.381 mm。总铜长可能包含支路，无法直接据此确定时序是否合格。双层交点筛查只覆盖直线中心线，不能据此判定短路或断地。模型回答可能有误，请用实际叠层、器件手册、仿真或实测复核。

## 下载选项

| 入口 | 用途 |
| --- | --- |
| `setup.cmd` | 完整安装，检测到 NVIDIA 驱动工具时尝试获取 CUDA 运行库，也可使用 Vulkan 或 CPU。 |
| `setup.cmd --no-cuda` | 跳过额外的 CUDA 运行库下载。 |
| `node setup.mjs --model-only` | 使用 Node.js 24 只还原 GGUF，可在其他支持 Qwen3 的客户端加载。 |
| `setup.cmd --training` | 同时下载项目专用 LoRA 参数和分词器，便于校验和复现实验。 |

权重用 32 个原始二进制分片发布。安装程序按顺序拼接，逐片并整文件核对 SHA-256。不要单独加载某一片。独立 GGUF 不会读取 EDA 选区。使用模型自带的聊天模板可以启用中文工程提示，自定义系统消息会覆盖该默认提示。

## 模型和复现

基于 [Qwen3-4B-GGUF](https://huggingface.co/Qwen/Qwen3-4B-GGUF) 的 Q4_K_M 版本，经中文高速 PCB 监督微调。训练使用编写和合成的 1,691 组不同输入，未用用户工程训练。LoRA 秩为 12，训练参数 11,796,480 个，合入 150 个权重张量。发布版也包含工程提示、独立量纲核算和回答检查。运行时最近两轮对话仅保存在进程内存中。

- 合并模型为 `model/PCB-Qwen3-4B-LoRA-Q4KM.gguf`，共 3,164,724,704 字节。
- 该文件 SHA-256 为 `8d3fb817fef75448a5f1444bc796860440e4a645dd67a41c9bbfbd3852ca8787`。
- 重新训练需单独准备原始 `Qwen3-4B-Q4_K_M.gguf`，放到 `train/base/` 或通过 `PCB_QWEN_BASE` 指定。使用带 CUDA 的独立 Python 环境安装 [训练依赖](train/requirements.txt)，运行 `python train/reproduce.py`。发布的适配器使用 [本项目的键名和张量布局](train/state.py)，由 [导出脚本](train/export_model.py) 合并。
- 合并权重沿用 [Qwen3 的 Apache 2.0 许可](model/LICENSE-Qwen3)。项目对模型做了 LoRA 合并、混合量化和聊天模板修改。[Node.js 许可](runtime/LICENSE-node) 随项目提供。其他依赖按各自许可证使用。

## 快速检查

在安装完成的目录运行以下命令。前两条验证选区处理和内嵌聊天模板。后两条在本机检查问答与进程启停，不会打开或改动 EDA 工程。

```powershell
.\runtime\node.exe --test tests/unit.mjs tests/bridge.mjs
.\runtime\node.exe tests/template.mjs
.\runtime\node.exe tests/offline.mjs
.\runtime\node.exe tests/service.mjs
```

可另用 `python train/evalset.py` 生成合成测试题，再运行 `.\runtime\node.exe tests/heldout.mjs assisted`。这组回归检查覆盖 16 道题的部分关键要点，不能用来推算真实工程准确率。
