# Item Modal Quantity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Allow users to change product quantity directly inside the order item modal before adding the item to the cart.

**Architecture:** Extract modal quantity normalization into a small ES module helper under `server/public/js/`, cover it with a lightweight Node ESM test script, then wire the Vue modal to import that helper for `-`, `+`, direct input, and cart submission. Keep cart page behavior unchanged.

**Tech Stack:** Vue 2 templates, plain browser JavaScript, Node `assert`, existing Koa-rendered HTML views

---

### Task 1: Add failing quantity normalization test

**Files:**
- Create: `server/public/js/item_quantity.js`
- Create: `server/script/test_item_quantity.mjs`

- [ ] **Step 1: Write the failing test**

```js
import assert from "node:assert/strict";
import { normalizeItemQuantity } from "../public/js/item_quantity.js";

assert.strictEqual(normalizeItemQuantity(undefined), 1);
assert.strictEqual(normalizeItemQuantity(0), 1);
assert.strictEqual(normalizeItemQuantity(-3), 1);
assert.strictEqual(normalizeItemQuantity("abc"), 1);
assert.strictEqual(normalizeItemQuantity(3), 3);
assert.strictEqual(normalizeItemQuantity(9, { max: 5 }), 5);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node server/script/test_item_quantity.mjs`
Expected: FAIL because `server/public/js/item_quantity.js` does not exist yet

- [ ] **Step 3: Write minimal implementation**

```js
export function normalizeItemQuantity(value, options = {}) {
	const max = options && Number.isFinite(Number(options.max))
		? Math.floor(Number(options.max))
		: null;
	let quantity = parseInt(value, 10);
	if (!Number.isFinite(quantity) || quantity < 1) {
		quantity = 1;
	}
	if (max !== null && max >= 1 && quantity > max) {
		quantity = max;
	}
	return quantity;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node server/script/test_item_quantity.mjs`
Expected: PASS with completion message and no assertion errors

- [ ] **Step 5: Commit**

```bash
git add server/public/js/item_quantity.js server/script/test_item_quantity.mjs
git commit -m "test: cover item modal quantity rules"
```

### Task 2: Wire the modal UI and Vue methods to the helper

**Files:**
- Modify: `server/views/client/shop_selected.html`
- Modify: `server/views/client/shop_js.html`
- Test: `server/script/test_item_quantity.mjs`

- [ ] **Step 1: Write the failing behavior check**

Use the helper test as a guard for the normalization rules the modal will rely on.

Run: `node server/script/test_item_quantity.mjs`
Expected: PASS before UI edits so later regressions are caught

- [ ] **Step 2: Import the helper into the shop module**

```js
import { normalizeItemQuantity } from "[%=config.homeUrl%]js/item_quantity.js";
```

Add it at the top of `server/views/client/shop_js.html`.

- [ ] **Step 3: Update the modal template**

```html
<div class="flex items-center gap-2">
	<button class="btn btn-outline btn-sm" @click="decreaseSelectedItemQuantity">-</button>
	<input
		type="number"
		min="1"
		class="input input-bordered input-sm w-20 text-center"
		v-model="selectedItem.cnt"
		@input="changeSelectedItemQuantity" />
	<button class="btn btn-outline btn-sm" @click="increaseSelectedItemQuantity">+</button>
</div>
```

Keep the existing add-to-cart button and place the quantity editor next to it.

- [ ] **Step 4: Add Vue quantity methods**

```js
getSelectedItemQuantityMax: function () {
	if (this.shop.stockStatus != 1) {
		return null;
	}
	const max = parseInt(this.selectedItem.stock, 10);
	return Number.isFinite(max) && max > 0 ? max : null;
},
normalizeSelectedItemQuantity: function (value) {
const helper = window.ItemQuantity || {};
const normalized = normalizeItemQuantity(value, {
	max: this.getSelectedItemQuantityMax()
});
	this.$set(this.selectedItem, 'cnt', normalized);
	return normalized;
},
increaseSelectedItemQuantity: function () {
	this.normalizeSelectedItemQuantity((parseInt(this.selectedItem.cnt, 10) || 1) + 1);
},
decreaseSelectedItemQuantity: function () {
	this.normalizeSelectedItemQuantity((parseInt(this.selectedItem.cnt, 10) || 1) - 1);
},
changeSelectedItemQuantity: function (e) {
	this.normalizeSelectedItemQuantity(e && e.target ? e.target.value : this.selectedItem.cnt);
},
```

- [ ] **Step 5: Make `showItem()` and `confirmItem()` use normalization**

```js
this.selectedItem = item;
this.normalizeSelectedItemQuantity(1);
```

and:

```js
let cnt = this.normalizeSelectedItemQuantity(this.selectedItem.cnt);
```

- [ ] **Step 6: Run verification**

Run:
- `node server/script/test_item_quantity.mjs`
- `git diff -- server/views/client/shop_selected.html server/views/client/shop_js.html server/public/js/item_quantity.js server/script/test_item_quantity.mjs`

Expected:
- test script passes
- diff only shows helper load, modal quantity controls, and quantity normalization methods

- [ ] **Step 7: Commit**

```bash
git add server/views/client/shop_selected.html server/views/client/shop_js.html server/public/js/item_quantity.js server/script/test_item_quantity.mjs
git commit -m "feat: edit quantity in item modal"
```
