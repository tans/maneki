const test = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {runInNewContext} = require("node:vm");
const {mountMerchantAssistant, merchantMessages, readAssistantConfig, pageContext} = require("../merchant-assistant.cjs");

test("the assistant toggle loads Deep Chat as a module and mounts it only once", () => {
	const client = readFileSync(require.resolve("../public/js/merchant-assistant.js"), "utf8");
	const scripts = [];
	const widgets = [];
	const panel = {hidden: true};
	const status = {};
	let toggle;
	const button = {
		addEventListener(event, handler) { toggle = handler; },
		setAttribute() {},
	};
	const elements = {
		"[data-assistant-toggle]": button,
		"#merchant-assistant-panel": panel,
		"[data-assistant-status]": status,
		"[data-assistant-widget]": {appendChild(element) { widgets.push(element); }},
	};
	runInNewContext(client, {
		document: {
			querySelector: () => ({querySelector: selector => elements[selector]}),
			createElement: tag => ({tag, style: {}}),
			head: {appendChild(script) { scripts.push(script); }},
		},
		customElements: {get: () => class DeepChat {}},
	});

	toggle();
	assert.equal(panel.hidden, false);
	assert.equal(scripts[0].type, "module");
	scripts[0].onload();
	assert.equal(status.hidden, true);
	assert.equal(widgets[0].tag, "deep-chat");
	toggle();
	assert.equal(panel.hidden, true);
	toggle();
	assert.equal(scripts.length, 1);
	assert.equal(widgets.length, 1);
});

test("bounds input and keeps only permitted dialogue fields", () => {
	assert.deepEqual(merchantMessages({messages: [{role: "user", text: "  商品 ", shopId: "ignored"}]}), [{role: "user", text: "商品"}]);
	assert.equal(merchantMessages({messages: [{role: "system", text: "x"}]}), null);
	assert.equal(merchantMessages({messages: [{role: "user", text: "x".repeat(1501)}]}), null);
	assert.equal(merchantMessages({messages: [{role: "user", text: "x", files: [{}]}]}), null);
	assert.equal(merchantMessages({messages: [{role: "ai", text: "x"}]}), null);
});

test("configuration disallows nonlocal HTTP and paths carrying credentials", () => {
	const env = url => ({MANEKI_ASSISTANT_INTERNAL_KEY: "test".repeat(9), MANEKI_ASSISTANT_INTERNAL_URL: url});
	assert.ok(readAssistantConfig(env("http://127.0.0.1:20203/chat")));
	assert.equal(readAssistantConfig(env("http://example.test/chat")), null);
	assert.equal(readAssistantConfig(env("https://example.test/chat?k=sample")), null);
	assert.equal(readAssistantConfig(env("https://u:p@example.test/chat")), null);
	assert.equal(readAssistantConfig({}), null);
});

test("only a same-origin allowlisted page label is sent", () => {
	assert.equal(pageContext("https://shop.test/mine/items?search=sample", "https://shop.test"), "catalog");
	assert.equal(pageContext("https://other.test/mine/items", "https://shop.test"), "general");
	assert.equal(pageContext("https://shop.test/mine/qrcodes", "https://shop.test"), "customer-qr");
});

test("authenticated merchant chat uses bounded data and escapes output; guards failed calls", async () => {
	const urlKey = "MANEKI_ASSISTANT_INTERNAL_URL", authKey = "MANEKI_ASSISTANT_INTERNAL_KEY";
	const env = [process.env[urlKey], process.env[authKey]];
	process.env[urlKey] = "http://127.0.0.1:20203/chat";
	process.env[authKey] = "test".repeat(9);
	try {
		const routes = new Map();
		const router = {
			get(path, ...handlers) { routes.set("get " + path, handlers); },
			post(path, ...handlers) { routes.set("post " + path, handlers); },
		};
		let calls = 0;
		const auth = (ctx, next) => { if (!ctx.state.shop) {ctx.status = 401; return;} return next(); };
		mountMerchantAssistant(router, auth, {assistantEnabled: true, homeUrl: "https://shop.test"}, async (url, req) => {
			calls++;
			assert.equal(url, "http://127.0.0.1:20203/chat");
			const body = JSON.parse(req.body);
			assert.deepEqual(body.messages, [{role: "user", text: "初めての商品"}]);
			assert.equal(body.page, "catalog");
			assert.match(body.capability, /^[a-f0-9-]{36}$/);
			assert.equal(body.shopId, undefined);
			return {ok: true, json: async () => ({text: "<b>[案内]</b>"})};
		}, async () => {});
		const handlers = routes.get("post /assistant/chat");
		const ctx = {state: {}, request: {body: {shopId: "should not be forwarded", messages: [{role: "user", text: "初めての商品"}]}}, set() {}, is: () => true,
			get: key => ({origin: "https://shop.test", referer: "https://shop.test/mine/items?buyer=private"})[key]};
		const run = () => handlers[0](ctx, () => handlers[1](ctx, () => handlers[2](ctx)));
		await run();
		assert.equal(ctx.status, 401);
		ctx.state.shop = {_id: "synthetic-store"};
		await run();
		assert.equal(ctx.body.text, "\\<b\\>\\[案内\\]\\</b\\>");
		const get = ctx.get;
		ctx.get = key => key === "origin" ? "https://other.test" : get(key);
		await run();
		assert.equal(ctx.status, 403);
		assert.equal(calls, 1);
	} finally {
		for (const [i,k] of [urlKey, authKey].entries()) {
			if (env[i] === undefined) delete process.env[k]; else process.env[k] = env[i];
		}
	}
});

test("only the proposing merchant session can apply a change, and only once", async () => {
	const env = {...process.env};
	process.env.MANEKI_ASSISTANT_INTERNAL_KEY = "test".repeat(9);
	process.env.MANEKI_ASSISTANT_INTERNAL_URL = "http://127.0.0.1:20203/chat";
	const posts = new Map();
	const router = {get() {}, post(path, ...handlers) { posts.set(path, handlers); }};
	const firstShop = {_id: "shop-one", name: "Original"};
	let changes = 0;
	let capability;
	const db = {SHOP: {async findOneAndUpdate(filter, update) {
		assert.deepEqual(filter, {_id: firstShop._id, name: "Original"});
		assert.deepEqual(update, {$set: {name: "New name"}});
		changes += 1;
		return {_id: firstShop._id};
	}}};
	const run = async (path, body, {shop = firstShop, session = "session-one", origin = "https://shop.test", auth = ""} = {}) => {
		const ctx = {
			state: {shop}, db, request: {body},
			get: key => ({origin, authorization: auth})[key],
			is: () => true, set() {}, cookies: {get: () => session},
		};
		const [first, ...rest] = posts.get(path);
		const handle = (index) => rest[index]?.(ctx, () => handle(index + 1));
		await first(ctx, () => handle(0));
		return ctx;
	};
	const fakeWorker = async (_url, request) => {
		capability = "Bearer " + JSON.parse(request.body).capability;
		const tool = await run("/assistant/tool", {
			name: "prepare_shop_update", params: {field: "name", value: "New name"},
		}, {auth: capability});
		assert.equal(tool.body.data.pendingConfirmation, true);
		return {ok: true, json: async () => ({text: "Worker response"})};
	};
	mountMerchantAssistant(router, (_ctx, next) => next(), {assistantEnabled: true, homeUrl: "https://shop.test"}, fakeWorker, async () => {});
	const messages = [{role: "user", text: "Change the shop name"}];
	try {
		const preview = await run("/assistant/chat", {messages});
		assert.equal(changes, 0);
		assert.match(preview.body.proposal.summary, /Original → New name/);
		assert.equal((await run("/assistant/tool", {name: "shop_overview", params: {}}, {auth: capability})).status, 401);
		const request = {id: preview.body.proposal.id, confirm: true};
		assert.equal((await run("/assistant/confirm", request, {shop: {_id: "another-shop"}})).status, 409);
		assert.equal((await run("/assistant/confirm", request, {session: "other-session"})).status, 409);
		assert.equal((await run("/assistant/confirm", request, {origin: "https://other.test"})).status, 403);
		const confirmed = await run("/assistant/confirm", request);
		assert.match(confirmed.body.text, /変更しました/);
		assert.equal((await run("/assistant/confirm", request)).status, 409);
		const canceled = await run("/assistant/chat", {messages});
		const cancel = {id: canceled.body.proposal.id, confirm: false};
		assert.match((await run("/assistant/confirm", cancel)).body.text, /取り消しました/);
		assert.equal((await run("/assistant/confirm", {...cancel, confirm: true})).status, 409);
		assert.equal(changes, 1);
	} finally {
		for (const key of ["MANEKI_ASSISTANT_INTERNAL_KEY", "MANEKI_ASSISTANT_INTERNAL_URL"]) {
			if (env[key] === undefined) delete process.env[key]; else process.env[key] = env[key];
		}
	}
});
