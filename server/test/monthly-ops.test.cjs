const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {collectShop, monthRange, readConfig} = require("../script/monthly-ops-facts.cjs");
const {deliver, openOutbox} = require("../script/daily-ops-mail.cjs");
const {analyze, renderReport} = require("../script/monthly-ops-report.cjs");
const {groups, validOutput} = require("../monthly-ops-agent.cjs");
const {internalFor, ownerFor, sendStore} = require("../script/send_monthly_ops_report.cjs");
const id = (n) => n.toString(16).padStart(24, "0");
const range = monthRange("2024-02", new Date("2024-02-29T16:00:00.000Z"));
const env = {DEV_REPORT_EMAIL: "123@qq.com", MANEKI_ASSISTANT_INTERNAL_KEY: "x".repeat(32), MANEKI_ASSISTANT_INTERNAL_URL: "http://127.0.0.1:20203/chat"};

function fixture() {
	const shop = {_id: id(1), email: "owner@example.com"};
	const product = (n, shopid = shop._id) => ({_id: id(n), shopid, name: "Contact info must not appear"});
	const order = (n, createTime, fields) => ({_id: id(n), shopid: shop._id, createTime, total: 20,
		items: [{_id: id(3), cnt: 2, price: 10, name: "bob@example.com"}], paid: true, currency: "EUR", customerId: "forged", qrNo: 44, ...fields});
	const data = {z03_item: [product(3), product(4), product(5, id(2))], z03_item_remove: [], z03_order: [
		order(6, new Date(range.start - 1)), order(7, range.start), order(8, new Date(range.end - 1), {total: "15.25", items: [{_id: id(3), cnt: 1, price: "15.25"}]}),
		order(9, range.end), order(10, range.start, {status: -1, deleted: true}), order(11, range.start, {deleted: true}),
		order(12, range.start, {shopid: id(2), total: 999999}), order(13, range.start, {shopid: [shop._id], total: 999999}),
	]};
	// Keep the fake deliberately loose so the local shop/time guards are exercised as well as the Mongo filters.
	const db = {collection: (name) => ({find(filter, options) {
		assert.deepEqual(filter.shopid.$in, [shop._id, shop._id]);
		assert(!options.projection.customerId && !options.projection.qrNo && !options.projection.name);
		if (name === "z03_order") assert.deepEqual(filter.createTime, {$gte: range.prior, $lt: range.end});
		return name === "z03_order" ? data[name] : {toArray: async () => data[name]};
	}})};
	const config = readConfig({[shop._id]: {ownerEmail: "OWNER@example.com", label: "<Approved Company>", currencyByOrder: {[id(6)]: "JPY", [id(7)]: "JPY", [id(8)]: "USD"}}}).get(shop._id);
	return {shop, db, data, config};
}

test("Shanghai half-open leap-month boundary and year rollover", () => {
	assert.equal(range.start.toISOString(), "2024-01-31T16:00:00.000Z");
	assert.equal(range.end.toISOString(), "2024-02-29T16:00:00.000Z");
	assert.equal(monthRange(undefined, new Date("2024-12-31T16:00:00.000Z")).month, "2024-12");
	assert.throws(() => monthRange("2024-03", range.end));
	assert.throws(() => monthRange("2024-00", range.end));
});

test("collects same-shop facts only, separates currencies, never trusts submitted identity or payment", async () => {
	const {db, shop, config, data} = fixture();
	const facts = await collectShop(db, shop, range, config);
	assert.deepEqual([facts.current.records, facts.current.included, facts.current.cancelled, facts.current.removed, facts.prior.included], [4, 2, 1, 1, 1]);
	assert.deepEqual([...facts.current.money].map(([currency, row]) => [currency, row.sum]), [["JPY", 20n], ["USD", 1525n]]);
	assert.equal(facts.withoutLines, 1);
	assert.equal(facts.product.get(id(3)).count, 3n);
	const report = await renderReport(facts, range, config, {preview: true, model: async (input) => analyze(input, env, async (url, req) => {
		assert.equal(url.pathname, "/monthly-ops");
		assert.deepEqual(Object.keys(JSON.parse(req.body)), ["language", "counts"]);
		assert.deepEqual(JSON.parse(req.body).counts, [4, 2, 1, 1, 1, 0, 2, 0, 1, 0]);
		return {ok: true, json: async () => ({result: groups.map((keys) => [1, ...keys.slice().reverse()])})};
	})});
	assert(report.modelUsed);
	assert.match(report.text, /JPY 注文小計：20 \/ 20 · 0.0%/);
	assert.match(report.text, /USD 注文小計：15.25 \/ 不明/);
	assert.match(report.text, /未紐付け注文：2/);
	assert.doesNotMatch(report.text + report.html, /EUR|999999|example.com|Approved|forged|000000000000|<link|<img/i);
	assert(report.html.includes('<table') && report.html.includes('lang="ja"'));
	const unknown = await collectShop(db, shop, range, null);
	assert.equal(unknown.current.unpriced, 2);
	assert.equal(unknown.current.money.size, 0);
	assert(!validOutput(groups.map((keys) => [0, ...keys.map(() => keys[0])])));
	const fallback = await renderReport(unknown, range, {...config, language: "en"}, {model: async () => { return "<script>invalid</script>"; }});
	assert(!fallback.modelUsed);
	assert.match(fallback.html, /&lt;Approved Company&gt;/);
	assert.doesNotMatch(fallback.html, /<script/);
	data.z03_order = [];
	const empty = await collectShop(db, shop, range, null);
	assert(!empty.active && !empty.current.included && empty.withoutLines === 2);
});

test("approved current pair, one-recipient payloads, role-specific immutable replay", async (t) => {
	const {shop, config} = fixture();
	assert.equal(ownerFor(shop, {}, internalFor(env)), "");
	assert.equal(ownerFor(shop, config, internalFor(env)), shop.email);
	assert.equal(ownerFor({...shop, email: "replacement@example.com"}, config, internalFor(env)), "");
	assert.equal(internalFor({...env, MONTHLY_OPS_INTERNAL_EMAIL: "999@qq.com"}), "");
	assert.equal(internalFor({DEV_REPORT_EMAIL: "123@qq.com,456@qq.com"}), "");
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "monthly-ops-"));
	t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
	const deliveries = [];
	const prepare = async () => ({subject: "same subject", text: "same text", html: "same HTML"});
	const args = {outboxRoot: dir, shop, range, owner: shop.email, internal: internalFor(env), from: "from@example.com", apiKey: "mock",
		stillApproved: async () => true, transport: (options) => deliver({...options, fetchMail: async (_, req) => {
			const key = req.headers["Idempotency-Key"];
			deliveries.push([key, JSON.parse(req.body)]);
			return {ok: !(deliveries.length === 1), status: 500, json: async () => ({id: "mock-id"})};
		}})};
	assert.deepEqual(await sendStore(args), []);
	assert.deepEqual(await sendStore({...args, prepare}), ["failed", "sent"]);
	assert.deepEqual(await sendStore({...args, prepare: () => assert.fail("frozen")}), ["sent", "already-sent"]);
	assert.deepEqual(deliveries[0], deliveries[2]);
	assert.notEqual(deliveries[0][0], deliveries[1][0]);
	assert.equal(deliveries[0][1].subject, deliveries[1][1].subject);
	assert.equal(deliveries[0][1].html, deliveries[1][1].html);
	assert.equal(deliveries[0][1].text, deliveries[1][1].text);
	assert.deepEqual(deliveries.map(([, msg]) => msg.to), [[shop.email], ["123@qq.com"], [shop.email]]);
	assert(deliveries.every(([, msg]) => !("cc" in msg) && !("bcc" in msg)));
	assert.deepEqual(await sendStore({...args, owner: "changed@example.com"}), ["blocked", "already-sent"]);
	assert.deepEqual(await sendStore({...args, stillApproved: async () => false}), ["blocked", "blocked"]);
	let clock = 0;
	const expiring = openOutbox(dir, {day: "expiry"}, () => clock);
	expiring.startAttempt();
	clock = 86400000;
	assert.throws(() => expiring.startAttempt(), /窗口/);
	assert.equal(openOutbox(dir, {day: "2024-02-29"}).key, "maneki-daily-ops/2024-02-29");
});
