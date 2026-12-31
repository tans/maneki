// Shared wire contract. No merchant-entered strings or consumer identifiers cross it.
const candidateLimit = 12;
const resultLimit = 5;
const inputBytes = 6144;
const actions = {
	onboard: ["check_order_journey", "offer_catalog_help"],
	first: ["check_order_journey", "offer_catalog_help"],
	returned: ["verify_activity_channel", "check_order_journey"],
	idle7: ["check_return_blocker", "verify_activity_channel"],
	idle3: ["verify_activity_channel", "check_return_blocker"],
};
const suggestions = {
	offer_catalog_help: "请运营确认商品目录是否需要上架协助。",
	check_order_journey: "检查店铺公开入口和从浏览商品到下单的流程，确认是否需要协助。",
	check_return_blocker: "核实近期商品维护是否有阻碍，再决定是否需要协助。",
	verify_activity_channel: "请运营核实是否通过其他方式使用，补记已确认的情况。",
};

function exactKeys(value, keys) {
	return value && typeof value === "object" && !Array.isArray(value) &&
		Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

const count = (value) => Number.isSafeInteger(value) && value >= 0;

function validInput(input) {
	const keys = ["shop", "reason", "daysSinceRegistration", "daysSinceActivity", "catalog", "pv7", "orders7"];
	return exactKeys(input, ["candidates"]) && Array.isArray(input.candidates) &&
		input.candidates.length > 0 && input.candidates.length <= candidateLimit &&
		input.candidates.every((row, index) =>
			exactKeys(row, keys) && row.shop === `S${index + 1}` && Object.hasOwn(actions, row.reason) &&
			[row.daysSinceRegistration, row.daysSinceActivity].every((value) => value === null || count(value)) &&
			[row.catalog, row.pv7, row.orders7].every(count));
}

function validOutput(input, output) {
	if (!validInput(input) || !exactKeys(output, ["priorities"]) || !Array.isArray(output.priorities) ||
		output.priorities.length !== Math.min(resultLimit, input.candidates.length)) return false;
	const seen = new Set();
	return output.priorities.every((row) => {
		if (!exactKeys(row, ["shop", "action"]) || seen.has(row.shop)) return false;
		const candidate = input.candidates.find((item) => item.shop === row.shop);
		if (!candidate || !actions[candidate.reason].includes(row.action)) return false;
		seen.add(row.shop);
		return true;
	});
}

module.exports = {actions, candidateLimit, count, inputBytes, resultLimit, suggestions, validInput, validOutput};
