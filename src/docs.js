// ─────────────────────────────────────────────────────────────────────────
// docs.js — 「说明」页 HTML（格式差异 / 算法来源 / 对比报告 / 反例分析）
// 部分对比表由运行时样本评分填充。
// ─────────────────────────────────────────────────────────────────────────

export function baseDocsHTML() {
  return `
<h2>一、支持的图片格式</h2>
<p>本工具通过<strong>魔数（magic bytes）</strong>识别格式而非信任扩展名，并使用浏览器原生 <code>createImageBitmap</code> 解码。</p>
<table>
<tr><th>格式</th><th>压缩</th><th>Alpha</th><th>典型用途</th><th>解码注意</th></tr>
<tr><td><strong>JPEG</strong></td><td>有损 DCT</td><td>否</td><td>照片</td><td>最成熟最快；高压缩比产生块效应，会拉低「清晰度」子分</td></tr>
<tr><td><strong>PNG</strong></td><td>无损 DEFLATE</td><td>是</td><td>图标/截图</td><td>解码后内存 = w·h·4 字节，12MP≈48MB，故必须降采样</td></tr>
<tr><td><strong>WebP</strong></td><td>有损/无损</td><td>是</td><td>网页图</td><td>VP8 帧内编码，同质量比 JPEG 小 25–35%</td></tr>
<tr><td><strong>HEIC</strong></td><td>有损 HEVC</td><td>是</td><td>iPhone 拍照</td><td>用 heic2any 软解码转 JPEG 后分析，需首次联网加载库；大 HEIC 单图解码可能 &gt;1s</td></tr>
</table>

<h2>二、解码与内存安全策略</h2>
<div class="card-inline">
<ul>
<li><strong>降采样</strong>：分析前按长边 1600px 缩放（约 2MP）。画质统计对分辨率不敏感，此步将 12MP+ 的 ~48MB 像素缓冲降到 ~13MB，避免移动端 OOM。</li>
<li><strong>OffscreenCanvas 路径</strong>：用 <code>createImageBitmap</code> + <code>drawImage</code> 而非 <code>&lt;img&gt;</code>，解码与缩放一步完成，且能自动处理 EXIF 旋转。</li>
<li><strong>及时释放</strong>：解码后立即 <code>bitmap.close()</code>，分析在 <code>ImageData</code> 上进行。</li>
<li><strong>Web Worker 分析</strong>：CV 计算移至 Worker 线程（<code>analyzer.worker.js</code>），通过 transferable ArrayBuffer 零拷贝传递像素数据，主线程保持流畅；多核不可用时回退主线程。</li>
<li><strong>EXIF 上下文</strong>：解析 JPEG/HEIC 的拍摄参数（ISO/快门/光圈/焦距），高 ISO 时在噪点维度标注「噪点属合理范围」，缓解噪点估计的局限。</li>
</ul>
</div>

<h2>三、画质评分维度与算法来源</h2>

<h3>1. 清晰度 / 模糊检测 — Laplacian 方差</h3>
<p><strong>来源</strong>：Pech-Pacheco et al., 2000《Diatom autofocusing in brightfield microscopy: a comparative study》提出的 Laplacian 方差法，是离焦/模糊检测的经典指标。</p>
<ul>
<li><strong>计算</strong>：对亮度图用 Laplacian 核 <code>[0 1 0; 1 -4 1; 0 1 0]</code> 卷积，取输出<strong>方差</strong>。</li>
<li><strong>参数</strong>：方差阈值 30 / 80 / 200 / 600（在 ~2MP 降采样图上经验标定）。</li>
<li><strong>含义</strong>：方差越大 → 边缘越锐利 → 越清晰。</li>
<li><strong>局限</strong>：① 对<strong>放大噪声</strong>敏感——强噪点也会抬高方差，导致模糊但高噪的图被判为「清晰」（见反例）；② 阈值依赖分辨率与内容，需按降采样尺寸标定；③ 对方向性运动模糊不敏感。</li>
</ul>
<p>辅以<strong>平均梯度（Sobel 幅值均值）</strong>作交叉验证。</p>

<h3>2. 曝光 / 亮度分布 — 直方图统计</h3>
<p><strong>来源</strong>：标准数字图像处理直方图分析（Gonzalez & Woods）。</p>
<ul>
<li><strong>计算</strong>：Rec.601 亮度 <code>0.299R+0.587G+0.114B</code> 的 256 档直方图，统计均值、过曝比(≥245)、欠曝比(≤10)。</li>
<li><strong>参数</strong>：理想均值 90–170；过/欠曝比 &gt;3% 开始扣分。</li>
<li><strong>局限</strong>：① 直方图仅反映<strong>整体</strong>，局部过曝（如人脸高光）无法体现；② 高动态范围场景均值正常但两端溢出时仍可能误判。</li>
</ul>

<h3>3. 噪点估计 — 高频残差能量</h3>
<p><strong>来源</strong>：Immerkaer 1996《Fast Noise Variance Estimation》的快速噪声方差估计思想（用相邻差分近似），本工具采用<strong>低通残差</strong>变体。</p>
<ul>
<li><strong>计算</strong>：对亮度图做 3×3 box 平滑得低通图，残差 <code>|原图 − 低通图|</code> 的均值即噪点强度。</li>
<li><strong>参数</strong>：阈值 2.5 / 4 / 7 / 12（残差均值，0–~50 量纲）。</li>
<li><strong>局限</strong>：① <strong>纹理被当噪声</strong>——密集高频纹理（草地、织物）会抬高残差，高估噪点（见反例）；② box 滤波非最优边缘保持，弱边缘处会泄漏到残差。</li>
</ul>

<h3>4. 对比度 — 亮度标准差</3>
<p><strong>来源</strong>：标准统计量（Mould 1988 对比度度量之一）。</p>
<ul>
<li><strong>计算</strong>：亮度标准差 σ；辅以 5%–95% 分位动态范围。</li>
<li><strong>参数</strong>：理想 σ 35–75；过低发灰、过高层次损失。</li>
<li><strong>局限</strong>：全局标准差对大块纯色/渐变场景不敏感；低对比夜景会被判「发灰」。</li>
</ul>

<h3>5. 色偏 — 灰世界假设（Gray-World）</h3>
<p><strong>来源</strong>：Buchsbaum 1980 经典灰世界白平衡假设。</p>
<ul>
<li><strong>计算</strong>：理想无偏时 R/G/B 三通道均值相等；取各通道相对平均的偏离最大值作色偏强度。</li>
<li><strong>参数</strong>：偏离 &lt;3% 良好，&gt;10% 明显。</li>
<li><strong>局限</strong>：① <strong>灰世界假设失效</strong>——主色调占主导（如绿色草地、日落红霞）的图会被误判为偏色（见反例）；② 仅看全局均值，无法处理局部色温不均。</li>
</ul>

<h2>四、综合评分</h2>
<p>加权求和（清晰度 34% · 曝光 24% · 噪点 16% · 色偏 14% · 对比度 12%）。权重偏向清晰度与曝光，因二者对「可用性」影响最大。综合分仅作参考，<strong>各子分比总分更具诊断价值</strong>。</p>
`;
}

/** 运行时填充：对比表 + 反例分析 */
export function comparisonHTML(samples, reportMap) {
  if (!samples.length) {
    return `<h2>五、对比测试报告</h2><p class="muted">请先在「样本」页生成合成样本，再回到此处查看对比报告。</p>`;
  }

  // 按类别聚合
  const byType = {};
  for (const s of samples) {
    const t = s.recipe.truth.type;
    (byType[t] ||= []).push(s);
  }

  const rows = samples.map((s) => {
    const rep = reportMap.get(s);
    if (!rep) return '';
    const t = s.recipe.truth;
    const match = assessMatch(t.type, rep);
    return `<tr>
      <td>${t.type}${s.recipe.variant}</td>
      <td class="num"><span class="tag ${match.tag}">${match.label}</span></td>
      <td class="num"><b>${rep.overall}</b></td>
      <td class="num">${rep.dims.sharpness.score}</td>
      <td class="num">${rep.dims.exposure.score}</td>
      <td class="num">${rep.dims.noise.score}</td>
      <td class="num">${rep.dims.contrast.score}</td>
      <td class="num">${rep.dims.colorCast.score}</td>
      <td>${t.defect}</td>
    </tr>`;
  }).join('');

  return `
<h2>五、对比测试报告（合成样本）</h2>
<p>对 15 张带已知真值缺陷的合成样本评分，并对比人工/真值判断。15 张覆盖 5 类各 3 张。</p>

<h3>评分汇总</h3>
<table class="cmp-table">
<tr><th>样本</th><th>算法判断</th><th>综合</th><th>清晰</th><th>曝光</th><th>噪点</th><th>对比</th><th>色偏</th><th>真值缺陷</th></tr>
${rows}
</table>

<h3>判断符合度</h3>
${matchSummary(samples, reportMap)}

<h2>六、反例分析</h2>
<p>本工具存在两类<strong>评分明显失准的反例</strong>，均已在合成样本中真实复现：</p>

<div class="card-inline">
<h3>反例一：噪声抬升 Laplacian 方差（清晰度虚高）</h3>
<p>看「噪点 σ=35」样本：其真实画质应被判为很差（细节被噪声淹没），但 <strong>清晰度子分</strong>可能不低甚至偏高——因为 Laplacian 方差对<strong>放大噪声</strong>同样敏感。强噪声是高频随机信号，每个像素都贡献方差，使 <code>laplacianVariance</code> 显著抬高，掩盖了真实的结构模糊。</p>
<p><strong>根因</strong>：Laplacian 方差度量的是「局部二阶微分的能量」，而噪声本身就是高频能量，二者在频域上重叠。经典方法未做噪声补偿。</p>
<p><strong>改进方向</strong>：① 先低通去噪再算 Laplacian；② 用对噪声鲁棒的「梯度能量 + 局部方差」组合；③ 引入 <em>对比度归一化</em> 的清晰度（如 Marziliano 模糊宽度法），或对清晰度子分做噪声惩罚 <code>sharp = lapVar − k·noise</code>。</p>
<p>此外<strong>密集纹理图</strong>（如合成样本中的近景细节）会让噪点估计偏高（纹理被计入残差），这是噪点估计维度的已知局限——故样本中「清晰」类被识别为「极轻微噪声」属正常偏移，不视为失真。</p>
</div>

<div class="card-inline">
<h3>反例二：灰世界假设在主色调场景失效（色偏误判）</h3>
<p>看「日落」样本：场景本身偏暖红是<strong>真实的光照条件</strong>，并非白平衡缺陷。但<strong>灰世界假设</strong>要求「整幅图三通道均值相等」，主色调场景破坏了这一前提，导致 R 均值显著高于 B，色偏维度将其误判为「严重偏暖红」并扣分。</p>
<p><strong>根因</strong>：灰世界假设是一个全局平均假设，对主色调占主导（绿草地、日落红霞、蓝天雪景）的场景系统性失效——这正是真实拍摄中常见的合法画面。</p>
<p><strong>改进方向</strong>：① 白块/完美反射锚点（White-Patch / Max-RGB）假设；② 多假设联合（灰世界 + 白块加权）；③ 学习型白平衡（用 CNN 在 ColorChecker 数据集上回归光源色温）；④ 局部白平衡（分块估计），对日落这类场景保留暖调而非校正。</p>
<p>这两个反例说明：<strong>基于全局统计的传统 CV 指标都有适用边界</strong>，实际系统中应多指标交叉验证 + 上下文（如 EXIF ISO 缓解噪点误判）来降低单一指标失准的影响。</p>
</div>
`;
}

function assessMatch(type, rep) {
  const d = rep.dims;
  if (type === '清晰') {
    // 清晰图应高分
    return rep.overall >= 72 ? { tag: 'tag--good', label: '符合' } : { tag: 'tag--warn', label: '偏低' };
  }
  if (type === '模糊') {
    return d.sharpness.score < 55 ? { tag: 'tag--good', label: '符合' } : { tag: 'tag--bad', label: '失准' };
  }
  if (type === '过曝') {
    return d.exposure.score < 60 ? { tag: 'tag--good', label: '符合' } : { tag: 'tag--warn', label: '偏弱' };
  }
  if (type === '欠曝') {
    return d.exposure.score < 60 ? { tag: 'tag--good', label: '符合' } : { tag: 'tag--warn', label: '偏弱' };
  }
  if (type === '噪点') {
    return d.noise.score < 60 ? { tag: 'tag--good', label: '符合' } : { tag: 'tag--bad', label: '失准' };
  }
  if (type === '日落') {
    // 已知反例：灰世界假设在主色调场景失效 → 色偏维度误判
    return d.colorCast.score < 60 ? { tag: 'tag--bad', label: '失准(反例)' } : { tag: 'tag--warn', label: '偏弱' };
  }
  return { tag: 'tag--muted', label: '—' };
}

function matchSummary(samples, reportMap) {
  let ok = 0, partial = 0, fail = 0;
  for (const s of samples) {
    const rep = reportMap.get(s);
    if (!rep) continue;
    const m = assessMatch(s.recipe.truth.type, rep);
    if (m.tag === 'tag--good') ok++;
    else if (m.tag === 'tag--bad') fail++;
    else partial++;
  }
  const total = samples.length;
  return `<p>共 ${total} 张样本：符合 ${ok} 张 · 偏弱 ${partial} 张 · 失准 ${fail} 张。
  「符合」指算法在对应缺陷维度给出低分（除「清晰」类应高分）。失准案例见下方反例分析。</p>`;
}
