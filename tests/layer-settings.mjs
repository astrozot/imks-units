// Existing settings tests follow the rail shortcut through its configure button.
export async function toggleLayerSettings(page) {
  // Without a saved place Coelum opens the place panel at first start; on
  // phones it covers the rail.
  await closePlacePanel(page);
  await showControls(page, '[data-action="layers"]');
  await page.locator('[data-action="layers"]').click();
  if (await page.locator('.coelum-layerbar').isVisible()) {
    await page.locator('[data-action="configure-layers"]').click();
    await page.locator('.coelum-settings-section').evaluateAll(sections => { for (const section of sections) section.open = true; });
  }
}
// Close the place panel Coelum opens at a first start (no saved place).
export async function closePlacePanel(page) {
  const panel = page.locator('.coelum-placepanel');
  if (await panel.isVisible()) await panel.locator('[data-action="close-panel"]').click();
}
// Full-screen controls fade after 3.5 quiet seconds and then let clicks through
// to the sky. Movement brings them back, and a mouse resting on them keeps them.
export async function showControls(page, selector) {
  const box = await page.locator(selector).boundingBox();
  if (!box) return;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x - box.width * 3, y);
  await page.waitForFunction(() => !document.querySelector('.coelum-idle'));
  await page.mouse.move(x, y);
}
