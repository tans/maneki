const test = require("node:test");
const assert = require("node:assert/strict");
const {mountMerchantAssistant, merchantMessages, readAssistantConfig, pageContext} = require("../merchant-assistant.cjs");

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
			assert.deepEqual(JSON.parse(req.body), {messages: [{role: "user", text: "初めての商品"}], page: "catalog"});
			return {ok: true, json: async () => ({text: "<b>[案内]</b>"})};
		}, async () => {});
		const handlers = routes.get("post /assistant/chat");
		const ctx = {state: {}, request: {body: {shopId: "should not be forwarded", messages: [{role: "user", text: "初めての商品"}]}}, set() {}, is: () => true,
			get: key => ({origin: "https://shop.test", referer: "https://shop.test/mine/items?buyer=private"})[key]};
		const run = () => handlers[0](ctx, () => handlers[1](ctx));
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
