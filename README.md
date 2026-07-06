# AI 图像画质分析工具（iQAV）

移动端图片画质分析 PWA：加载多格式图片，跑 5 维 CV 画质评分，输出综合分 + 可读评价 + 反例分析。

## 目标 / 非目标

### 目标
1. **多格式解码**：JPEG / PNG / WebP / HEIC，移动端无 OOM
2. **画质评分**：5 维（清晰度 / 曝光 / 噪点 / 对比度 / 色偏）+ 加权综合分 0-100
3. **可解释**：每个指标标注算法来源、公式、权重、局限
4. **可验证**：合成带真值缺陷的样本集，评分结果与人工判断对比
5. **反例分析**：至少 1 个评分失准的反例并分析根因（实际提供 2 个）
6. **相册管理**：选图 / 导入 / 删除 / 评分展示
7. **UI 美观**：信息层次清晰，移动端友好

### 非目标（明确放弃的）
- **不做深度学习模型**：任务允许传统 CV，本项目走纯 CV 路线（DL 仅作加分项，不纳入）
- **不做云端上传**：所有解码与分析在本地完成，图片不离开设备
- **不做专业级评分**：目标是 demo 级判别力，不追求与 IQA 学术数据集（如 LIVE/TID2013）对标
- **不做实时视频分析**：仅静态图片
- **不做 iOS/Android 原生打包**：PWA 形态，浏览器或"添加到主屏"即用

## 完成判据（"做到什么程度算对"）

| 判据 | 验证方式 | 状态 |
|---|---|---|
| 真机解码 ≥3 种格式无 OOM | 12MP+ JPEG/PNG/WebP 实测 | ✅ 见 [EVIDENCE.md](EVIDENCE.md) |
| 单图分析 ≤1s | Node 实测平均 13ms / 最慢 24ms | ✅ |
| 对比样本集（清晰/模糊/过曝/欠曝/噪点 各 2-3 张） | 17 张合成样本，6 类 | ✅ |
| 评分与人工判断对比 | 评分矩阵表 | ✅ 见 [EVIDENCE.md](EVIDENCE.md) |
| ≥1 个评分反例 + 根因分析 | 2 个反例均复现 | ✅ |
| 相册管理（选图+评分） | IndexedDB 持久化 | ✅ |
| UI 美观、信息层次清晰 | 仪表盘风主从导航 | ✅ |

**判别力符合度**（详见 EVIDENCE.md）：
- 清晰类综合分 91-92 ✅
- 模糊类清晰度子分 0-1 ✅
- 过曝类曝光子分 0-12 ✅
- 欠曝类曝光子分 41-97（递增符合）✅
- 噪点类噪点子分 16-59 ✅

## 快速开始

```bash
# 无构建，纯静态
python3 -m http.server 8765
# 浏览器访问 http://localhost:8765
```

## 仓库结构

```
index.html              App shell（主从导航 4 屏）
styles.css              仪表盘风样式
sw.js                   Service Worker（v5，网络优先 + 离线回退）
src/
  main.js               主入口、导航、相册、分析编排
  decoder.js            解码 + 降采样（长边 1600px 防 OOM）
  analyzer.js           5 维 CV 指标计算（含 RGB 直方图）
  analyzer.worker.js    Worker：CV 计算移出主线程
  worker-pool.js        　Worker 池封装（transferable 零拷贝 + 回退）
  scoring.js            指标→分数映射 + 加权综合 + 可读描述
  samples.js            17 张合成样本（6 类缺陷 + 真值）
  docs.js               说明文档（格式/算法/对比/反例）
  ui.js                 渲染（分析详情/对比/卡片/直方图）
  db.js                 IndexedDB 封装
  format.js             格式探测 + 文件大小/像素工具
lib/
  heic-decode.js        HEIC→JPEG 软解码（heic2any 按需加载）
  exif.js               零依赖 EXIF parser（手写 TIFF/IFD）
.claude/
  skills/               smoke / serve / benchmark / counterexample
  scripts/              smoke-check.mjs / js-check.mjs
  settings.json         hooks（PostToolUse 语法检查 + Stop smoke）
```

## 相关文档
- [CONSTRAINTS.md](CONSTRAINTS.md) — 约束与工程决策说明
- [EVIDENCE.md](EVIDENCE.md) — 验证证据（评分矩阵 / 反例 / 性能数据）
- [AI_COLLABORATION.md](AI_COLLABORATION.md) — AI 协作说明
