import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";

const here = new URL("../evaluation/research-dashboard/", import.meta.url);
const url =
  process.argv[2] === "public"
    ? "https://cloud9091.github.io/trading-agent-system/research.html?v=" + Date.now()
    : new URL("research.html", here).href;
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--disable-background-networking"],
});
try {
  for (const width of [1200, 390, 320]) {
    const p = await browser.newPage({ viewport: { width, height: 930 }, locale: "ko-KR" });
    const errors = [];
    p.on("pageerror", (err) => errors.push(err.message));
    const result = await p.goto(url, { waitUntil: "domcontentloaded", timeout: 35000 });
    assert.equal(result.status(), 200);
    if (process.argv[2] === "public")
      assert.equal(
        (await result.body()).equals(readFileSync(new URL("research.html", here))),
        true,
        "public file differs",
      );
    const visible = p.locator(".round:visible");
    assert.equal(await visible.count(), 1);
    assert(await visible.locator("h2").isVisible());
    assert.equal((await p.locator(".round").count()) >= 4, true);
    const overflow = async () =>
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "overflow " + width);
    await overflow();
    if (width !== 320) await p.screenshot({ path: here.pathname + "check-" + width + ".png" });
    const choose = p.locator("select");
    const latest = await choose.locator("option").first().getAttribute("value");
    assert.equal(await visible.getAttribute("data-round"), latest);
    const rehearsal = choose.locator('option[value^="rehearsal-"]').first();
    if (await rehearsal.count()) {
      const key = await rehearsal.getAttribute("value");
      await choose.selectOption(key);
      assert.equal(await visible.getAttribute("data-round"), key);
      assert((await visible.textContent()).includes("예약 예행 완료"));
      console.log("verified", key, await visible.locator(".ticker").allTextContents());
    }
    await choose.selectOption("check-20261228120151294");
    assert((await visible.textContent()).includes("JBHT"));
    await visible.locator("details.idea summary").first().click();
    await overflow();
    await p.locator("nav a").nth(1).click();
    assert(await p.locator('[data-experiment="g15-control"]').isVisible());
    await overflow();
    await p.locator("nav a").first().click();
    assert.equal(await visible.count(), 1);
    await p.evaluate(() => {
      for (const d of document.querySelectorAll("details")) d.open = true;
    });
    await overflow();
    assert.deepEqual(errors, []);
    console.log(result.status(), width, "OK");
    await p.close();
  }
} finally {
  await browser.close();
}
