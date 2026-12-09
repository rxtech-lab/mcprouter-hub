import { expect, test } from "@playwright/test";

test("localized service HTML exposes canonical, hreflang, RxLab and unique metadata before JavaScript", async ({ request }) => {
  const response = await request.get("/zh-HK/sources/hko-weather?chat=1&fullscreen=1", { headers: { "Accept-Language": "en", "User-Agent": "Googlebot" } });
  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(html).toContain('lang="zh-HK"');
  expect(html).toContain('rel="canonical" href="http://localhost:3199/zh-HK/sources/hko-weather"');
  expect(html).toContain('hrefLang="en"');
  expect(html).toContain('hrefLang="zh-CN"');
  expect(html).toContain('href="https://rxlab.app"');
  expect(html).toContain('"@type":"Organization"');
  expect(html).toContain("香港天氣與警告 MCP");
});

test("metadata keeps pagination and excludes searches and private pages", async ({ page }) => {
  await page.goto("/en/sources/apis?page=2");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "http://localhost:3199/en/sources/apis?page=2");
  await page.goto("/en/sources/apis?q=weather");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await page.goto("/login");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
});

test("guides, language changes, and search navigation retain stable locale URLs", async ({ page }) => {
  await page.goto("/zh-HK/guides/cursor?method=api-key");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Cursor");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "http://localhost:3199/zh-HK/guides/cursor");
  await page.getByRole("banner").getByRole("button", { name: "搜尋", exact: true }).click();
  await page.getByRole("dialog", { name: "搜尋", exact: true }).getByRole("option", { name: "數據來源", exact: true }).click();
  await expect(page).toHaveURL(/\/zh-HK\/sources$/);
  await page.goto("/zh-HK/sources/providers");
  await expect(page.getByRole("search")).toHaveAttribute("action", "/zh-HK/sources/providers");
  await page.getByRole("banner").getByRole("button", { name: "語言" }).click();
  await page.getByRole("menuitemradio", { name: "English" }).click();
  await expect(page).toHaveURL(/\/en\/sources\/providers$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("robots and sitemap publish canonical content, excluding account and transient states", async ({ request }) => {
  const robots = await request.get("/robots.txt");
  expect(robots.ok()).toBe(true);
  expect(await robots.text()).toContain("Sitemap: http://localhost:3199/sitemap.xml");
  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.ok()).toBe(true);
  const xml = await sitemap.text();
  expect(xml).toContain("/en/sources/hko-weather</loc>");
  expect(xml).toContain("/zh-HK/guides/cursor</loc>");
  expect(xml).toContain("/zh-HK/sources/apis/hong-kong</loc>");
  expect(xml).toContain("/en/sources/api/API-0014</loc>");
  expect(xml).not.toMatch(/\/dashboard|\/keys|\?chat=|\?q=/);
});

test("the Hong Kong API directory and both request examples are visible in initial crawler HTML", async ({ request }) => {
  const options = { headers: { "User-Agent": "Googlebot" } };
  const hub = await request.get("/zh-HK/sources/apis/hong-kong", options);
  expect(hub.status()).toBe(200);
  const hubHtml = await hub.text();
  expect(hubHtml).toContain("香港開放數據 API");
  expect(hubHtml).toContain('href="/zh-HK/sources/api/API-0014"');
  expect(hubHtml).toContain('rel="canonical" href="http://localhost:3199/zh-HK/sources/apis/hong-kong"');
  expect(hubHtml).toContain('name="robots" content="index, follow"');

  const reference = await request.get("/en/sources/api/API-0014", options);
  expect(reference.status()).toBe(200);
  const referenceHtml = await reference.text();
  expect(referenceHtml).toContain("MTR Next Train API");
  expect(referenceHtml).toContain('name="robots" content="index, follow"');
  expect(referenceHtml).toContain('rel="canonical" href="http://localhost:3199/en/sources/api/API-0014"');
  expect(referenceHtml).toContain("http://localhost:3199/api/mcp/s/mtr/streamable");
  expect(referenceHtml).toContain("MCPROUTER_API_KEY");
  expect(referenceHtml).toContain("mtr_next_train");
  expect(referenceHtml).toContain("getSchedule.php?line=TML&amp;sta=HUH&amp;lang=EN");
});

test("the API directory links to canonical articles and keeps dialog URLs out of the index", async ({ request }) => {
  const options = { headers: { "User-Agent": "Googlebot" } };
  const directory = await request.get("/en/sources/apis", options);
  expect(directory.status()).toBe(200);
  expect(await directory.text()).toContain('href="/en/sources/api/API-0014"');
  const dialog = await request.get("/en/sources/apis?page=2&api=API-0014", options);
  expect(dialog.status()).toBe(200);
  const dialogHtml = await dialog.text();
  expect(dialogHtml).toContain('name="robots" content="noindex, follow"');
  expect(dialogHtml).toContain('rel="canonical" href="http://localhost:3199/en/sources/api/API-0014"');
});

for (const { entry, path, locale } of [
  { entry: "service", path: "/en/sources/hko-weather", locale: "en" },
  { entry: "tracker dialog", path: "/zh-HK/sources/apis?api=API-0014", locale: "zh-HK" },
]) {
  test(`API detail pages have their own canonical and return 404 for unknown IDs (${entry})`, async ({ page, request }) => {
    // Slow hydration reproduces an early client navigation leaving orphaned SSR
    // metadata in the head. Document navigation must replace it in both flows.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 12 });
    await page.goto(path);
    const scope = entry === "tracker dialog" ? page.getByRole("dialog") : page;
    const link = scope.locator(`a[href^="/${locale}/sources/api/"]`).first();
    const href = await link.getAttribute("href");
    expect(href).toBeTruthy();
    await link.click();
    await expect(page).toHaveURL(`http://localhost:3199${href}`);
    // Check the complete set so persistent duplicates still fail the assertion.
    await expect.poll(() => page.locator('link[rel="canonical"]').evaluateAll(
      (links) => links.map((link) => link.getAttribute("href")),
    )).toEqual([`http://localhost:3199${href}`]);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect((await request.get(`/${locale}/sources/api/does-not-exist`)).status()).toBe(404);
    expect((await request.get(`/${locale}/guides/does-not-exist`)).status()).toBe(404);
  });
}

test("public guides and service content fit a mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/en/guides", "/zh-HK/guides/cursor", "/en/sources/hko-weather", "/zh-HK/sources/apis/hong-kong", "/en/sources/api/API-0014"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await page.screenshot({ path: "/tmp/mcprouter-seo-service-mobile.png", fullPage: true, animations: "disabled" });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/en/guides/cursor");
  await page.screenshot({ path: "/tmp/mcprouter-seo-guide-desktop.png", fullPage: true, animations: "disabled" });
});
