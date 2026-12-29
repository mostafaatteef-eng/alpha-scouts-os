#!/usr/bin/env bash
set -u
cd /tmp/asos2
PORT=5180
npx vite --port $PORT --strictPort > /tmp/vite3.log 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT
for i in $(seq 1 45); do sleep 1; if curl -sf -o /dev/null "http://localhost:$PORT/"; then break; fi; done

CHROME="google-chrome --headless=new --no-sandbox --disable-gpu"

# A: an ordinary page with the same app and the same router. If this has text, the harness works.
timeout 30 $CHROME --virtual-time-budget=9000 --no-pdf-header-footer --print-to-pdf=/tmp/list.pdf \
  "http://localhost:$PORT/#/dev/preview/member-certificates" > /tmp/pa.log 2>&1
echo "A exit=$?"

# B: the print page.
timeout 30 $CHROME --virtual-time-budget=9000 --no-pdf-header-footer --print-to-pdf=/tmp/member.pdf \
  "http://localhost:$PORT/#/dev/preview/member-certificate-print" > /tmp/pb.log 2>&1
echo "B exit=$?"

for f in /tmp/list.pdf /tmp/member.pdf; do
  if [ -f "$f" ]; then
    echo "== $f $(stat -c%s $f) bytes, pages: $(pdfinfo $f 2>/dev/null | awk '/^Pages/{print $2}')"
    echo "   text: $(pdftotext $f - 2>/dev/null | tr -d '\n' | head -c 200)"
  else
    echo "== $f MISSING"
  fi
done
grep -iE "error|fail" /tmp/pb.log | head -3
