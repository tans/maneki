const {createReadStream} = require("node:fs");
const {dirname, join} = require("node:path");

const unavailable = "アシスタントに接続できませんでした。";
const invalidInput = "入力内容が長すぎるか、対応していない形式です。";
const requestByteLimit = 48 * 1024;
const maxInFlight = 8;
const inFlight = new Set();
const budgets = new Map();

function merchantMessages(body) {
	if (!body || !Array.isArray(body.messages) || body.messages.length < 1 || body.messages.length > 6) return null;
	const result = [];
	let total = 0;
	for (const entry of body.messages) {
		if (!entry || !["user", "ai"].includes(entry.role) || typeof entry.text !== "string" || entry.files?.length) return null;
		const text = entry.text.trim();
		if (!text || text.length > (entry.role === "user" ? 1500 : 4000)) return null;
		total += text.length;
		result.push({role: entry.role, text});
	}
	return total <= 7000 && result.at(-1).role === "user" ? result : null;
}
function pageContext(referer, origin) {
	try {
		const u = new URL(referer);
		if (u.origin !== origin) return "general";
		if (/^\/mine\/(?:items|item|cates)(?:\/|$)/.test(u.pathname)) return "catalog";
		if (/^\/mine\/qrcodes(?:\/|$)/.test(u.pathname)) return "customer-qr";
		if (/^\/mine\/settings(?:\/|$)/.test(u.pathname)) return "settings";
		if (/^\/mine\/orders(?:\/|$)/.test(u.pathname)) return "orders";
	} catch {}
	return "general";
}
function plainMarkdown(value) {
	return value.replace(/[\\<>\[\]!*_#~\x60]/g, "\\$&");
}
function readAssistantConfig(env) {
	const key = env.MANEKI_ASSISTANT_INTERNAL_KEY;
	if (!key || key.length < 32 || !env.MANEKI_ASSISTANT_INTERNAL_URL) return null;
	try {
		const url = new URL(env.MANEKI_ASSISTANT_INTERNAL_URL);
		const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
		if ((url.protocol !== "https:" && !(url.protocol === "http:" && local)) ||
			url.username || url.password || url.search || url.hash) return null;
		return {url: url.href, key};
	} catch { return null; }
}

function mountMerchantAssistant(router, checkLogin, config, fetchWorker = fetch, parseBody = createChatBodyParser()) {
	router.get("/assistant/component.js", checkLogin, (ctx) => {
		if (!config.assistantEnabled) return (ctx.status = 404);
		ctx.set("Cache-Control", "private, max-age=86400");
		ctx.type = "application/javascript";
		ctx.body = createReadStream(join(dirname(require.resolve("deep-chat")), "deepChat.bundle.js"));
	});

	router.post("/assistant/chat", checkLogin, async (ctx) => {
		const cfg = readAssistantConfig(process.env);
		ctx.set("Cache-Control", "no-store");
		function error(status, message) {
			ctx.status = status;
			ctx.body = {error: message};
		}
		if (!config.assistantEnabled || !cfg) return error(404, unavailable);
		const site = new URL(config.homeUrl).origin;
		if (!ctx.is("application/json") || ctx.get("origin") !== site) return error(403, unavailable);
		try {
			await parseBody(ctx, async () => {});
		} catch (err) {
			return error(err.status === 413 ? 413 : 400, invalidInput);
		}
		const messages = merchantMessages(ctx.request.body);
		if (!messages) return error(400, invalidInput);
		const shopId = String(ctx.state.shop._id);
		const now = Date.now();
		for (const [id, record] of budgets) if (record.until <= now) budgets.delete(id);
		const record = budgets.get(shopId) || {until: now + 60000, count: 0};
		if (inFlight.has(shopId) || inFlight.size >= maxInFlight || record.count >= 10 || (!budgets.has(shopId) && budgets.size >= 1000)) {
			return error(429, "少し待ってから、もう一度お試しください。");
		}
		record.count += 1;
		budgets.set(shopId, record);
		inFlight.add(shopId);
		try {
			const res = await fetchWorker(cfg.url, {
				method: "POST",
				headers: {"content-type": "application/json", authorization: "Bearer " + cfg.key},
				body: JSON.stringify({messages, page: pageContext(ctx.get("referer"), site)}),
				signal: AbortSignal.timeout(25000),
				redirect: "error",
			});
			if (!res.ok) return error(502, unavailable);
			const data = await res.json();
			if (typeof data.text !== "string" || !data.text.trim() || data.text.length > 4000) return error(502, unavailable);
			ctx.body = {text: plainMarkdown(data.text)};
		} catch {
			return error(502, unavailable);
		} finally {
			inFlight.delete(shopId);
		}
	});
}
function createChatBodyParser() {
	return require("koa-body")({
		jsonLimit: requestByteLimit,
		multipart: false,
		urlencoded: false,
		text: false,
	});
}

module.exports = {mountMerchantAssistant, merchantMessages, readAssistantConfig, pageContext, requestByteLimit};
