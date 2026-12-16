import { test, type Page } from "@playwright/test";

/**
 * A proof checkpoint: a `test.step` named after what a reviewer should see,
 * ending with a real screenshot attached to it (the step's "Attachments" tab
 * in the trace viewer). The snapshot pane can mis-render (fonts, canvas,
 * late styles), so this screenshot is the picture a reviewer judges.
 * See product-builder guidance/04, "Human proof".
 */
export async function checkpoint<T>(page: Page, title: string, body: () => Promise<T>): Promise<T> {
  return test.step(title, async () => {
    const result = await body();
    await test.info().attach(title, { body: await settledScreenshot(page), contentType: "image/jpeg" });
    return result;
  });
}

/** Waits out fades and slides (JS-driven, so `animations: "disabled"` can't): two equal frames in a row, or ~1 s. */
async function settledScreenshot(page: Page) {
  const shot = () => page.screenshot({ type: "jpeg", quality: 70 });
  let previous = await shot();
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(100);
    const next = await shot();
    if (next.equals(previous)) return next;
    previous = next;
  }
  return previous;
}
