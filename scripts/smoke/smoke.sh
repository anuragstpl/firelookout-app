#!/usr/bin/env bash
# Smoke test on an emulator: a look at the first fire, three days with the autopilot, the
# season report, back to the title.
PKG=com.anuragstpl.firelookout
source "$(dirname "$0")/${SMOKE_HEAD:-head.sh}"
shot 01-title
connect
js "JSON.stringify({banner: getComputedStyle(document.documentElement).getPropertyValue('--banner'), top: getComputedStyle(document.documentElement).getPropertyValue('--top'), text: __g.text().slice(0,60)})"
js "__g.lookDay(10)"
shot 02-smoke
js "__g.autoDay(0.6)"
shot 03-report
js "__g.autoDay(0.6)"
shot 04-report-2
js "__g.autoDay(0.6)"
shot 05-report-3
js "(async()=>{__g.go.title(); await new Promise(r=>setTimeout(r,800)); [...document.querySelectorAll('button')].find(b=>b.textContent.includes('Season report')).click(); await new Promise(r=>setTimeout(r,1200)); return __g.text().slice(0,120)})()"
shot 06-season
js "(async()=>{__g.go.title(); await new Promise(r=>setTimeout(r,1500)); return __g.core('state',{})})()"
shot 07-title
finish
