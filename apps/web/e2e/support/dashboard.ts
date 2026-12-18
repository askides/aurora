import type { FrameLocator, Locator, Page } from "@playwright/test";

/** The figure on one of the stat cards above the chart, such as "Pageviews". */
export function stat(page: Page | FrameLocator, label: string) {
  return page
    .locator('[data-slot="card"]')
    .filter({ has: page.locator("span", { hasText: new RegExp(`^${label}$`) }) })
    .locator("p")
    .first();
}

/** A breakdown table, named by its caption: "Pages: Top", "Countries: Country", "Goals". */
export function panel(page: Page, caption: string) {
  return page.getByRole("table", { name: caption, exact: true });
}

/** The row of a breakdown table whose label is `label`. */
export function row(table: Locator, label: string | RegExp) {
  return table
    .getByRole("row")
    .filter({ has: table.page().getByRole("rowheader", { name: label, exact: true }) });
}

/** The figures after a row's label, usually [count, daily visitors]. */
export function cells(table: Locator, label: string | RegExp) {
  return row(table, label).getByRole("cell");
}
