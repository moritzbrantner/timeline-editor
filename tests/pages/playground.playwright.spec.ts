import { expect, test, type Page } from "@playwright/test";

const editor = "[data-slot='timeline-editor']";
const clip = (page: Page, id: string) => page.locator(`[data-item-id='${id}']`);
const clipBox = async (page: Page, id: string) => (await clip(page, id).boundingBox())!;

async function dragClip(page: Page, id: string, deltaX: number, deltaY = 0, at = 0.5) {
  const box = await clipBox(page, id);
  const x = box.x + box.width * at;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + deltaX, y + deltaY, { steps: 6 });
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Timeline Editor", exact: true })).toBeVisible();
});

test("switches between media, story/animation and dense editing workloads", async ({
  page,
  isMobile,
}) => {
  const picker = page.getByLabel("Example", { exact: true });
  await expect(picker).toHaveValue("media");
  await expect(page.getByText("Opening shot", { exact: true }).first()).toBeVisible();

  await picker.selectOption("story");
  await expect(page).toHaveURL(/scenario=story/);
  await expect(page).toHaveTitle(/^Story & animation/);
  // On a narrow viewport, late clips are intentionally virtualized/offscreen.
  // Verify the selected workload without forcing those clips into the initial viewport.
  if (isMobile) {
    await expect(page.getByRole("status")).toContainText("Loaded Story & animation");
  } else {
    await expect(page.getByText("Reveal scene", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Wave and turn", { exact: true }).first()).toBeVisible();
  }

  await picker.selectOption("dense");
  await expect(page).toHaveURL(/scenario=dense/);
  await expect(page.getByText("Track 1", { exact: true }).first()).toBeVisible();
  await page.reload();
  await expect(picker).toHaveValue("dense");
  await page.goBack();
  await expect(picker).toHaveValue("story");
});

test("settings persist and affect the active editor", async ({ page }) => {
  await page.getByRole("button", { name: "Settings" }).click();
  const readonly = page.getByRole("checkbox", { name: /Read-only/ });
  await expect(readonly).toBeEnabled();
  await readonly.check();
  await expect(readonly).toBeChecked();
  await expect(page.getByRole("status")).toContainText("saved in this browser");
  const zoom = page.getByRole("spinbutton", { name: /Zoom an example starts with/ });
  const width = (await clipBox(page, "opening-shot")).width;
  await zoom.fill("30");
  await zoom.press("Enter");
  await expect
    .poll(async () => (await clipBox(page, "opening-shot")).width)
    .toBeLessThan(width * 0.8);

  await page.reload();
  await expect(page.getByText(/^Read-only is on/)).toBeVisible();
  await expect
    .poll(async () => (await clipBox(page, "opening-shot")).width)
    .toBeLessThan(width * 0.8);
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("checkbox", { name: /Read-only/ })).toBeChecked();
  await page.getByRole("button", { name: "Reset settings" }).click();
  await expect(page.getByRole("checkbox", { name: /Read-only/ })).not.toBeChecked();
});

test("shared input runtime dispatches shortcuts and respects binding-editor ownership", async ({
  page,
}) => {
  // Mobile Chromium can use a hardware keyboard, but the Web input runtime must not
  // capture keys while its own input editor is open.
  const picker = page.getByLabel("Example", { exact: true });
  await page.keyboard.press("F8");
  await expect(picker).toHaveValue("story");

  await page.getByRole("button", { name: "Guide" }).click();
  await expect(page.getByRole("region", { name: "Guide" })).toContainText("F8");
  await page.getByRole("button", { name: "Change page shortcuts" }).click();
  await expect(page.getByRole("heading", { name: "Page shortcuts" })).toBeVisible();
  await expect(page.getByText("Next example", { exact: true }).first()).toBeVisible();
  await page.keyboard.press("F8");
  await expect(picker).toHaveValue("story");

  await page.getByRole("button", { name: "Guide", exact: true }).click();
  await page.keyboard.press("F9");
  await expect(page.getByText(/^Read-only is on/)).toBeVisible();
  await page.getByRole("button", { name: "Allow editing" }).click();
  await expect(page.getByText(/^Read-only is on/)).toBeHidden();
});

test("every timeline tool does what its hint says", async ({ page, isMobile }) => {
  test.skip(isMobile, "Mouse gestures");
  const tool = (name: string) => page.getByRole("radio", { name, exact: true });
  const opening = await clipBox(page, "opening-shot");
  const demo = await clipBox(page, "product-demo");

  await tool("Ripple Trim").click();
  await dragClip(page, "opening-shot", -84);
  await page.mouse.up();
  await expect
    .poll(async () => (await clipBox(page, "opening-shot")).width)
    .toBeCloseTo(opening.width - 84, 0);
  expect((await clipBox(page, "product-demo")).x).toBeCloseTo(demo.x - 84, 0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(async () => (await clipBox(page, "product-demo")).x).toBeCloseTo(demo.x, 0);

  await tool("Trim").click();
  await dragClip(page, "product-demo", 84, 0, 0.2);
  await page.mouse.up();
  await expect
    .poll(async () => (await clipBox(page, "product-demo")).x)
    .toBeCloseTo(demo.x + 84, 0);
  expect((await clipBox(page, "product-demo")).width).toBeCloseTo(demo.width - 84, 0);

  await tool("Pan").click();
  await dragClip(page, "product-demo", -120);
  await page.mouse.up();
  await expect.poll(() => page.locator(editor).evaluate((node) => node.scrollLeft)).toBe(120);
  await expect(clip(page, "product-demo")).toHaveCSS("cursor", "grab");
});

test("a refused drop says why, and overlaps can be selected", async ({ page, isMobile }) => {
  test.skip(isMobile, "Mouse gestures");
  const voice = await clipBox(page, "voiceover");
  const demo = await clipBox(page, "product-demo");
  await dragClip(page, "product-demo", 0, voice.y - demo.y);
  await expect(page.getByText("Voice does not take video clips")).toBeVisible();
  await page.mouse.up();
  await expect(page.getByText("Voice does not take video clips")).toBeHidden();
  expect((await clipBox(page, "product-demo")).y).toBe(demo.y);

  await dragClip(page, "product-demo", -200);
  await page.mouse.up();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "1 overlap" }).click();
  await expect(page.getByText("2 selected")).toBeVisible();
});

test("a clip can be selected, moved and split from the keyboard", async ({ page }) => {
  const start = await clipBox(page, "opening-shot");
  await clip(page, "opening-shot").focus();
  await page.keyboard.press("Enter");
  await expect(clip(page, "opening-shot")).toHaveAttribute("data-selected", "true");
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await clipBox(page, "opening-shot")).x).toBeGreaterThan(start.x);
  const clips = page.locator("[data-slot='timeline-editor-clip']");
  const count = await clips.count();
  await page.keyboard.press("s");
  await expect(clips).toHaveCount(count + 1);
});

test("Fit brings every clip into view", async ({ page }) => {
  await page.getByRole("button", { name: "Fit all clips in view" }).click();
  await expect
    .poll(() => page.locator(editor).evaluate((node) => node.scrollWidth - node.clientWidth))
    .toBeLessThan(200);
  const music = await clipBox(page, "music-bed");
  expect(music.x + music.width).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test("a tap selects a clip and the next drag moves it", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Touch gestures");
  await clip(page, "lower-third").scrollIntoViewIfNeeded();
  await clip(page, "lower-third").tap();
  await expect(clip(page, "lower-third")).toHaveAttribute("data-selected", "true");
  const before = await clipBox(page, "lower-third");
  const touch = await page.context().newCDPSession(page);
  const x = before.x + before.width / 2;
  const y = before.y + before.height / 2;
  const send = (type: "touchStart" | "touchMove" | "touchEnd", deltaX?: number) =>
    touch.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: deltaX === undefined ? [] : [{ x: x + deltaX, y }],
    });
  await send("touchStart", 0);
  await send("touchMove", 15);
  await send("touchMove", 30);
  await send("touchMove", 40);
  await send("touchEnd");
  await expect
    .poll(async () => (await clipBox(page, "lower-third")).x)
    .toBeGreaterThan(before.x + 25);
});

test("media fixtures are served from the example origin", async ({ request }) => {
  await Promise.all(
    [
      "timeline-preview-fixture.webm",
      "timeline-preview-fixture.wav",
      "favicon.svg",
      "preview.png",
    ].map(async (fixture) => {
      const response = await request.get(`/${fixture}`);
      expect(response.ok(), `${fixture} should be served`).toBeTruthy();
    }),
  );
});

test("docks side panels on desktop and opens them as drawers on phones", async ({
  page,
  isMobile,
}) => {
  const inspector = page.locator("[data-slot='timeline-workbench-inspector']");
  const toggle = page.getByRole("button", { name: "Toggle Inspector" });

  if (!isMobile) {
    await expect(inspector).toBeVisible();
    await expect(page.getByRole("separator", { name: "Resize Inspector" })).toBeVisible();
    return;
  }

  await expect(inspector).toBeHidden();
  await toggle.click();
  await expect(inspector).toBeVisible();
  await expect(inspector.getByText("Document", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(inspector).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});
