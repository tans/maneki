export function normalizeItemQuantity(value, options = {}) {
	const parsedMax = Number(options.max);
	const max = Number.isFinite(parsedMax) ? Math.floor(parsedMax) : null;
	let quantity = parseInt(value, 10);

	if (!Number.isFinite(quantity) || quantity < 1) {
		quantity = 1;
	}

	if (max !== null && max >= 1 && quantity > max) {
		quantity = max;
	}

	return quantity;
}
