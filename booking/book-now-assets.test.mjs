import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const { redirects } = JSON.parse(read("vercel.json"));

function redirectFor(path) {
  return redirects.find(({ source }) => {
    const pattern = source.replace(/:\w+\*/g, "(.*)").replace(/:\w+/g, "([^/]+)");
    return new RegExp(`^${pattern}$`).test(path);
  });
}

function assetsOf(page) {
  const found = [...read(page).matchAll(/(?:href|src)="(\/[^"?#]+\.(?:css|js|jpg|png|ico))"/g)].map((match) => match[1]);
  return [...new Set(found)];
}

for (const page of ["book-now.html", "book-now-pamphlet.html"]) {
  test(`${page} styles, scripts and photos exist and are not redirected`, () => {
    const assets = assetsOf(page);
    assert.ok(assets.some((path) => path.endsWith("package-builder.css")));
    for (const path of assets) {
      assert.equal(redirectFor(path), undefined, `${path} is redirected`);
      assert.ok(existsSync(new URL(`.${path}`, root)), `${path} is missing`);
    }
  });
}

test("the Book Now script modules are not redirected", () => {
  for (const path of ["package-builder.js", "pricing-page-data.js", "signing.js", "contract-view.js", "tracking.js"]) {
    assert.equal(redirectFor(`/package-builder/src/js/${path}`), undefined);
  }
});
