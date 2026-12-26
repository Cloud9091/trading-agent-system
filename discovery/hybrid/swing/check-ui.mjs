import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { folder } from "./db.mjs";

const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--disable-background-networking", "--disable-extensions"],
});
try {
  const p = await browser.newPage(),
    errors = [];
  p.on("pageerror", (x) => errors.push(x.message));
  await p.route("https://**/*", (r) => r.abort());
  for (const name of ["dashboard", "public"]) {
    await p.goto(new URL(`${name}.html`, folder).href);
    assert.equal(await p.locator("h1").count(), 1);
    assert(await p.locator("h1").textContent());
    const form = await p.locator("form").count();
    assert.equal(form, name === "public" ? 0 : 1);
    if (form) {
      await p.getByText("내 판단 기록", { exact: false }).first().click();
      await p.locator("textarea").fill("UI smoke test");
      await p.locator("button[type=submit], form button").first().click();
      assert((await p.locator("#status").textContent()).includes("1건"));
      const [download] = await Promise.all([p.waitForEvent("download"), p.locator("#download").click()]);
      assert.equal(download.suggestedFilename(), "swing-notes.json");
    }
    for (const width of [375, 1220]) {
      await p.setViewportSize({ width, height: 920 });
      await p.evaluate(async () => {
        for (const d of document.querySelectorAll("details")) d.open = false;
        window.scrollTo(0, 0);
        await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
      });
      if (name === "dashboard")
        await p.screenshot({ path: fileURLToPath(new URL(`preview-${width}.png`, folder)) });
      await p.evaluate(() =>
        document.querySelectorAll("details").forEach((d) => {
          d.open = true;
        }),
      );
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert(!/undefined|NaN/.test(await p.locator("body").textContent()));
    }
  }
  assert.deepEqual(errors, []);
  console.log("OK · private notes, download, public output, 375/1220, no script errors");
} finally {
  await browser.close();
}
