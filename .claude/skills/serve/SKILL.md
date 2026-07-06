---
name: serve
description: 启动本地 HTTP 服务器并验证所有关键资源（index/main/sw/lib）都返回 200。用 /serve 在真机或浏览器测试前把服务跑起来。
---

# /serve — 启动并验证本地服务器

为这个静态 PWA 启动本地服务器，供真机/浏览器测试。

## 步骤

1. **检查是否已在运行**：
   ```bash
   pgrep -f "http.server 8765" && echo "running" || echo "stopped"
   ```

2. **若未运行，启动**（后台）：
   ```bash
   cd /home/ts/Documents/AI_demo && nohup python3 -m http.server 8765 >/tmp/srv.log 2>&1 &
   sleep 1
   ```

3. **验证关键资源全部 200**：
   ```bash
   for u in index.html src/main.js src/analyzer.js src/worker-pool.js sw.js lib/heic-decode.js lib/exif.js styles.css manifest.webmanifest; do
     printf "%s: " "$u"; curl -s -o /dev/null -w "%{http_code}\n" "http://localhost:8765/$u"
   done
   ```

4. **报告**：
   - 服务器地址：`http://localhost:8765`
   - 局域网真机访问地址：跑 `hostname -I` 拿到本机 IP，给用户 `http://<IP>:8765`
   - 列出所有资源状态码，有非 200 的标红提示

## 端口
固定 8765（与 settings.json 权限、smoke 脚本一致）。

## 何时用
- 真机测试前
- 用户说"跑起来"/"启动"/"打开看看"
- 改完资源想确认能加载
