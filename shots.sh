#!/usr/bin/env bash
# Serve the app in development mode (the only mode that carries /dev/preview), then look at the two new screens at a
# phone width and a laptop width, and print the certificate page to a real PDF with Chrome's own print pipeline.
set -u
cd /tmp/asos2
PORT=5178
npx vite --port $PORT --strictPort > /tmp/vite.log 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT

for i in $(seq 1 45); do
  sleep 1
  if curl -sf -o /dev/null "http://localhost:$PORT/"; then echo "server up after ${i}s"; break; fi
done

SHOT=/downloads
mkdir -p "$SHOT"

CHROME="google-chrome --headless=new --no-sandbox --disable-gpu --hide-scrollbars --force-device-scale-factor=1"

$CHROME --window-size=390,1400 --virtual-time-budget=8000 \
  --screenshot="$SHOT/member-certificates-390.png" \
  "http://localhost:$PORT/#/dev/preview/member-certificates" > /tmp/chrome1.log 2>&1
echo "list 390: $?"

$CHROME --window-size=1280,1100 --virtual-time-budget=8000 \
  --screenshot="$SHOT/member-certificates-1280.png" \
  "http://localhost:$PORT/#/dev/preview/member-certificates" > /tmp/chrome2.log 2>&1
echo "list 1280: $?"

$CHROME --window-size=390,1400 --virtual-time-budget=8000 \
  --screenshot="$SHOT/member-certificate-print-390.png" \
  "http://localhost:$PORT/#/dev/preview/member-certificate-print" > /tmp/chrome3.log 2>&1
echo "print 390: $?"

$CHROME --window-size=1280,1100 --virtual-time-budget=8000 \
  --screenshot="$SHOT/member-certificate-print-1280.png" \
  "http://localhost:$PORT/#/dev/preview/member-certificate-print" > /tmp/chrome4.log 2>&1
echo "print 1280: $?"

$CHROME --virtual-time-budget=9000 --no-pdf-header-footer \
  --print-to-pdf="$SHOT/member-certificate.pdf" \
  "http://localhost:$PORT/#/dev/preview/member-certificate-print" > /tmp/chrome5.log 2>&1
echo "pdf: $?"

ls -la "$SHOT" | tail -8
