import assert from "node:assert/strict";
import { normalizeItemQuantity } from "../public/js/item_quantity.js";

assert.strictEqual(normalizeItemQuantity(undefined), 1);
assert.strictEqual(normalizeItemQuantity(""), 1);
assert.strictEqual(normalizeItemQuantity(0), 1);
assert.strictEqual(normalizeItemQuantity(-3), 1);
assert.strictEqual(normalizeItemQuantity("abc"), 1);
assert.strictEqual(normalizeItemQuantity(3), 3);
assert.strictEqual(normalizeItemQuantity(9, {max: 5}), 5);

console.log("item quantity normalization tests passed");
