import { expect, test, type Page } from "@playwright/test";

import {
  dragByPixels,
  dragResizeHandle,
  getClip,
  getTimelineEditor,
  getTimelineRulerLane,
} from "./playwright/support/workbench";

// 100,000-item fixture (200 tracks x 500 clips). The harness state holds the whole document, so
// these helpers read single items inside the page instead of serializing it.
const hugeEditorUrl = "/?fixture=huge";
const hugeWorkbenchUrl = "/?fixture=huge&surface=workbench&showPreviewPanel=false";
// Rows are virtualized and clips are range-queried, so the DOM stays small at any position.
const maxRenderedClips = 400;
const trackHeaderWidthPx = 144;
const pixelsPerSecond = 80;

function getTransportButton(page: Page, name: string) {
  return page
    .locator("[data-slot='timeline-workbench-transport']")
    .getByRole("button", { exact: true, name });
}

async function getRenderedClipCount(page: Page) {
  return page.locator("[data-slot='timeline-editor-clip']").count();
}

async function expectBoundedClips(page: Page) {
  await expect.poll(() => getRenderedClipCount(page)).toBeGreaterThan(0);
  expect(await getRenderedClipCount(page)).toBeLessThan(maxRenderedClips);
}

async function getHarnessItem(page: Page, itemId: string) {
  return page.evaluate((id) => {
    for (const track of window["__timelineEditorHarness"].document.tracks) {
      const item = track.items.find((candidate) => candidate.id === id);

      if (item) {
        return { startMs: item.startMs, durationMs: item.durationMs, trackId: track.id };
      }
    }

    return null;
  }, itemId);
}

async function getSelectedItemIds(page: Page) {
  return page.evaluate(() => window["__timelineEditorHarness"].selectedItemIds);
}

async function getItemCount(page: Page) {
  return page.evaluate(() =>
    window["__timelineEditorHarness"].document.tracks.reduce(
      (count, track) => count + track.items.length,
      0,
    ),
  );
}

async function panToTimeMs(page: Page, timeMs: number) {
  await getTimelineEditor(page).evaluate(
    (element, scrollLeft) => {
      element.scrollLeft = scrollLeft;
    },
    trackHeaderWidthPx + (timeMs / 1_000) * pixelsPerSecond,
  );
}

async function clickClipByName(page: Page, name: string) {
  const clip = getClip(page, name);
  await clip.scrollIntoViewIfNeeded();
  const box = await clip.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
}

test("keeps the DOM bounded for a 100,000-item document while panning and scrolling", async ({
  page,
}) => {
  await page.goto(hugeEditorUrl);

  await expect.poll(() => getItemCount(page)).toBe(100_000);
  await expect(page.locator("[data-slot='timeline-editor-tracks']").last()).toHaveAttribute(
    "data-virtualized",
    "true",
  );
  await expect(getClip(page, "Item 1-1")).toBeVisible();
  await expectBoundedClips(page);

  // Horizontal pan to five minutes: items there render, the start of the timeline does not.
  await panToTimeMs(page, 300_000);
  await expect(getClip(page, "Item 1-251")).toBeVisible();
  await expect(getClip(page, "Item 1-1")).toHaveCount(0);
  await expectBoundedClips(page);

  // Vertical scroll to later tracks.
  await getTimelineEditor(page).evaluate((element) => {
    element.scrollTop = 56 * 120;
  });
  await expect(getClip(page, "Item 121-251")).toBeVisible();
  await expect(getClip(page, "Item 1-251")).toHaveCount(0);
  await expectBoundedClips(page);

  // Long overlapping clips that start before the visible range still render.
  await getTimelineEditor(page).evaluate((element) => {
    element.scrollTop = 56 * 8;
  });
  await panToTimeMs(page, 3 * 60_000 + 6_000);
  await expect(getClip(page, "Item 10-151")).toHaveCount(1);
  await expectBoundedClips(page);
});

test("keeps selected clips rendered after panning away and zooms within bounds", async ({
  page,
}) => {
  await page.goto(hugeWorkbenchUrl);
  await expect.poll(() => getItemCount(page)).toBe(100_000);

  await clickClipByName(page, "Item 2-2");
  await expect.poll(() => getSelectedItemIds(page)).toEqual(["track-2-item-2"]);

  await panToTimeMs(page, 400_000);
  await expect(getClip(page, "Item 2-334")).toHaveCount(1);
  await expect(getClip(page, "Item 2-2")).toHaveCount(1);
  await expect(getClip(page, "Item 2-2")).toHaveAttribute("data-selected", "true");
  await expect(getClip(page, "Item 2-3")).toHaveCount(0);

  // Keyboard edits still target the selected, off-screen clip.
  await getTimelineEditor(page).focus();
  await page.keyboard.press("ArrowRight");
  await expect
    .poll(async () => (await getHarnessItem(page, "track-2-item-2"))?.startMs)
    .not.toBe(1_200);

  const zoom = page.getByRole("slider", { name: "Timeline zoom" });
  await zoom.focus();
  await page.keyboard.press("Home");
  await expectBoundedClips(page);
  await page.keyboard.press("End");
  await expectBoundedClips(page);
  await expect(getClip(page, "Item 2-2")).toHaveCount(1);
});

test("drags, resizes, and splits clips in a 100,000-item workbench", async ({ page }) => {
  await page.goto(hugeWorkbenchUrl);
  await expect.poll(() => getItemCount(page)).toBe(100_000);

  await dragByPixels(getClip(page, "Item 3-2"), { deltaX: 8 });
  await expect
    .poll(async () => (await getHarnessItem(page, "track-3-item-2"))?.startMs)
    .toBe(1_300);
  await expectBoundedClips(page);

  await dragResizeHandle(page, "Item 4-2", "end", -8);
  await expect
    .poll(async () => (await getHarnessItem(page, "track-4-item-2"))?.durationMs)
    .toBe(900);

  await clickClipByName(page, "Item 5-1");
  // Put the playhead inside the selected clip (0.5s) through the full-width ruler lane.
  const laneBox = await getTimelineRulerLane(page).boundingBox();
  expect(laneBox).not.toBeNull();
  await page.mouse.click(laneBox!.x + 0.5 * pixelsPerSecond, laneBox!.y + laneBox!.height / 2);
  await page.getByRole("button", { name: "Split" }).click();
  await expect
    .poll(async () => (await getHarnessItem(page, "track-5-item-1"))?.durationMs)
    .toBe(500);
  await expect.poll(() => getItemCount(page)).toBe(100_001);
  await expectBoundedClips(page);
});

test("playback follow keeps the DOM bounded in a 100,000-item workbench", async ({ page }) => {
  // A narrow viewport makes the playhead reach the follow edge quickly.
  await page.setViewportSize({ width: 390, height: 720 });
  await page.goto("/?fixture=huge&surface=workbench");
  await expect.poll(() => getItemCount(page)).toBe(100_000);
  const editor = getTimelineEditor(page);
  const initialScrollLeft = await editor.evaluate((element) => element.scrollLeft);

  await getTransportButton(page, "Play").click();
  await expect
    .poll(async () => editor.evaluate((element) => element.scrollLeft), { timeout: 15_000 })
    .toBeGreaterThan(initialScrollLeft);
  await expectBoundedClips(page);
  await getTransportButton(page, "Pause").click();
});
