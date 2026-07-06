---
name: smoke
description: 一键端到端冒烟测试——语法检查所有 JS、生成样本、验证两个反例复现、检查服务器资源。改完代码后用 /smoke 确认没回归。
---

# /smoke — 端到端冒烟测试

对当前 PWA 项目跑完整回归验证。执行步骤：

1. **运行项目级 smoke 脚本**（一次完成：语法 + 算法 + 反例 + 服务器）：
   ```bash
   node /home/ts/Documents/AI_demo/.claude/scripts/smoke-check.mjs
   ```

2. **如果脚本第 3 步提示服务器未运行**，自动启动：
   ```bash
   cd /home/ts/Documents/AI_demo && nohup python3 -m http.server 8765 >/tmp/srv.log 2>&1 &
   ```

3. **报告结果**：把脚本输出原样呈现给用户，重点标注：
   - 哪几个 JS 模块语法失败（若有）
   - 两个反例是否复现（噪点→清晰度虚高 / 日落→色偏误判）
   - RGB 通道数据是否正常
   - 服务器是否可达

4. **如有失败**：主动定位并修复，修完重跑直到全绿。

脚本路径：`.claude/scripts/smoke-check.mjs`，它会逐项检查并输出彩色结果。

## 何时用
- 改了 analyzer.js / scoring.js / samples.js 后
- 改了任何 src/*.js 想确认没引入语法错误
- 交付前最终确认
- 用户说"测一下"/"跑一下"/"验证"

不要重新发明检查逻辑——直接调 smoke-check.mjs。
