---
name: counterexample
description: 专门验证两个评分反例是否复现——①噪点图清晰度虚高 ②日落图色偏误判。改算法后用 /counterexample 守住反例，防止"修好了反例却消失"而不自知。
---

# /counterexample — 反例回归检查

验证项目的两个评分反例仍然真实复现。这两个反例是任务要求的核心交付，必须在改算法后守住。

## 两个反例

**反例一：噪点 → 清晰度虚高**
- 样本：`noise` 类（σ=12/22/35）
- 现象：噪点图本应画质差，但 Laplacian 方差被噪声抬高 → `sharpness.score` 虚高到 ≥80，甚至 100
- 期望：噪点样本的清晰度子分 ≥80（反例复现 ✓）

**反例二：日落 → 色偏误判**
- 样本：`sunset` 类（暖主调，R↑B↓）
- 现象：灰世界假设在主色调场景失效 → `colorCast.score` 误判到 <60
- 期望：日落样本的色偏子分 <60（反例复现 ✓）

## 步骤

1. **跑反例检查脚本**（基于 smoke-check 的 mock，只检查反例）：

   ```bash
   node -e "
   globalThis.ImageData = class { constructor(d,w,h){this.data=d;this.width=w;this.height=h;} };
   globalThis.document = { createElement: () => ({ getContext: () => ({ putImageData(){}, toDataURL(){return 'data:,';} }), toDataURL(){return 'data:,';} }) };
   globalThis.performance = { now: () => Date.now() };
   const { generateSamples, SAMPLE_LABELS } = await import('/home/ts/Documents/AI_demo/src/samples.js');
   const { analyze } = await import('/home/ts/Documents/AI_demo/src/analyzer.js');
   const { buildReport } = await import('/home/ts/Documents/AI_demo/src/scoring.js');
   const { formatInfo } = await import('/home/ts/Documents/AI_demo/src/format.js');
   const samples = generateSamples();
   let n1=false, n2=false;
   for (const s of samples) {
     const r = buildReport(analyze(s.imageData), formatInfo('png'), SAMPLE_LABELS[s.recipe.key]);
     const t = s.recipe.truth.type;
     if (t==='噪点' && r.dims.sharpness.score>=80) n1=true;
     if (t==='日落' && r.dims.colorCast.score<60) n2=true;
   }
   console.log('反例一（噪点→清晰度虚高）:', n1?'复现 ✓':'未复现 ✗');
   console.log('反例二（日落→色偏误判）  :', n2?'复现 ✓':'未复现 ✗');
   process.exit(n1&&n2?0:1);
   " --input-type=module 2>&1 || node /home/ts/Documents/AI_demo/.claude/scripts/smoke-check.mjs 2>&1 | grep 反例
   ```

   上面是说明；实际执行时直接用更简单可靠的方式：
   ```bash
   node /home/ts/Documents/AI_demo/.claude/scripts/smoke-check.mjs 2>&1 | grep -E "反例|✗"
   ```

2. **报告**：两个反例各自是否复现。

3. **若未复现**（任一为 ✗）：
   - 反例一消失 → 可能 noise 样本生成参数变了，或 sharpness 阈值/算法改了（加了噪声补偿？）。检查 samples.js 的 `addNoise` 和 scoring.js 的 `scoreSharpness`。
   - 反例二消失 → 可能 sunset 的 warmShift 强度不够，或 colorCast 算法改了。检查 samples.js 的 `warmShift` 和 scoring.js 的 `scoreColorCast`。
   - **如果是故意改进算法让反例消失**：确认要在 docs.js 同步更新反例分析章节（标注"已修复"并提供 v2 对照）。

## 何时用
- 改了 analyzer.js / scoring.js / samples.js 任何涉及清晰度/噪点/色偏的部分
- 用户问"反例还在吗"
- 交付前确认任务要求（至少1个反例）仍满足

## 重要
任务要求"至少1个评分明显失准的反例并分析"。这两个反例是核心交付，不可随意消除。若要改进算法消除反例，必须先和用户确认，并保留对照。
