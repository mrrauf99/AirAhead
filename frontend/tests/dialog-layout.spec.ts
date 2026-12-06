import { test, expect } from "@playwright/test";
import { stubArchive } from "./archiveStub";

test.use({
  launchOptions: {
    ignoreDefaultArgs: ["--hide-scrollbars"],
    args: ["--disable-features=OverlayScrollbar"],
  },
  reducedMotion: "reduce",
});

test("opening and closing a dialog keeps the page in place", async ({
  page,
}) => {
  await stubArchive(page);
  const layout = () =>
    page.locator("header .wrap, main").evaluateAll((elements) =>
      elements.map((element) => {
        const { x, width } = element.getBoundingClientRect();
        return { x, width };
      }),
    );

  for (const [width, name] of [
    [1280, /Los Angeles County/],
    [1280, /Target date/],
    [390, "Menu"],
  ] as const) {
    await page.setViewportSize({ width, height: 600 });
    await page.goto("/?view=historical");
    await expect(page.locator(".quantity strong")).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const trigger = page.getByRole("button", { name });
    await trigger.focus();
    const before = await layout();
    const scroll = await page.evaluate(() => window.scrollY);

    await trigger.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
    expect(await layout()).toEqual(before);
    await page.mouse.move(5, 300);
    await page.mouse.wheel(0, 200);
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
    expect(await page.evaluate(() => window.scrollY)).toBe(scroll);

    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    expect(await layout()).toEqual(before);
    await page.mouse.wheel(0, 200);
    await expect
      .poll(() => page.evaluate(() => window.scrollY))
      .toBeGreaterThan(scroll);
  }
});
