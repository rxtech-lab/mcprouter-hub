import { expect, test } from "@playwright/test";
import manifest from "../generated/manifest.json";

test("WhatsApp is unavailable while Telegram remains discoverable", async ({ request }) => {
  for (const path of ["/", "/keys"]) {
    const response = await request.get(path);
    expect(response.ok()).toBe(true);
    const html = await response.text();
    expect(html).toContain("Telegram");
    expect(html).not.toMatch(/whatsapp|wa\.me\//i);
  }
  expect((await request.get("/keys/whatsapp")).status()).toBe(404);
  expect((await request.get("/whatsapp/link?token=expired")).status()).toBe(404);
  expect((await request.post("/api/whatsapp", { data: {} })).status()).toBe(404);
});

test("data sources: services, a service's tools, and provider search", async ({ page }) => {
  await page.goto("/");
  const services = page.locator("#services");
  await expect(services.locator("li")).toHaveCount(Math.min(30, manifest.services.length));
  await expect(services).toContainText(`Showing ${Math.min(30, manifest.services.length)} of ${manifest.services.length} services`);
  await page.getByRole("link", { name: "View all services" }).click();
  await expect(page.getByRole("heading", { name: "Data sources" })).toBeVisible();

  await page.getByRole("link", { name: /Hong Kong Weather & Warnings MCP/ }).click();
  await expect(page.getByRole("heading", { name: "Hong Kong Weather & Warnings MCP" })).toBeVisible();
  await expect(page.getByText("hko_current_weather")).toBeVisible();

  await page.goto("/sources/providers?q=zzzz-no-such-provider");
  await expect(page.getByText("No providers match")).toBeVisible();
});

test("the landing page hero is a live chat with member usage", async ({ page }) => {
  await page.goto("/");
  const chat = page.getByTestId("hero-chat");
  await expect(chat.getByRole("textbox", { name: "Message" })).toBeVisible();
  // The e2e server uses DEV_BYPASS_AUTH, so the visitor is a signed-in member.
  const allowance = chat.getByTestId("chat-allowance");
  await expect(allowance.getByRole("link", { name: /^Chat allowance:/ })).toHaveAttribute("href", "/billing");
  await expect(allowance.getByRole("link", { name: /^MCP calls:/ })).toHaveAttribute("href", "/usage");
  await expect(allowance.getByRole("link", { name: /^Premium MCP calls:/ })).toHaveAttribute("href", "/usage?meter=premium");
  await expect(allowance).toContainText("Chat and tool calls are free on this deployment.");
  await expect(chat.getByRole("textbox", { name: "Message" })).toBeEnabled();
});

test("landing pricing links to dedicated billing on desktop and mobile", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "View pricing", exact: true }).click();
  await expect(page).toHaveURL(/#pricing$/);
  const pricing = page.locator("section#pricing");
  await expect(pricing.getByRole("heading", { name: "A plan for every assistant" })).toBeVisible();
  await expect(pricing.locator('a[href="/billing"]').first()).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await pricing.scrollIntoViewIfNeeded();
  await expect(pricing.getByRole("heading", { name: "A plan for every assistant" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("API tracker: filter by status and open an API's details", async ({ page }) => {
  await page.goto("/sources");
  await page.getByRole("link", { name: /^APIs/ }).click();
  await expect(page).toHaveURL(/\/sources\/apis$/);
  await page.getByRole("link", { name: /^Coming soon/ }).click();
  await expect(page).toHaveURL(/status=coming-soon/);
  await expect(page.getByTestId("api-list").getByText("Implemented")).toHaveCount(0);

  await page.goto("/sources/apis?api=API-0014");
  const dialog = page.getByRole("dialog", { name: "MTR next train" });
  await expect(dialog.getByText("API-0014")).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(page).toHaveURL(/\/sources\/apis$/);
});
