# dsh-delete-restart

为 DeepSeek Harness（DSH）桌面版提供两个快捷功能（已通过三种不同的模型进行互检评审）：

1. **全局右上角一键重启**：标题栏常驻重启图标，所有页面可见，单击直接重启整个应用。
2. **侧边栏多选删除**：点击侧边栏头部的垃圾桶图标进入多选模式，勾选对话后批量删除。删除默认移入回收站，顶部 Toast 提供一键撤销。

## 适用版本

- 针对 **DSH 0.4.1-alpha.1 桌面版**核实与适配。
- 重启仅在桌面版可用；纯 `dsh web` 环境下按钮自动隐藏。

## 安装

**桌面版（推荐）：** 打开 DSH 桌面端 → **插件** 页 → 点 **添加插件** → 输入下面的地址 → 安装 → 立即启用。

```
github:o0YoRHa2b0o/dsh-delete-restart
```

**命令行（`dsh web` 等非桌面 profile）：**

```bash
dsh plugin --profile <profile> add github:o0YoRHa2b0o/dsh-delete-restart
```

> 注意：桌面应用使用自己的 profile（`desktop`），通过命令行装进其他 profile 不会在桌面端生效，请用应用内的「添加插件」。

或从 Release 附带的 `.tgz` 包安装：

```bash
dsh plugin --profile <profile> add <路径>/dsh-delete-restart-1.0.2.tgz
```

安装后重启 DSH。

> 本插件为社区第三方插件，与 DeepSeek 官方无关，未获其授权或背书。

## 配置

在 profile 的 `cordis.patch.yml` 中覆盖默认值：

```yaml
- id: dsh-delete-restart
  name: dsh-delete-restart
  config:
    trashLimit: 20        # 回收站保留条数（1–200），超出自动清理最早一条
    restartDelayMs: 800   # 重启前的等待毫秒数（0–10000）
```

## 数据位置

- 回收站内容：`~/.dsh/dsh-delete-restart/trash/<sessionId>/`（可用 `$DSH_HOME` 覆盖根目录）
- 回收站索引：`~/.dsh/dsh-delete-restart/trash.json`

删除只归档会话并移动会话日志目录，不触碰工作区文件。

## 卸载

在 DSH 桌面端 **插件** 页找到本插件点移除，或命令行：

```bash
dsh plugin --profile <profile> remove dsh-delete-restart
```

卸载后回收站目录 `~/.dsh/dsh-delete-restart/` 会保留，需要时手动删除。

## 许可

MIT，见 `LICENSE`。
