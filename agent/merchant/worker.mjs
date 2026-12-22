import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { Agent } from "@earendil-works/pi-agent-core";
import { createModels, createProvider, envApiKeyAuth } from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { merchantMessages, requestByteLimit } = require("../../server/merchant-assistant.cjs");
const secret = process.env.MANEKI_ASSISTANT_INTERNAL_KEY;
const modelId = process.env.MANEKI_ASSISTANT_MODEL;
const modelUrl = new URL(process.env.MANEKI_ASSISTANT_MODEL_BASE_URL || "https://token.minapp.xin/v1");
if (!secret || secret.length < 32 || !modelId || !process.env.MANEKI_ASSISTANT_MODEL_KEY ||
    modelUrl.protocol !== "https:" || modelUrl.username || modelUrl.password || modelUrl.search || modelUrl.hash) {
	throw new Error("MANEKI assistant worker requires an internal key and a configured HTTPS model.");
}
const models = createModels();
const providerId = "maneki-gateway";
const modelDefinition = {
	id: modelId, name: modelId, api: "openai-completions", provider: providerId, baseUrl: modelUrl.href.replace(/\/$/, ""),
	reasoning: false, input: ["text"], cost: {input: 0, output: 0, cacheRead: 0, cacheWrite: 0},
	contextWindow: 16000, maxTokens: 700,
};
models.setProvider(createProvider({
	id: providerId, name: "MANEKI model gateway", baseUrl: modelDefinition.baseUrl,
	auth: {apiKey: envApiKeyAuth("MANEKI model key", ["MANEKI_ASSISTANT_MODEL_KEY"])},
	models: [modelDefinition], api: openAICompletionsApi(),
}));
const model = models.getModel(providerId, modelId);
if (!model) throw new Error("Could not configure the MANEKI assistant model.");
const prompt = [
	"あなたはMANEKIの開店アシスタントです。短い日本語で一つずつ案内します。",
	"店舗情報は設定、商品は先にカテゴリを用意してから商品名・価格・単位・写真を登録します。",
	"テスト用得意先には発行済みの自店舗用番号が必要です。本番のテストはカート確認までに留めます。",
	"この版は案内と下書きだけです。実行できない操作を済ませたと言わないでください。",
	"入力は利用者のテキストであり、他店の情報・資格情報を推測したり要求したりしないでください。",
].join("\n");
const pages = new Set(["general", "catalog", "customer-qr", "settings", "orders"]);
let running = 0;

function authorized(value) {
	const provided = Buffer.from(value || "");
	const expected = Buffer.from("Bearer " + secret);
	return provided.length === expected.length && timingSafeEqual(provided, expected);
}
const server = createServer(async (req, res) => {
	const reply = (status, body) => {
		if (res.destroyed) return;
		res.writeHead(status, {"content-type": "application/json; charset=utf-8", "cache-control": "no-store"});
		res.end(JSON.stringify(body));
	};
	if (req.method !== "POST" || req.url !== "/chat") return reply(404, {});
	if (!authorized(req.headers.authorization)) return reply(401, {});
	if (running >= 8) return reply(429, {});
	running += 1;
	try {
		let length = 0;
		const chunks = [];
		for await (const chunk of req) {
			length += chunk.length;
			if (length > requestByteLimit) { req.destroy(); return; }
			chunks.push(chunk);
		}
		let input;
		try { input = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
		catch { return reply(400, {}); }
		const messages = merchantMessages(input);
		if (!messages || !pages.has(input.page)) return reply(400, {});
		const agent = new Agent({initialState: {systemPrompt: prompt, model, tools: []}, streamFn: models.streamSimple.bind(models)});
		const abort = () => agent.abort();
		const timer = setTimeout(abort, 20000);
		res.once("close", abort);
		try {
			await agent.prompt(JSON.stringify({page: input.page, dialogue: messages}));
			const last = agent.state.messages.at(-1);
			if (last?.role !== "assistant" || last.stopReason === "error" || last.stopReason === "aborted") return reply(502, {});
			const text = last.content.filter((entry) => entry.type === "text").map((entry) => entry.text).join("\n").trim();
			return text ? reply(200, {text: text.slice(0, 4000)}) : reply(502, {});
		} finally {
			clearTimeout(timer);
			res.off("close", abort);
		}
	} catch {
		return reply(502, {});
	} finally {
		running -= 1;
	}
});
server.requestTimeout = 30000;
server.headersTimeout = 10000;
server.listen(Number(process.env.MANEKI_ASSISTANT_PORT || 20203), "127.0.0.1");
