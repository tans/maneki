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
