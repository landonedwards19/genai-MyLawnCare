---
name: Headless browser hand checks
description: How to hand-check page features (localStorage, downloads, print, clipboard) without the testing subagent.
---
Chromium is on PATH; drive it over CDP from a plain Node script (Node 24 has global WebSocket and fetch): Page.reload, Runtime.evaluate, Browser.setDownloadBehavior (downloadWillBegin gives the file name), Emulation.setEmulatedMedia print, Page.printToPDF, then pdftoppm to view pages.

**Why:** cheaper and repeatable compared with a full browser-agent run, and it can seed localStorage directly.

**How to apply:** clipboard writes need a real Input.dispatchMouseEvent click plus Browser.grantPermissions; element.click() from Runtime.evaluate has no user activation, so copy fails. Vite modules can be imported in the page with import("/src/....js").
