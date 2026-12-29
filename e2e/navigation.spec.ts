import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("開發者向けをクリックで開閉し、各文書に移動すると閉ぢる", async ({ page }) => {
  const nav = page.getByRole("navigation", { name: "main navigation" });
  const toggle = nav.getByRole("button", { name: "開發者向け" });
  const menu = nav.locator("#docs-navigation");

  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(menu).toBeHidden();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(menu).toBeVisible();
  await toggle.click();
  await expect(menu).toBeHidden();

  for (const [name, path, title] of [
    ["REST API", "/docs/api", "API"],
    ["MCP", "/docs/mcp", "MCP"],
    ["GraphQL", "/docs/graphql", "GraphQL"],
  ]) {
    await toggle.click();
    const link = nav.getByRole("link", { name, exact: true });
    await expect(link).toBeInViewport({ ratio: 1 });
    await link.click();
    await expect(page).toHaveURL(path);
    await expect(page).toHaveTitle(`${title} | 帝國火星曆`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(menu).toBeHidden();
  }
});

test("キーボードで文書を選び、Escape でボタンにフォーカスを戾す", async ({ page }) => {
  const nav = page.getByRole("navigation", { name: "main navigation" });
  const toggle = nav.getByRole("button", { name: "開發者向け" });

  await toggle.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(nav.getByRole("link", { name: "REST API" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(nav.locator("#docs-navigation")).toBeHidden();

  await page.keyboard.press("Tab");
  await expect(nav.locator("#docs-navigation :focus")).toHaveCount(0);
  await page.keyboard.press("Shift+Tab");
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(nav.getByRole("link", { name: "MCP" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/docs/mcp");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});
