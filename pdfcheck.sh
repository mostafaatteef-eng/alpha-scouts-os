#!/usr/bin/env bash
set -u
cd /tmp/asos2
PORT=5179
npx vite --port $PORT --strictPort > /tmp/vite2.log 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT
for i in $(seq 1 45); do sleep 1; if curl -sf -o /dev/null "http://localhost:$PORT/"; then break; fi; done

CHROME="google-chrome --headless=new --no-sandbox --disable-gpu --run-all-compositor-stages-before-draw"

# 1. the administrator's print page, the path that already existed
$CHROME --virtual-time-budget=20000 --no-pdf-header-footer --print-to-pdf=/tmp/admin.pdf \
  "http://localhost:$PORT/#/dev/preview/certificate-print" > /tmp/p1.log 2>&1
# 2. the member's print page
$CHROME --virtual-time-budget=20000 --no-pdf-header-footer --print-to-pdf=/tmp/member.pdf \
  "http://localhost:$PORT/#/dev/preview/member-certificate-print" > /tmp/p2.log 2>&1

for f in /tmp/admin.pdf /tmp/member.pdf; do
  echo "== $f $(stat -c%s $f) bytes, pages: $(pdfinfo $f 2>/dev/null | awk '/^Pages/{print $2}')"
  echo "   text: $(pdftotext $f - 2>/dev/null | tr -d '\n' | head -c 120)"
done
