import { expect, test } from "@playwright/test";

test("the MCP request dialog opens a highlighted Monaco editor without a minimap", async ({ page }) => {
  await page.goto("/en/sources/api/API-0007");
  const examples = page.getByRole("region", { name: "Request examples" });
  const mcp = examples.getByRole("heading", { name: "With MCPRouter" }).locator("..");
  await expect(mcp.locator("pre code span").filter({ hasText: "MCPROUTER_API_KEY" })).toBeVisible();
  await mcp.getByRole("button", { name: "Test request" }).click();
  await expect(page).toHaveURL(/[?&]playground=mcp/);

  const dialog = page.getByRole("dialog", { name: "Test request" });
  const editor = dialog.locator(".monaco-editor");
  await expect(editor.locator(".view-lines")).toContainText('"lang": "en"');
  await expect(editor.locator(".minimap")).toBeHidden();
  await expect(dialog.getByRole("textbox", { name: "Arguments (JSON)" })).toBeAttached();

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page).not.toHaveURL(/playground=/);
});

test("an MCP tools/list example offers a request for the matching census tool", async ({ page }) => {
  await page.goto("/zh-HK/sources/api/API-0210");
  const mcp = page.getByRole("heading", { name: "透過 MCPRouter 呼叫" }).locator("..");
  await expect(mcp.locator("pre")).toContainText("tools/list");
  await mcp.getByRole("button", { name: "測試請求" }).click();
  const dialog = page.getByRole("dialog", { name: "測試請求" });
  await expect(page).toHaveURL(/playground=mcp/);
  await expect(dialog.locator("code")).toHaveText("census_2011_ssbg");
  await expect(dialog.getByRole("combobox", { name: /^lang\b/ })).toHaveValue("tc");
  await expect(dialog.getByRole("button", { name: "執行請求" })).toBeEnabled();
});

test("the Building Business service tools open localized request forms", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/zh-HK/sources/censtatd-building-business?ref=catalogue");
  await page.getByRole("link", { name: /^architecture_selected_statistics\b/ }).click();
  const dialog = page.getByRole("dialog", { name: "測試請求" });
  await expect(page).toHaveURL(/ref=catalogue&tool=architecture_selected_statistics$/);
  await expect(dialog.locator("code")).toHaveText("architecture_selected_statistics");
  await expect(dialog.getByRole("combobox", { name: /^lang\b/ })).toHaveValue("tc");
  await expect(dialog.getByRole("spinbutton", { name: /^limit\b/ })).toHaveValue("50");
  expect(await dialog.evaluate((element) => element.scrollWidth <= window.innerWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/censtatd-building-business\?ref=catalogue$/);
});
