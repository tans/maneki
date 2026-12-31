// Only these counts may cross the internal worker boundary. No labels, IDs or order-level values.
const fields = ["records", "included", "prior", "cancelled", "removed", "unpriced", "catalog", "created", "ranked", "unmatched"];
const groups = [["volume", "exclusions", "amounts"], ["catalog", "activity", "ranking"], ["unlinked", "unavailable"]];
const lead = {
	ja: [["今月の記録を見ると、", "注文記録では、"], ["商品については、", "登録と注文を分けて見ると、"], ["得意先については、", "注文との紐付けを見ると、"]],
	en: [["This month, ", "In the order records, "], ["For products, ", "Looking at catalog and order activity separately, "], ["For customers, ", "Looking at order attribution, "]],
};
function validInput(input) {
	return Boolean(input && Object.keys(input).length === 2 && Object.hasOwn(lead, input.language) &&
		Array.isArray(input.counts) && input.counts.length === fields.length &&
		input.counts.every((n) => Number.isSafeInteger(n) && n >= 0));
}
function validOutput(output) {
	return Array.isArray(output) && output.length === groups.length && groups.every((keys, i) => {
		const row = output[i];
		return Array.isArray(row) && row.length === keys.length + 1 && [0, 1].includes(row[0]) &&
			keys.every((key) => row.slice(1).includes(key));
	});
}
function promptFor(language) {
	return [
		`Compose the entire ${language === "ja" ? "Japanese" : "English"} merchant monthly narrative as three short paragraphs, ordered orders, products, customers.`,
		"Facts are expanded verbatim by the caller. Choose the lead index (0 or 1) and the order of the facts in each paragraph according to the counts. Use every fact once, within its chapter.",
		"volume covers current vs prior included orders; exclusions covers cancel/deleted/test/returns; amounts covers unavailable currency/amount/payment. catalog covers the current count and lack of historical snapshots; activity covers verified creation; ranking covers linked lines and gaps. unlinked counts unattributed orders; unavailable explains why customer KPIs cannot be estimated.",
		"Do not assert revenue, receipts, trends in unknown data or customer churn. Return only a JSON array, no prose or markdown. Shape with default fact order: " + JSON.stringify(groups.map((keys) => [0, ...keys])),
	].join("\n");
}
module.exports = {fields, groups, lead, promptFor, validInput, validOutput};
