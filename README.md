# dsh-delete-restart

为 DeepSeek Harness（DSH）桌面版提供两个快捷功能（已通过三种不同的模型进行互检评审）：

1. **全局右上角一键重启**：标题栏常驻重启图标，所有页面可见，单击直接重启整个应用。
2. **侧边栏多选删除**：点击侧边栏头部的垃圾桶图标进入多选模式，勾选对话后批量删除。删除默认移入回收站，顶部 Toast 提供一键撤销。

## 适用版本与维护策略

- 采用**宽松兼容策略**：`peerDependencies` 不再锁定具体 DSH 小版本或预发布号，理论上面向各版本 DSH 自动适配（最近已在 **DSH 0.4.1-alpha.2 桌面版**核实可用）。
- 后续仅在 GitHub 收到不可用反馈或自测发现不兼容时才主动发版更新。
- 重启仅在桌面版可用；纯 `dsh web` 环境下按钮自动隐藏。

## 安装

**桌面版（推荐）：** 打开 DSH 桌面端 → **插件** 页 → 点 **添加插件** → 输入下面的名字 → 安装 → 立即启用。

```
dsh-delete-restart
```

**命令行（`dsh web` 等非桌面 profile）：**

```bash
dsh plugin --profile <profile> add dsh-delete-restart
```

> 注意：桌面应用使用自己的 profile（`desktop`），通过命令行装进其他 profile 不会在桌面端生效，请用应用内的「添加插件」。

或从 `.tgz` 包安装：

```bash
dsh plugin --profile desktop add <路径>/dsh-delete-restart-1.0.3.tgz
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

```bash
dsh plugin --profile desktop remove dsh-delete-restart
```

## 许可

MIT，见 `LICENSE`。
