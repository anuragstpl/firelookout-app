#!/usr/bin/env bash
# Store screenshots (1080x1920, no banner).
PKG=com.anuragstpl.firelookout
source "$(dirname "$0")/${SMOKE_HEAD:-head.sh}"
source "$(dirname "$0")/${STORE_HEAD:-store-head.sh}"
store_setup
for i in 1 2 3 4 5 6; do js "__g.autoDay(0.5)"; done
js "(async()=>{__g.go.title(); await new Promise(r=>setTimeout(r,1500)); return 'ok'})()"
sshot 1-title 1
js "__g.lookDay(12)"
sshot 2-smoke 0
js "__g.autoDay(0.6)"
sshot 3-report 1
js "__g.lookDay(30)"
sshot 4-busy-day 0
js "(async()=>{__g.go.title(); await new Promise(r=>setTimeout(r,800)); [...document.querySelectorAll('button')].find(b=>b.textContent.includes('Season report')).click(); await new Promise(r=>setTimeout(r,1200)); return 'ok'})()"
sshot 5-season 1
finish
