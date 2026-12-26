const { chromium } = require("playwright-core");
const { pathToFileURL } = require("node:url");
const { resolve } = require("node:path");
const assert = require("node:assert/strict");

(async () => {
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--disable-background-networking"],
  });
  try {
    const page = await browser.newPage();
    const errors = [];
    const outbound = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await page.route(/^https?:/, (route) => {
      outbound.push(route.request().url());
      return route.abort();
    });
    await page.goto(pathToFileURL(resolve("review.html")).href);
    assert.equal(await page.inputValue("#date"), "2024-12-25");
    assert(await page.isDisabled("#back"));
    await page.click("#next");
    assert.equal(await page.inputValue("#date"), "2024-12-26");
    const report = await page.evaluate(() => {
      const set = JSON.parse(document.getElementById("data").textContent);
      const broken = [];
      let count = 0;
      const date = document.getElementById("date");
      for (const d of Object.keys(set)) {
        date.value = d;
        date.dispatchEvent(new Event("change"));
        if (
          !document.querySelector("#list article") ||
          !document.querySelector("#after article") ||
          document.querySelectorAll("#list article").length !== set[d].data[0].length ||
          document.querySelectorAll("#after article").length !== set[d].data[1].length ||
          document.querySelectorAll("#direct article").length !== set[d].data[2].length ||
          Array.from(document.links).some((a) => !["https:", "http:"].includes(a.protocol))
        ) broken.push(d);
        count++;
      }
      return { count, broken };
    });
    assert.equal(report.count, 730);
    assert.deepEqual(report.broken, []);
    assert(await page.isDisabled("#next"));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.fill("#date", "2025-01-27");
    await page.dispatchEvent("#date","change");
    assert.match(await page.innerText("#list"), /deepseek/i);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    assert.deepEqual(errors, []);
    assert.deepEqual(outbound, []);
    console.log("checked all 730 days, dates, mobile width, links and offline rendering");
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
