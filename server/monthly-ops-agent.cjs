// Values crossing the worker boundary are anonymous same-shop counts only.
const fields = ["records", "included", "prior", "cancelled", "removed", "unpriced", "catalog", "created", "ranked", "unmatched", "unpricedLines"];
const chapters = ["orders", "products", "customers"];
const slot = /\{([a-zA-Z]+)\}/g;

// Validate the predicate as well as the reference: e.g. {included} cannot qualify receipts.
// A bracketed group is a choice of equivalent wording, not text returned to the mailer.
const grammar = {
	ja: {
		orders: [
			"[当月は|注文記録では、|今月は]保存された注文が{records}件あり、[そのうち|取消・削除を除く]集計対象は{included}件[でした|です]",
			"[前月の集計対象は|同じ条件で前月は]{prior}件[で、前月比は|、前月比は]{change}[でした|です]",
			"[取消|取り消し]の{cancelled}件と[その他の削除扱い|取消と重複しない削除扱い]の{removed}件は[集計から除きました|対象外です]",
			"[また、|なお、|]通貨または小計を確認できない注文は{unpriced}件[でした|です]",
			"{orderLimits}",
		],
		products: [
			"[取得時点の|現在の]登録商品は{catalog}件で、[当月の登録を確認できたのは|当月に登録されたと確認できた商品は]{created}件[でした|です]",
			"[注文記録を確認すると、|対象注文では、|]同じ店舗の商品に結び付いたのは{ranked}商品[でした|です]",
			"[紐付け・数量を確認できない明細等は|商品との紐付けや数量が不明な明細等は]{unmatched}件で、[集計した明細のうち|そのほか、集計した明細のうち]通貨・単価が不明なのは{unpricedLines}件[でした|です]",
			"{productLimits}",
		],
		customers: [
			"[得意先との紐付けを見ると、|注文記録では、|]集計対象{included}件のうち、[得意先を確認できない注文は|得意先に確実に紐付けられない注文は]{unlinked}件[でした|です]",
			"{customerLimits}",
		],
	},
	en: {
		orders: [
			"[The shop recorded|The records show] {records} orders, [of which {included} were included|with {included} included] after excluding cancellations and deletions",
			"[On the same basis, last month had|Last month's comparable count was] {prior} included orders ({change})",
			"[The report excludes|We excluded] {cancelled} cancellations and {removed} other orders marked deleted",
			"{unpriced} included orders [lack a confirmed currency or usable subtotal|had no confirmed currency or usable subtotal]",
			"{orderLimits}",
		],
		products: [
			"[The catalog lists|At retrieval, the catalog lists] {catalog} products, and [the records confirm|we found] {created} product creations this month",
			"[Included orders link to|The included lines link to] {ranked} products in this shop",
			"{unmatched} lines or missing line sets could not be resolved, and {unpricedLines} linked lines [lack a usable price or currency|have no usable price or currency]",
			"{productLimits}",
		],
		customers: [
			"[Of|Out of] {included} included orders, {unlinked} [lack|have no] verified customer relationship",
			"{customerLimits}",
		],
	},
};
const punctuation = {ja: "。", en: ". "};
const quote = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const patterns = Object.fromEntries(Object.entries(grammar).map(([lang, sections]) => [lang, Object.fromEntries(
	chapters.map((chapter) => [chapter, sections[chapter].map((line) => new RegExp(`^(?:${line.split(/(\[[^\]]*\])/).map((part) =>
		part.startsWith("[") ? `(?:${part.slice(1, -1).split("|").map(quote).join("|")})` : quote(part)).join("")})$`))]),
)]));

function validInput(input) {
	return Boolean(input && Object.keys(input).length === 2 && typeof input.language === "string" && Object.hasOwn(grammar, input.language) &&
		Array.isArray(input.counts) && input.counts.length === fields.length &&
		input.counts.every((n) => Number.isSafeInteger(n) && n >= 0));
}
function validOutput(language, output) {
	if (!Object.hasOwn(grammar, language) || !output || Object.keys(output).length !== chapters.length) return false;
	return chapters.every((chapter) => {
		const paragraph = output[chapter];
		const end = punctuation[language].trim();
		if (typeof paragraph !== "string" || paragraph.length > 700 || !paragraph.endsWith(end) || /[\p{Cc}\p{Cf}]/u.test(paragraph)) return false;
		const clauses = paragraph.slice(0, -end.length).split(language === "ja" ? /[。；]/ : /[.;] /);
		const required = patterns[language][chapter];
		return clauses.length === required.length && required.every((pattern) => clauses.filter((clause) => pattern.test(clause)).length === 1);
	});
}

function promptFor(language) {
	return [
		`Write three short natural-language paragraphs in ${language === "ja" ? "Japanese" : "English"} for a merchant's monthly report. Return a JSON object with exactly the keys orders, products, customers and a paragraph string for each.`,
		"Write the actual words and punctuation, not an array of choices. Select wording and sentence order based on the anonymous facts; every clause rule below must be used once in its own chapter.",
		"A [this|that] choice must be expanded to one phrasing (an empty option adds no text). Keep all {placeholders} literally; they are replaced with verified values later. Use neither Markdown nor extra facts, HTML, numbers, names or dates. The Limits placeholders are verified caveats.",
		language === "ja" ? "節の間は 。 または ；（空白なし）、段落末は 。" : "Separate clauses with a period and space or semicolon and space; end each paragraph with a period.",
		JSON.stringify(grammar[language]),
	].join("\n");
}
module.exports = {chapters, fields, promptFor, slot, validInput, validOutput};
