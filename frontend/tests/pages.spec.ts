import { test, expect } from "@playwright/test";
import pages from "../src/pages.json" with { type: "json" };
import { airData, basics, census, guides } from "../src/archive";

test.use({ reducedMotion: "reduce" });

test.beforeEach(async ({ page }) => {
  // Navigation and focus checks never need a model response or provider data.
  await page.route("https://**/*", (route) => route.abort());
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/counties" || path === "/api/live/counties") {
      return route.fulfill({
        json: [{ geoid: "06037", name: "Los Angeles County", state: "CA" }],
      });
    }
    if (path === "/api/availability") {
      return route.fulfill({ json: { observed: [], predictable: [] } });
    }
    return route.fulfill({ status: 404 });
  });
});

test("the three views share navigation and follow browser history", async ({
  page,
}) => {
  await page.goto("/");
  const views = page.locator("header .mode");
  await expect(views.locator("a")).toHaveText([
    "Hourly forecast",
    "County forecast",
    "Historical",
  ]);
  await expect(page.locator('header a[href="/"]')).toHaveCount(2);
  for (const [name, url] of [
    ["Hourly forecast", "/"],
    ["County forecast", "/?view=future"],
    ["Historical", "/?view=historical"],
  ]) {
    const link = views.getByRole("link", { name, exact: true });
    await expect(link).toHaveAttribute("href", url);
    await link.click();
    await expect(page).toHaveURL(url);
    await expect(views.locator("[aria-current=page]")).toHaveText(name);
    await expect(page.locator("footer nav a")).toHaveCount(4);
  }
  await page.reload();
  await expect(views.locator("[aria-current=page]")).toHaveText("Historical");
  await page.goBack();
  await expect(views.locator("[aria-current=page]")).toHaveText(
    "County forecast",
  );
  const brand = page.locator("header").getByRole("link", { name: "AirAhead home" });
  await brand.hover();
  await expect(brand).toHaveCSS("text-decoration-line", "none");
  await brand.click();
  await expect(page).toHaveURL("/");
  await expect(views.locator("[aria-current=page]")).toHaveText(
    "Hourly forecast",
  );
});

test("the header underline grows on click and stays on the current page", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/faq");
  const guide = page.getByRole("link", { name: "AQI guide", exact: true });
  const underlineScale = () => guide.evaluate((link) =>
    new DOMMatrix(getComputedStyle(link, "::after").transform).a,
  );
  await expect.poll(underlineScale).toBe(0);
  await guide.evaluate((link) => {
    link.addEventListener("transitionrun", (event) => {
      if (
        event instanceof TransitionEvent &&
        event.pseudoElement === "::after" &&
        event.propertyName === "transform"
      ) {
        link.dataset.underlineAnimated = "true";
      }
    });
  });
  await guide.hover();
  await guide.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  }));
  await expect.poll(underlineScale).toBe(0);

  await guide.click();
  await expect(guide).toHaveAttribute("aria-current", "page");
  await expect(guide).toHaveAttribute("data-underline-animated", "true");
  await page.mouse.move(0, 0);
  await expect.poll(underlineScale).toBe(1);

  await page.getByRole("link", { name: "Methodology", exact: true }).click();
  await expect.poll(underlineScale).toBe(0);

  await page.emulateMedia({ reducedMotion: "reduce" });
  const duration = await guide.evaluate((link) =>
    getComputedStyle(link, "::after").transitionDuration,
  );
  expect(duration).toBe("0s");
});

test("page navigation fades after clicks and respects reduced motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/faq");
  const main = page.locator("main");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(pages.faq.title);
  // Read the animations at each route commit, before a short fade can finish.
  await page.evaluate(() => {
    const title = document.querySelector("title")!;
    const main = document.querySelector("main")!;
    new MutationObserver(() => {
      main.dataset.navigationAnimations = String(main.getAnimations().length);
    }).observe(title, { childList: true, characterData: true, subtree: true });
  });

  await page.getByRole("link", { name: "County forecast", exact: true }).click();
  await expect(page).toHaveURL("/?view=future");
  await expect(main).toHaveAttribute("data-navigation-animations", "1");

  await page.getByRole("link", { name: "AQI guide", exact: true }).press("Enter");
  await expect(page).toHaveURL("/aqi-guide");
  await expect(main).toHaveAttribute("data-navigation-animations", "0");
  await expect(main).toBeFocused();

  await page.setViewportSize({ width: 390, height: 844 });
  const menu = page.getByRole("button", { name: "Menu" });
  const drawer = page.getByRole("dialog", { name: "Menu" });
  await menu.click();
  await drawer.getByRole("link", { name: "Historical", exact: true }).click();
  await expect(page).toHaveURL("/?view=historical");
  await expect(main).toHaveAttribute("data-navigation-animations", "1");
  await expect(drawer).toBeHidden();

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("link", { name: "About", exact: true }).click();
  await expect(page).toHaveURL("/about");
  await expect(main).toHaveAttribute("data-navigation-animations", "0");
});

test("methodology displays the saved county study from FastAPI", async ({ page }) => {
  await page.unroute("**/api/**");
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/methodology");
  const table = page.getByRole("table", { name: "County forecast errors on matching targets" });
  await expect(table.getByRole("row", { name: /AirAhead LightGBM/ })).toContainText("11.85 AQI");
  await expect(table.getByRole("row", { name: /County-month climatology/ })).toContainText("10.87 AQI");
  await expect(page.getByText(/missed 4,665 of 4,665/)).toBeVisible();
  expect(
    await table.evaluate((node) => {
      const { left, right } = node.getBoundingClientRect();
      return left >= 0 && right <= window.innerWidth;
    }),
  ).toBeTruthy();
});

test("reading page links stay unique and direct routes support reload", async ({
  page,
}, info) => {
  const issues: string[] = [];
  page.on("pageerror", (e) => issues.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.locator("header .primary a")).toHaveText([
    "AQI guide",
    "Methodology",
  ]);
  const footer = page.locator("footer");
  const footerHome = footer.getByRole("link", { name: "AirAhead home" });
  const year = await page.evaluate(() => new Date().getFullYear());
  await expect(footerHome).toHaveAttribute("href", "/");
  await expect(footer.locator("small")).toHaveText(`© ${year} AirAhead. All rights reserved.`);
  await expect(footer.locator("p")).toHaveText([
    "Know your air before you step out.",
    "Explore hourly air quality forecasts, county estimates, and historical AQI across the United States.",
  ]);
  await expect(page).toHaveTitle(/ · AirAhead$/);
  await expect(
    footer.getByRole("list", { name: "Resources" }).getByRole("link"),
  ).toHaveText(["Data sources", "FAQ"]);
  await expect(
    footer.getByRole("list", { name: "Information" }).getByRole("link"),
  ).toHaveText(["About", "Privacy"]);
  await expect(page.locator("footer button, footer a[target]")).toHaveCount(0);
  for (const [slug, item] of Object.entries(pages)) {
    const destination = page.locator(
      `header a[href="/${slug}"], footer a[href="/${slug}"]`,
    );
    if (slug === "accessibility") {
      await expect(destination).toHaveCount(0);
      await page.goto("/accessibility");
    } else {
      await expect(destination).toHaveCount(1);
      await destination.click();
    }
    await expect(page).toHaveURL("/" + slug);
    await expect(page.locator("h1")).toHaveText(item.title);
    const response = await page.reload();
    expect(response?.status()).toBe(200);
    await expect(page.locator("h1")).toHaveText(item.title);
    await expect(page.locator("header .brand")).toBeVisible();
    await expect(page.locator("header a[target]")).toHaveCount(0);
    await expect(page.locator(".mode [aria-current], .pageLinks")).toHaveCount(
      0,
    );
    for (const width of [1440, 1024, 920, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => document.fonts.ready);
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth - document.body.clientWidth,
        ),
      ).toBe(0);
      if (
        (width === 1440 && slug === "methodology") ||
        (width === 390 && slug === "aqi-guide")
      ) {
        await page.screenshot({
          path: info.outputPath(slug + ".png"),
          fullPage: true,
        });
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  await footerHome.click();
  await expect(page).toHaveURL("/");
  expect(issues).toEqual([]);
});

test("articles link directly to official resources without repeating site navigation", async ({
  page,
}) => {
  const resources: Record<string, string[]> = {
    "aqi-guide": [basics, guides],
    methodology: [airData, census, "https://www.airnow.gov/"],
  };
  for (const [slug, item] of Object.entries(pages)) {
    await page.goto("/" + slug);
    await expect(page.locator("main")).not.toContainText(/\b[Dd]emo\b/);
    if (slug !== "methodology") {
      await expect(page.locator("main")).not.toContainText("AirNow");
    }
    await expect(page.locator("h1")).toHaveText(item.title);
    const expected = resources[slug] ?? [];
    const links = page.locator("article a");
    await expect(links).toHaveCount(expected.length);
    expect(
      await links.evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute("href")),
      ),
    ).toEqual(expected);
    await expect(page.locator('article a[target="_blank"]')).toHaveCount(
      expected.length,
    );
  }
});

test("mobile menu supports dismissal and keyboard navigation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/faq");
  const menu = page.locator("header .menu");
  await expect(page.locator("header .mode")).toBeHidden();
  await expect(page.locator("header .primary")).toBeHidden();
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await menu.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await expect(dialog.getByRole("link")).toHaveText([
    "Hourly forecast",
    "County forecast",
    "Historical",
    "AQI guide",
    "Methodology",
  ]);
  await expect(dialog.getByText("AQI guide")).toHaveAttribute(
    "href",
    "/aqi-guide",
  );
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(menu).toBeFocused();
  await page.keyboard.press("Enter");
  await dialog.getByText("Methodology").press("Enter");
  await expect(page.locator("h1")).toHaveText("Methodology");
  await expect(page.locator("main")).toBeFocused();
  await menu.click();
  await dialog
    .getByRole("link", { name: "County forecast", exact: true })
    .click();
  await expect(page).toHaveURL("/?view=future");
  await expect(dialog).toBeHidden();
  await menu.click();
  await expect(
    dialog.getByRole("link", { name: "County forecast", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await page.setViewportSize({ width: 961, height: 844 });
  await expect(dialog).toBeHidden();
  await expect(page.locator("header .mode")).toBeVisible();
});

test("the drawer slides in and closes on a backdrop click", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/faq");
  await page.getByRole("button", { name: "Menu" }).click();
  const drawer = page.getByRole("dialog", { name: "Menu" });
  await expect(drawer).toHaveCSS(
    "transition-property",
    "transform, overlay, display",
  );
  await expect(drawer).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
  await page.mouse.click(16, 240);
  await expect(drawer).toBeHidden();
  await expect(page.getByRole("button", { name: "Menu" })).toBeFocused();
});

test("skip link and reading page navigation focus the main content", async ({
  page,
}) => {
  await page.goto("/methodology");
  // Navigation can finish before React mounts the first focusable element.
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeAttached();
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();
  await page
    .locator("footer")
    .getByRole("link", { name: "About" })
    .press("Enter");
  await expect(page.locator("h1")).toHaveText("About AirAhead");
  await expect(page.locator("main")).toBeFocused();
  await page.goBack();
  await expect(page.locator("h1")).toHaveText("Methodology");
  await expect(page.locator("main")).toBeFocused();
});

test("data sources are a Methodology section that old links reach", async ({
  page,
}) => {
  await page.unroute("**/api/**");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/data-sources");
  await expect(page).toHaveURL("/methodology#data-sources");
  const section = page.locator("#data-sources");
  await expect(
    section.getByRole("heading", { level: 2, name: "Data Sources & Provenance" }),
  ).toBeVisible();
  await expect(section.getByRole("heading", { level: 3 })).toHaveCount(6);
  await expect(section).toBeFocused();
  // The evaluation above loads later and must not push the section away.
  await expect(page.getByRole("table", { name: /County forecast errors/ })).toBeVisible();
  const top = () => section.evaluate((node) => node.getBoundingClientRect().top);
  expect(Math.abs(await top())).toBeLessThan(80);

  await page.goto("/about");
  await page.locator("footer").getByRole("link", { name: "Data sources" }).click();
  await expect(page).toHaveURL("/methodology#data-sources");
  await expect(section).toBeFocused();
  await expect(section).toBeInViewport();
});

test("contents rail follows sections and the AQI guide lists all six", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/methodology");
  const rail = page.getByRole("navigation", { name: "On this page" });
  await rail.getByRole("link", { name: "Next-day accuracy" }).press("Enter");
  await expect(page).toHaveURL("/methodology#next-day-accuracy");
  await expect(page.locator("#next-day-accuracy")).toBeFocused();
  await expect(page.locator("#next-day-accuracy")).toBeInViewport();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(rail.getByRole("link")).toHaveText([
    "Forecast methods",
    "Data Sources & Provenance",
  ]);

  await page.goto("/aqi-guide");
  await expect(rail).toBeHidden();
  const rows = page.getByRole("table", { name: "AQI categories" }).locator("tbody tr");
  await expect(rows).toHaveCount(6);
  await expect(rows.nth(0)).toContainText("0–50");
  await expect(rows.nth(5)).toContainText("301+");
});

test("footer links are at least 44px in both directions", async ({ page }) => {
  await page.goto("/about");
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const link of await page.locator("footer a").all()) {
      const box = (await link.boundingBox())!;
      expect(box.width, await link.innerText()).toBeGreaterThanOrEqual(44);
      expect(box.height, await link.innerText()).toBeGreaterThanOrEqual(44);
    }
  }
});

test("closing forecast dialogs returns focus to the original control", async ({
  page,
}) => {
  await page.goto("/?view=historical");
  for (const name of [/Los Angeles County/, /Target date/]) {
    const trigger = page.getByRole("button", { name });
    await trigger.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await trigger.press("Enter");
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect(trigger).toBeFocused();
  }
});
