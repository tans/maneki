const {createReadStream} = require("node:fs");
const {dirname, join} = require("node:path");
const {randomUUID} = require("node:crypto");
const {evaluateTool, applyProposal, ActionError} = require("./merchant-assistant-actions.cjs");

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
	const capabilities = new Map();
	const proposals = new Map();
	const committing = new Set();

	function fail(ctx, status, message = unavailable) {
		ctx.status = status;
		ctx.body = {error: message};
	}

	async function readJson(ctx) {
		if (!ctx.is("application/json")) {
			fail(ctx, 403);
			return false;
		}
		try {
			await parseBody(ctx, async () => {});
			return true;
		} catch (error) {
			fail(ctx, error.status === 413 ? 413 : 400, invalidInput);
			return false;
		}
	}

	const merchantRequest = async (ctx, next) => {
		ctx.set("Cache-Control", "no-store");
		if (!config.assistantEnabled) return fail(ctx, 404);
		if (ctx.get("origin") !== new URL(config.homeUrl).origin) return fail(ctx, 403);
		if (await readJson(ctx)) await next();
	};

	router.get("/assistant/component.js", checkLogin, (ctx) => {
		if (!config.assistantEnabled) return (ctx.status = 404);
		ctx.set("Cache-Control", "private, max-age=86400");
		ctx.type = "application/javascript";
		ctx.body = createReadStream(join(dirname(require.resolve("deep-chat")), "deepChat.bundle.js"));
	});

	router.post("/assistant/chat", checkLogin, merchantRequest, async (ctx) => {
		const cfg = readAssistantConfig(process.env);
		if (!cfg) return fail(ctx, 404);
		const site = new URL(config.homeUrl).origin;
		const messages = merchantMessages(ctx.request.body);
		if (!messages) return fail(ctx, 400, invalidInput);
		const shopId = String(ctx.state.shop._id);
		const now = Date.now();
		for (const [id, record] of budgets) if (record.until <= now) budgets.delete(id);
		const record = budgets.get(shopId) || {until: now + 60000, count: 0};
		if (inFlight.has(shopId) || inFlight.size >= maxInFlight || record.count >= 10 || (!budgets.has(shopId) && budgets.size >= 1000)) {
			return fail(ctx, 429, "少し待ってから、もう一度お試しください。");
		}
		record.count += 1;
		budgets.set(shopId, record);
		inFlight.add(shopId);
		const capability = randomUUID();
		const run = {shop: ctx.state.shop, db: ctx.db, calls: 0};
		capabilities.set("Bearer " + capability, run);
		try {
			const res = await fetchWorker(cfg.url, {
				method: "POST",
				headers: {"content-type": "application/json", authorization: "Bearer " + cfg.key},
				body: JSON.stringify({
					messages,
					page: pageContext(ctx.get("referer"), site),
					capability,
				}),
				signal: AbortSignal.timeout(25000),
				redirect: "error",
			});
			if (!res.ok) return fail(ctx, 502);
			const data = await res.json();
			if (run.proposal) {
				const session = ctx.cookies.get("sessid", {signed: true});
				if (!session) return fail(ctx, 403);
				const now = Date.now();
				for (const [id, pending] of proposals) {
					if (pending.expires <= now || (pending.session === session && pending.shopId === shopId)) proposals.delete(id);
				}
				if (proposals.size >= 512) return fail(ctx, 429);
				const id = randomUUID();
				const {summary} = run.proposal;
				proposals.set(id, {proposal: run.proposal, shopId, session, expires: now + 5 * 60 * 1000});
				ctx.body = {text: "変更内容を確認してください。", proposal: {id, summary}};
				return;
			}
			if (typeof data.text !== "string" || !data.text.trim() || data.text.length > 4000) return fail(ctx, 502);
			ctx.body = {text: plainMarkdown(data.text)};
		} catch {
			return fail(ctx, 502);
		} finally {
			capabilities.delete("Bearer " + capability);
			inFlight.delete(shopId);
		}
	});

	router.post("/assistant/tool", async (ctx) => {
		ctx.set("Cache-Control", "no-store");
		const authorization = ctx.get("authorization");
		const run = capabilities.get(authorization);
		if (!run) return fail(ctx, 401);
		if (!await readJson(ctx)) return;
		if (capabilities.get(authorization) !== run) return fail(ctx, 401);
		const {name, params} = ctx.request.body || {};
		if (run.calls >= 5 || run.proposal) return fail(ctx, 429, "この依頼の操作回数の上限に達しました。");
		run.calls += 1;
		try {
			const result = await evaluateTool(run.db, run.shop, name, params);
			if (result.proposal) {
				if (run.proposal) return fail(ctx, 409, "一度に確認できる変更は1件です。");
				run.proposal = result.proposal;
				ctx.body = {data: {pendingConfirmation: true, summary: result.proposal.summary}};
			} else {
				ctx.body = {data: result.data};
			}
		} catch (error) {
			if (error instanceof ActionError) return fail(ctx, 400, error.message);
			return fail(ctx, 502);
		}
	});

	router.post("/assistant/confirm", checkLogin, merchantRequest, async (ctx) => {
		const {id, confirm} = ctx.request.body || {};
		const pending = proposals.get(id);
		const shopId = String(ctx.state.shop._id);
		const expired = "確認の有効期限が切れたか、すでに処理されました。もう一度依頼してください。";
		if (!pending || pending.expires <= Date.now() || pending.shopId !== shopId ||
			pending.session !== ctx.cookies.get("sessid", {signed: true})) return fail(ctx, 409, expired);
		if (typeof confirm !== "boolean") return fail(ctx, 400, invalidInput);
		if (confirm && committing.has(shopId)) return fail(ctx, 429, "別の変更を処理しています。少し待ってから、もう一度お試しください。");
		proposals.delete(id);
		if (!confirm) {
			ctx.body = {text: "変更を取り消しました。"};
			return;
		}
		committing.add(shopId);
		try {
			await applyProposal(ctx.db, pending.proposal);
			ctx.body = {text: `変更しました。 ${pending.proposal.summary}`};
		} catch (error) {
			if (error instanceof ActionError) return fail(ctx, 409, error.message);
			return fail(ctx, 502, "結果を確認できませんでした。店舗の現在の状態を確認してください。");
		} finally {
			committing.delete(shopId);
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

module.exports = {
	mountMerchantAssistant,
	merchantMessages,
	readAssistantConfig,
	pageContext,
	requestByteLimit,
};
