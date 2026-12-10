#!/bin/bash
set -e

# 1. 装 cloudflared（如果没装）
if ! command -v cloudflared &>/dev/null; then
  echo "正在装 cloudflared..."
  curl -L https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb -o /tmp/cloudflared.deb
  sudo dpkg -i /tmp/cloudflared.deb
fi
echo "cloudflared 版本: $(cloudflared --version)"

# 2. 设口令（用户可改这一行）
PASS="请把这里换成你自己的长口令至少16字"
cd "$(dirname "$0")"
node tools/remote-password.js "$PASS"

# 3. 起底座（后台）
echo "起底座..."
FREEBUFF_HOST=0.0.0.0 FREEBUFF_PORT=3000 node runtime/server.js > /tmp/devbase-server.log 2>&1 &
SERVER_PID=$!
sleep 2
curl -s http://127.0.0.1:3000/api/health
echo ""

# 4. 起隧道（后台）
echo "起隧道..."
cloudflared tunnel --url http://127.0.0.1:3000 > /tmp/devbase-tunnel.log 2>&1 &
TUNNEL_PID=$!
sleep 5

# 5. 打印隧道地址
echo "==== 隧道地址 ===="
grep -o 'https://[^ ]*trycloudflare.com' /tmp/devbase-tunnel.log | head -1
echo "=================="
echo "底座 PID: $SERVER_PID  隧道 PID: $TUNNEL_PID"
echo "口令: $PASS"
echo "手机打开上面的 https 地址，输口令进入。"
echo "关掉: kill $SERVER_PID $TUNNEL_PID"
