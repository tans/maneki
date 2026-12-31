const {digits} = require("./monthly-ops-facts.cjs");
const {localDay} = require("./daily-ops-facts.cjs");
const {chapters, fields, slot, validInput, validOutput} = require("../monthly-ops-agent.cjs");

async function analyze(input, env, request = fetch, diagnostic = () => {}) {
	const fallback = (reason) => { diagnostic(reason); return null; };
	try {
		if (!validInput(input)) return fallback("invalid-input");
		if (!(env.MANEKI_ASSISTANT_INTERNAL_KEY?.length >= 32)) return fallback("worker-config");
		const url = new URL(env.MANEKI_ASSISTANT_INTERNAL_URL);
		if (url.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
			url.username || url.password || url.search || url.hash) return fallback("worker-config");
		url.pathname = "/monthly-ops";
		const response = await request(url, {method: "POST", redirect: "error", signal: AbortSignal.timeout(20000),
			headers: {"content-type": "application/json", authorization: "Bearer " + env.MANEKI_ASSISTANT_INTERNAL_KEY}, body: JSON.stringify(input)});
		if (!response.ok) return fallback(`worker-http-${response.status}`);
		const {result} = await response.json();
		if (!validOutput(input.language, result)) return fallback("invalid-paragraphs");
		diagnostic("verified-three-paragraphs");
		return result;
	} catch (error) { return fallback(error?.name === "TimeoutError" ? "worker-timeout" : "worker-unavailable"); }
}

const partial = (a, b) => a === b ? 0 : a > b ? -1 : 1;
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const fixed = (n, scale) => {
	const s = n.toString().padStart(scale + 1, "0");
	return scale ? `${s.slice(0, -scale)}.${s.slice(-scale)}` : s;
};
const avg = ({sum, priced}) => (sum + BigInt(priced) / 2n) / BigInt(priced);
const delta = (n, p, missing) => p ? `${n > p ? "+" : ""}${((Number(n - p) / Number(p)) * 100).toFixed(1)}%` : missing;

async function renderReport(f, range, config, {preview = false, model} = {}) {
	const language = preview ? "ja" : (config?.language || "ja");
	const t = (ja, en) => language === "ja" ? ja : en;
	const unknown = t("不明", "Unknown");
	const na = t("比較不可", "Not comparable");
	const {current: c, prior: p} = f;
	const input = {language, counts: [c.records, c.included, p.included, c.cancelled, c.removed, c.unpriced,
		f.catalog, f.created, f.product.size, f.unmatchedLines, f.unpricedLines]};
	const output = model ? await Promise.resolve().then(() => model(input)).catch(() => null) : null;
	const verified = validOutput(language, output);
	const sentences = {
		volume: t(`保存された注文は${c.records}件で、取消・削除を除く集計対象は${c.included}件です。前月は同じ条件で${p.included}件（前月比 ${delta(c.included, p.included, na)}）でした。`,
			`there are ${c.records} stored orders. ${c.included} meet the reporting criteria, versus ${p.included} last month (${delta(c.included, p.included, na)}).`),
		exclusions: t(`現在の記録で取消${c.cancelled}件、削除扱い${c.removed}件（取消との重複なし）を除外しました。返品・テスト注文は判別できず、実取引の件数は確定できません。`,
			`we excluded ${c.cancelled} cancellations and ${c.removed} other records marked deleted. Returns and test orders cannot be separated; genuine transaction counts are unconfirmed.`),
		amounts: t(`通貨または小計が確認できない注文は${c.unpriced}件です。注文小計は税・送料を含まず、入金・決済状況は確認できません。`,
			`${c.unpriced} included orders lack a confirmed currency or usable subtotal. Stored subtotals exclude tax and shipping; payment and funds received are unknown.`),
		catalog: t(`取得時点の登録商品は${f.catalog}件です。月末時点の品揃えや在庫は再現できません。`,
			`the catalog contains ${f.catalog} records at retrieval. The month-end catalog and inventory cannot be reconstructed.`),
		activity: t(`当月に登録されたと確認できた商品は${f.created}件です。登録日は公開日とは限りません。`,
			`${f.created} product creations were verified in the month; creation does not establish a launch date.`),
		ranking: t(`同じ店舗の商品に結び付く注文記録は${f.product.size}商品です。紐付け・数量を確認できない明細等は${f.unmatchedLines}件、集計した明細のうち通貨・単価不明は${f.unpricedLines}件です。`,
			`included order lines link to ${f.product.size} products in this shop. ${f.unmatchedLines} lines or missing line sets could not be resolved; ${f.unpricedLines} linked lines lack a usable price or currency.`),
		unlinked: t(`得意先に確実に紐付けられない注文は、集計対象${c.included}件のうち${c.included}件です。`,
			`${c.included} of ${c.included} included orders lack a verified customer relationship.`),
		unavailable: t("注文と本人確認済みの得意先を結ぶ記録がないため、購入先数、初回・再購入、再購入率、主要先の寄与・集中度、前月のみの購入先、最終購入日・購入頻度は不明です。未購入は離反を意味しません。",
			"Without verified customer relationships, buyer counts, first and repeat purchases, repeat rate, leading customers and concentration, prior-month-only buyers, recency and frequency are unknown. No recorded purchase is not evidence of churn."),
	};
	const sections = [t("注文", "Orders"), t("商品", "Products"), t("得意先", "Customers")];
	const values = {
		...Object.fromEntries(fields.map((key, i) => [key, input.counts[i]])),
		change: delta(c.included, p.included, na), unlinked: c.included,
		orderLimits: t("返品・テスト注文は判別できず、実取引の件数は確定できません。注文小計は税・送料を含まず、入金・決済状況は不明です", "Returns and test orders cannot be separated from genuine transactions. Subtotals exclude tax and shipping; payment status is unknown"),
		productLimits: t("登録日は公開日とは限りません。月末時点の品揃えや在庫は再現できません", "Creation dates do not establish launch dates. The month-end catalog and inventory cannot be reconstructed"),
		customerLimits: sentences.unavailable.slice(0, -1),
	};
	const prose = verified ? chapters.map((chapter) => output[chapter].replace(slot, (_, ref) => values[ref])) : [
		[sentences.volume, sentences.exclusions, sentences.amounts],
		[sentences.catalog, sentences.activity, sentences.ranking],
		[sentences.unlinked, sentences.unavailable],
	].map((parts) => parts.map((s) => language === "en" ? s[0].toUpperCase() + s.slice(1) : s).join(language === "en" ? " " : ""));
	const orderRows = [[t("通貨・小計不明（当月 / 前月）", "Unknown currency/subtotal (this / prior)"), `${c.unpriced} / ${p.unpriced}`]];
	for (const code of [...new Set([...c.money.keys(), ...p.money.keys()])].sort()) {
		const a = c.money.get(code), b = p.money.get(code), scale = digits(code);
		const money = (row, mean) => row?.priced ? fixed(mean ? avg(row) : row.sum, scale) : unknown;
		const comparable = a && b && !c.unpriced && !p.unpriced && a.priced > 0 && b.priced > 0;
		for (const [label, mean] of [[t("注文小計", "Order subtotal"), false], [t("平均注文小計", "Average order subtotal"), true]]) {
			const change = !comparable ? na : mean ? delta(a.sum * BigInt(b.priced), b.sum * BigInt(a.priced), na) : delta(a.sum, b.sum, na);
			orderRows.push([`${code} ${label}`, `${money(a, mean)} / ${money(b, mean)} · ${change}`]);
		}
		orderRows.push([`${code} ${t("小計あり / 該当注文（当月・前月）", "Usable subtotal / orders (this · prior)")}`, `${a?.priced || 0}/${a?.orders || 0} · ${b?.priced || 0}/${b?.orders || 0}`]);
	}
	const rows = [...f.product.entries()].sort(([a], [b]) => a.localeCompare(b));
	const aliases = new Map(rows.map(([id, row], index) => [id, preview ? t(`商品 ${index + 1}`, `Product ${index + 1}`) :
		[row.label, row.jan && `JAN ${row.jan}`, row.code && t(`品番 ${row.code}`, `SKU ${row.code}`)].filter(Boolean).join(" / ") || `ID ${id}`]));
	const productRows = [[t("現行商品で対象注文の記録なし", "Current products without included order lines"), f.withoutLines ?? unknown]];
	if (f.unmatchedLines) productRows.push([t("商品・数量を確認できない明細等", "Unresolved product/quantity lines or missing line sets"), `${unknown}（${f.unmatchedLines}）`]);
	const ranks = (name, source, value, format) => source.sort((a, b) => partial(value(a[1]), value(b[1]))).slice(0, 5)
		.forEach(([id, product], i) => productRows.push([`${name} ${i + 1} · ${aliases.get(id)}`, format(value(product))]));
	ranks(t("数量", "Quantity"), [...rows], (r) => r.count, (n) => n.toString());
	for (const code of c.money.keys()) ranks(code, rows.filter(([, r]) => r.money.has(code)), (r) => r.money.get(code), (n) => fixed(n, digits(code)));
	const customerRows = [[t("未紐付け注文", "Unattributed included orders"), c.included], [t("得意先別指標", "Customer metrics"), unknown]];
	const label = preview ? "店舗 A（匿名）" : config?.label || t("貴店", "Your store");
	const subject = t(`【MANEKI 経営月報】${range.month} · ${label}`, `[MANEKI Monthly Report] ${range.month} · ${label}`);
	const start = `${localDay(range.start, range.timezone)} 00:00`;
	const end = `${localDay(range.end, range.timezone)} 00:00`;
	const period = t(`集計期間：${start} 以上、${end} 未満（${range.timezone}）`,
		`Period: [${start}, ${end}) (${range.timezone}).`);
	const method = verified ? t("Agent が執筆・集計事実を検証済み", "Agent-written, verified against reporting facts") : t("集計ルールによる定型版", "Rule-based narrative");
	const notes = [t("各金額欄は当月 / 前月・前月比。注文小計は保存値で、表示可能な範囲のみを集計。商品金額は記録単価 × 注文数量（税・送料なし）、通貨別上位5件。数量は荷姿の換算前。", "Amounts show this month / prior month and change. Only usable recorded subtotals are aggregated. Product amounts use recorded unit price × ordered quantity, excluding tax and shipping; top five per currency. Quantities do not convert pack sizes."),
		t("現行商品の記録なしは月末在庫や販売可能性を示しません。注文は作成月に計上し、取消・削除は取得時点の状態で判定します。", "Missing lines for current products do not indicate month-end stock or availability for sale. Orders are counted by creation month; exclusions use current recorded state.")];
	const tables = [orderRows, productRows, customerRows];
	const text = [subject, period, method, ...sections.flatMap((name, i) => [`\n${name}`, prose[i], ...tables[i].map((row) => row.join('：')), ...(notes[i] ? [notes[i]] : [])])].join("\n");
	const cell = "padding:7px 8px;text-align:left;vertical-align:top;border-bottom:1px solid #e2e8e6;overflow-wrap:anywhere;word-break:break-word";
	const html = `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head><body style="margin:0;background:#fff;color:#202b27;font:16px/1.6 sans-serif"><main style="max-width:580px;margin:0 auto;padding:16px"><h1 style="font-size:23px">${esc(subject)}</h1><p>${esc(period)}<br>${esc(method)}</p>${sections.map((name, i) =>
		`<section><h2>${esc(name)}</h2><p>${esc(prose[i])}</p><table class="table" aria-label="${esc(name)}" style="width:100%;border-collapse:collapse;table-layout:fixed;font-size:14px"><thead><tr><th scope="col" style="${cell}">${t("指標", "Metric")}</th><th scope="col" style="${cell}">${t("結果", "Result")}</th></tr></thead><tbody>${tables[i].map(([key, value]) =>
			`<tr><th scope="row" style="${cell}">${esc(key)}</th><td style="${cell}">${esc(value)}</td></tr>`).join("")}</tbody></table>${notes[i] ? `<p>${esc(notes[i])}</p>` : ""}</section>`).join("")}</main></body></html>`;
	return {subject, text, html, modelUsed: verified};
}

module.exports = {analyze, renderReport};
