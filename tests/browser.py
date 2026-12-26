"""Drives a real headless Edge or Chrome with real mouse and keyboard input, and logs console errors."""
import asyncio
import base64
import json
import os
import shutil
import socket
import subprocess
import tempfile
import time
import urllib.request
from pathlib import Path

import websockets

ROOT = Path(__file__).resolve().parent.parent
PLACES = [r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe", r"C:\Program Files\Microsoft\Edge\Application\msedge.exe", r"C:\Program Files\Google\Chrome\Application\chrome.exe"]
BROWSER = next((p for p in PLACES if os.path.exists(p)), None) or shutil.which("google-chrome") or shutil.which("chromium") or shutil.which("microsoft-edge")


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def stop(process):
    if os.name == "nt":
        subprocess.run(["taskkill", "/PID", str(process.pid), "/T", "/F"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    else:
        process.terminate()
    process.wait()


def post(url, **body):
    request = urllib.request.Request(url, json.dumps(body).encode(), {"Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(request))


def get(url):
    return json.load(urllib.request.urlopen(url))


class Page:
    """One browser with its own empty profile, so two of these are two devices."""

    def __init__(self, width=390, height=844):
        self.size, self.n, self.errors, self.waiting = (width, height), 0, [], {}

    async def __aenter__(self):
        self.profile = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        port = free_port()
        self.process = subprocess.Popen(
            [BROWSER, "--headless=new", f"--remote-debugging-port={port}", f"--user-data-dir={self.profile.name}", "--no-first-run", "--hide-scrollbars", "about:blank"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        pages = []
        for _ in range(100):
            try:
                pages = [t for t in get(f"http://127.0.0.1:{port}/json") if t["type"] == "page"]
                if pages:
                    break
            except OSError:
                pass
            await asyncio.sleep(0.2)
        self.ws = await websockets.connect(pages[0]["webSocketDebuggerUrl"], max_size=None)
        self.task = asyncio.create_task(self._listen())
        for domain in ("Runtime", "Log", "Page", "DOM", "Network"):
            await self.call(domain + ".enable")
        await self.call("Emulation.setDeviceMetricsOverride", width=self.size[0], height=self.size[1], deviceScaleFactor=1, mobile=True)
        await self.call("Browser.setDownloadBehavior", behavior="allow", downloadPath=self.profile.name)
        return self

    async def __aexit__(self, *_):
        self.task.cancel()
        await self.ws.close()
        stop(self.process)
        await asyncio.sleep(0.3)
        self.profile.cleanup()

    async def _listen(self):
        async for raw in self.ws:
            message = json.loads(raw)
            if "id" in message:
                self.waiting.pop(message["id"]).set_result(message.get("result", message))
                continue
            p = message.get("params", {})
            if message["method"] == "Runtime.exceptionThrown":
                self.errors.append(str(p["exceptionDetails"].get("exception", {}).get("description")))
            elif message["method"] == "Runtime.consoleAPICalled" and p["type"] in ("error", "warning", "assert"):
                self.errors.append(str(p["args"]))
            elif message["method"] == "Log.entryAdded" and p["entry"]["level"] in ("error", "warning"):
                self.errors.append(f"{p['entry']['text']} {p['entry'].get('url', '')}")

    async def call(self, method, **params):
        self.n += 1
        answer = asyncio.get_running_loop().create_future()
        self.waiting[self.n] = answer
        await self.ws.send(json.dumps({"id": self.n, "method": method, "params": params}))
        return await asyncio.wait_for(answer, 60)

    async def js(self, code):
        result = await self.call("Runtime.evaluate", expression=f"(async()=>{{{code}}})()", awaitPromise=True, returnByValue=True)
        if "exceptionDetails" in result:
            raise RuntimeError(result["exceptionDetails"]["exception"].get("description", "")[:300])
        return result["result"].get("value")

    async def until(self, code, seconds=15, what=None):
        end = time.time() + seconds
        while time.time() < end:
            try:
                if await self.js(code):
                    return
            except (RuntimeError, KeyError):
                pass  # the page is changing
            await asyncio.sleep(0.05)
        raise AssertionError(f"waited for {what or code}. The page says: {await self.text('body')}")

    async def open(self, url):
        await self.call("Page.navigate", url=url)
        await self.until("return ['app','welcome','problem'].includes(document.body.dataset.screen) && document.readyState==='complete'")

    async def reload(self):
        await self.js("window.__old = 1")
        await self.call("Page.reload")
        await self.until("return !window.__old && ['app','welcome','problem'].includes(document.body.dataset.screen)")

    async def text(self, selector):
        return await self.js(f"return document.querySelector({json.dumps(selector)})?.innerText ?? ''")

    async def sees(self, words, selector="body"):
        await self.until(f"return document.querySelector({json.dumps(selector)})?.innerText.includes({json.dumps(words)})", what=f"“{words}” in {selector}")

    async def title(self, words):
        await self.until(f"return document.querySelector('dialog[open] h2')?.textContent.includes({json.dumps(words)})", what=f"the sheet “{words}”")

    async def click(self, target):
        """Click a selector, or the button or link with these words in the open sheet or the page."""
        find = f"""const t={json.dumps(target)};const root=document.querySelector('dialog[open]')||document;
          const e=/^[#.\\[]/.test(t)?root.querySelector(t):[...root.querySelectorAll('button,label,a')].find(b=>b.innerText.includes(t));"""
        await self.until(find + "return !!e && !e.disabled", what=f"something to click: {target}")
        await asyncio.sleep(0.42)  # the app ignores taps right after a sheet changes
        x, y = await self.js(find + "e.scrollIntoView({block:'center'});await new Promise(r=>setTimeout(r,60));const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]")
        for kind in ("mousePressed", "mouseReleased"):
            await self.call("Input.dispatchMouseEvent", type=kind, x=x, y=y, button="left", clickCount=1)
        await asyncio.sleep(0.15)

    async def fill(self, selector, text):
        await self.until(f"return !!document.querySelector({json.dumps(selector)})", what=selector)
        await self.js(f"const e=document.querySelector({json.dumps(selector)});e.focus();e.select()")
        await self.call("Input.insertText", text=text)

    async def key(self, name, number, **more):
        for kind in ("keyDown", "keyUp"):
            await self.call("Input.dispatchKeyEvent", type=kind, key=name, code=name, windowsVirtualKeyCode=number, **more)
        await asyncio.sleep(0.15)

    async def upload(self, path):
        document = await self.call("DOM.getDocument")
        node = await self.call("DOM.querySelector", nodeId=document["root"]["nodeId"], selector="#ad-file")
        await self.call("DOM.setFileInputFiles", files=[str(path)], nodeId=node["nodeId"])

    async def offline(self, on):
        await self.call("Network.emulateNetworkConditions", offline=on, latency=0, downloadThroughput=-1, uploadThroughput=-1)

    async def download(self, ending):
        for _ in range(100):
            for file in Path(self.profile.name).glob("*" + ending):
                return file.read_text(encoding="utf-8")
            await asyncio.sleep(0.1)
        raise AssertionError(f"no {ending} file was downloaded")

    async def shot(self, path):
        picture = await self.call("Page.captureScreenshot", format="png")
        Path(path).write_bytes(base64.b64decode(picture["data"]))
