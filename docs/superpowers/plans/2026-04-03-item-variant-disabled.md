# Item Variant Disabled Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Gray out and disable unavailable item variants in the order modal when their stock-like value is empty or zero.

**Architecture:** Extend the existing `server/public/js/item_quantity.js` helper with shared variant-availability parsing so stock rules live in one place. Cover the helper with a lightweight Node test, then wire the modal template and Vue methods to reuse that logic for disabled styling, click guards, and default selection.

**Tech Stack:** Vue 2 templates, browser ES modules, Node ESM test scripts, Koa-rendered HTML views

---

### Task 1: Add failing tests for variant availability rules

**Files:**
- Modify: `server/public/js/item_quantity.js`
- Create: `server/script/test_item_variant_availability.mjs`
- Test: `server/script/test_item_variant_availability.mjs`

- [ ] **Step 1: Write the failing test**

```js
import assert from "node:assert/strict";
import {
	isVariantSelectable,
	normalizeVariantAvailability,
} from "../public/js/item_quantity.js";

assert.strictEqual(normalizeVariantAvailability(0), 0);
assert.strictEqual(normalizeVariantAvailability(""), 0);
assert.strictEqual(normalizeVariantAvailability(null), 0);
assert.strictEqual(normalizeVariantAvailability(undefined), 0);
assert.strictEqual(normalizeVariantAvailability(" "), 0);
assert.strictEqual(normalizeVariantAvailability("abc"), 0);
assert.strictEqual(normalizeVariantAvailability("3"), 3);
assert.strictEqual(normalizeVariantAvailability(3), 3);
assert.strictEqual(isVariantSelectable({ stock: 0 }, "stock"), false);
assert.strictEqual(isVariantSelectable({ stock: "3" }, "stock"), true);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node server/script/test_item_variant_availability.mjs`
Expected: FAIL because `normalizeVariantAvailability` and `isVariantSelectable` do not exist yet

- [ ] **Step 3: Write minimal implementation**

```js
export function normalizeVariantAvailability(value) {
	if (value === null || value === undefined) {
		return 0;
	}
	const normalized = String(value).trim();
	if (!normalized) {
		return 0;
	}
	const parsed = Number(normalized);
	if (!Number.isFinite(parsed) || parsed <= 0) {
		return 0;
	}
	return parsed;
}

export function isVariantSelectable(variant, field) {
	return normalizeVariantAvailability(variant && variant[field]) > 0;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node server/script/test_item_variant_availability.mjs`
Expected: PASS with completion message and no assertion errors

- [ ] **Step 5: Commit**

```bash
git add server/public/js/item_quantity.js server/script/test_item_variant_availability.mjs
git commit -m "test: cover disabled item variants"
```

### Task 2: Wire disabled variant logic into the modal

**Files:**
- Modify: `server/views/client/shop_js.html`
- Modify: `server/views/client/shop_selected.html`
- Test: `server/script/test_item_variant_availability.mjs`
- Test: `server/script/test_item_quantity.mjs`

- [ ] **Step 1: Run existing helper tests before UI edits**

Run:
- `node server/script/test_item_variant_availability.mjs`
- `node server/script/test_item_quantity.mjs`

Expected:
- both scripts pass before template and Vue changes

- [ ] **Step 2: Import the new helper functions in the modal script**

```js
import {
	isVariantSelectable,
	normalizeItemQuantity,
} from "[%=config.homeUrl%]js/item_quantity.js";
```

- [ ] **Step 3: Add Vue methods for color and batch availability**

```js
isColorSelectable: function (color) {
	return isVariantSelectable(color, "stock")
},
isBatchSelectable: function (batch) {
	return isVariantSelectable(batch, "number")
},
findFirstSelectableVariantIndex: function (variants, checker) {
	if (!variants || variants.length === 0) {
		return -1
	}
	for (let i = 0; i < variants.length; i++) {
		if (checker(variants[i])) {
			return i
		}
	}
	return -1
},
clearVariantSelection: function (variants) {
	if (!variants) {
		return
	}
	for (let i = 0; i < variants.length; i++) {
		this.$set(variants[i], "selected", false)
	}
},
```

- [ ] **Step 4: Make `showItem()` skip disabled defaults**

```js
let colorIndex = this.findFirstSelectableVariantIndex(
	this.selectedItem.colors,
	this.isColorSelectable
)
this.clearVariantSelection(this.selectedItem.colors)
if (colorIndex >= 0) {
	this.selectColor(this.selectedItem.colors[colorIndex], colorIndex)
}
```

Repeat the same pattern for `batchs` using `this.isBatchSelectable`.

- [ ] **Step 5: Guard `selectColor()` and `selectBatch()`**

```js
if (!this.isColorSelectable(color)) {
	return
}
```

and:

```js
if (!this.isBatchSelectable(batch)) {
	return
}
```

Keep the existing property updates after the guard.

- [ ] **Step 6: Update button markup for disabled styling**

```html
<button
	:disabled="!isColorSelectable(color)"
	:class="[
		color.selected ? 'btn-primary' : 'btn-outline',
		!isColorSelectable(color) ? 'opacity-40 cursor-not-allowed' : ''
	]">
```

Apply the same pattern to batch buttons.

- [ ] **Step 7: Run verification**

Run:
- `node server/script/test_item_variant_availability.mjs`
- `node server/script/test_item_quantity.mjs`
- `git diff -- server/public/js/item_quantity.js server/script/test_item_variant_availability.mjs server/views/client/shop_js.html server/views/client/shop_selected.html`

Expected:
- both test scripts pass
- diff only contains helper export additions plus modal disabled-state wiring

- [ ] **Step 8: Commit**

```bash
git add server/public/js/item_quantity.js server/script/test_item_variant_availability.mjs server/views/client/shop_js.html server/views/client/shop_selected.html
git commit -m "feat: disable unavailable item variants"
```
