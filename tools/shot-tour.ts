/**
 * Play the recorded session in the page and take screenshots (README figure, checks).
 *   npx tsx tools/shot-tour.ts <base url> <out dir> [w] [h]
 */
import { chromium } from "playwright-core";
const [base, out, w = "1400", h = "820"] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
const p = await b.newPage({ viewport: { width: Number(w), height: Number(h) } });
const errs: string[] = [];
p.on("pageerror", (e) => errs.push(e.message));
p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
await p.goto(`${base}?mode=replay`);
await p.waitForFunction("window.__sp && window.__sp.ready", null, { timeout: 120000 });
await p.waitForTimeout(800);
await p.screenshot({ path: `${out}/tour-0.png` });
for (let i = 1; i <= 9; i++) {
  await p.evaluate("window.__sp.nextStep()");
  await p.waitForTimeout(400);
  if (i === 3 || i === 9) await p.screenshot({ path: `${out}/tour-${i}.png` });
}
const st = await p.evaluate("JSON.stringify(window.__sp.state.objects.map(o => o.id + ':' + o.asset))");
console.log("objects", st, "errors", JSON.stringify(errs));
await b.close();
