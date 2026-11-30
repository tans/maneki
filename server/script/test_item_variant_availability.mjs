import assert from "node:assert/strict";
import {
	hasValidStockNumber,
	isVariantSelectable,
	normalizeVariantAvailability,
} from "../public/js/item_quantity.js";

assert.strictEqual(hasValidStockNumber(0), true);
assert.strictEqual(hasValidStockNumber("0"), true);
assert.strictEqual(hasValidStockNumber("3"), true);
assert.strictEqual(hasValidStockNumber(""), false);
assert.strictEqual(hasValidStockNumber(null), false);
assert.strictEqual(hasValidStockNumber(undefined), false);
assert.strictEqual(hasValidStockNumber(" "), false);
assert.strictEqual(hasValidStockNumber("abc"), false);

assert.strictEqual(normalizeVariantAvailability(0), 0);
assert.strictEqual(normalizeVariantAvailability(""), 0);
assert.strictEqual(normalizeVariantAvailability(null), 0);
assert.strictEqual(normalizeVariantAvailability(undefined), 0);
assert.strictEqual(normalizeVariantAvailability(" "), 0);
assert.strictEqual(normalizeVariantAvailability("abc"), 0);
assert.strictEqual(normalizeVariantAvailability("3"), 3);
assert.strictEqual(normalizeVariantAvailability(3), 3);
assert.strictEqual(isVariantSelectable({stock: 0}, "stock"), false);
assert.strictEqual(isVariantSelectable({stock: "3"}, "stock"), true);
assert.strictEqual(isVariantSelectable({number: ""}, "number"), false);
assert.strictEqual(isVariantSelectable({number: 2}, "number"), true);

console.log("item variant availability tests passed");
