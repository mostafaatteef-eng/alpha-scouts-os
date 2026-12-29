#!/usr/bin/env bash
set -u
cd /tmp/asos2
PORT=5181
npx vite --port $PORT --strictPort > /tmp/vite4.log 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT
READY=no
for i in $(seq 1 45); do sleep 1; if curl -sf -o /dev/null "http://localhost:$PORT/"; then READY=yes; echo "server up after ${i}s"; break; fi; done
echo "ready=$READY"
tail -3 /tmp/vite4.log

CHROME="google-chrome --headless=new --no-sandbox --disable-gpu --hide-scrollbars"

# the exact invocation that produced a PDF earlier, on the print page, longer budget
$CHROME --virtual-time-budget=12000 --no-pdf-header-footer --print-to-pdf=/tmp/m1.pdf \
  "http://localhost:$PORT/#/dev/preview/member-certificate-print" > /tmp/m1.log 2>&1
echo "print-page exit=$? size=$(stat -c%s /tmp/m1.pdf 2>/dev/null || echo missing)"
pdftotext /tmp/m1.pdf - 2>/dev/null | tr -d '\n' | head -c 200; echo

# the same page as a screenshot, to prove the route mounts at all in this run
$CHROME --window-size=1280,1000 --virtual-time-budget=12000 --screenshot=/tmp/m1.png \
  "http://localhost:$PORT/#/dev/preview/member-certificate-print" > /tmp/m1s.log 2>&1
echo "screenshot size=$(stat -c%s /tmp/m1.png 2>/dev/null || echo missing)"
