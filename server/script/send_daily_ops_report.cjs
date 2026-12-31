#!/usr/bin/env node

const path = require("node:path");
const {parseArgs} = require("node:util");
const {MongoClient, ObjectId} = require("mongodb");
const {readFacts, reportRange} = require("./daily-ops-facts.cjs");
const {healthFacts, logName} = require("./daily-ops-health.cjs");
const {analyze, followUpCandidates, present, render} = require("./daily-ops-report.cjs");
const {renderHtml} = require("./daily-ops-html.cjs");
const {deliver, openOutbox} = require("./daily-ops-mail.cjs");

require("dotenv").config({path: path.resolve(__dirname, "../../.env"), quiet: true});
require("dotenv").config({path: path.resolve(__dirname, "../.env"), quiet: true});

const outboxPath = path.resolve(__dirname, "../.daily-ops-outbox");

function optionsFor(argv) {
	return parseArgs({args: argv, options: {
		help: {type: "boolean", short: "h"},
		"dry-run": {type: "boolean"},
		html: {type: "boolean"},
		"with-agent": {type: "boolean"},
		"with-shop-names": {type: "boolean"},
		date: {type: "string"},
		"shop-short": {type: "string"},
		"health-log": {type: "string"},
		timezone: {type: "string"},
	}}).values;
}

function recipientsFor(env) {
	const configured = env.DEV_REPORT_EMAIL || env.DEV_PREVIEW_EMAIL || "";
	return [...new Set(configured.split(/[,;；\r\n]+/).map((value) => value.trim())
		.filter((value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)))];
}

async function collect(range, options, tryAgent, anonymize) {
	const rawUrl = process.env.DB_URL;
	if (!rawUrl) throw new Error("DB_URL 未配置");
	const uri = /^mongodb(\+srv)?:\/\//.test(rawUrl) ? rawUrl : "mongodb://" + rawUrl;
	const client = new MongoClient(uri, {appName: "maneki-daily-ops", serverSelectionTimeoutMS: 5000});
	let facts;
	try {
		facts = await readFacts(client.db(), range, options["shop-short"], ObjectId);
	} finally {
		await client.close();
	}
	const health = healthFacts(options["health-log"] || logName, range);
	const candidates = followUpCandidates(facts);
	const analysis = await analyze(facts, {candidates, health, env: process.env, enabled: tryAgent()});
	const view = present(facts, {health, candidates, analysis, anonymize});
	return {text: render(view), html: renderHtml(view), diagnostics: {analysisStatus: analysis.status, usage: analysis.usage, narrative: analysis.narrative}};
}

async function run() {
	const options = optionsFor(process.argv.slice(2));
	if (options.help) {
		console.log("bun server/script/send_daily_ops_report.cjs [--dry-run [--date YYYY-MM-DD] [--shop-short SHORT] [--timezone ZONE] [--health-log FILE] [--with-agent] [--with-shop-names] [--html]]");
		return;
	}
	const dry = options["dry-run"];
	if (!dry && Object.keys(options).length) throw new Error("所有调试参数均需配合 --dry-run");
	const timezone = options.timezone || process.env.REPORT_TIMEZONE || "Asia/Shanghai";
	const range = reportRange(options.date, timezone);
	if (dry) {
		const named = options["with-shop-names"];
		const {text, html, diagnostics} = await collect(range, options, () => options["with-agent"], !named);
		const status = `dry-run · ${named ? "仅限内部、含店铺名称" : "店铺已脱敏"}、未发送邮件`;
		if (options.html) {
			console.log(html);
			console.error(status, JSON.stringify(diagnostics));
		} else {
			console.log(text);
			console.log(status, JSON.stringify(diagnostics));
		}
		return;
	}
	const env = process.env;
	const recipients = recipientsFor(env);
	if (!env.RESEND_API_KEY || !recipients.length) throw new Error("日报发件配置不完整");
	const outbox = openOutbox(outboxPath, range);
	if (outbox.sent()) {
		console.log(`[${range.day}] 已确认投递，跳过`);
		return;
	}
	const from = env.MAIL_FROM || "maneki<noreply@minapp.xin>";
	let payload = outbox.readPayload();
	if (!payload) {
		let pending = false;
		const report = await collect(range, options, () => {
			const claim = outbox.claimAnalysis();
			pending = claim.pending;
			return claim.claimed;
		}, false);
		if (pending) {
			console.log(`[${range.day}] 日报正在准备，跳过并发执行`);
			return;
		}
		console.log(`[${range.day}] 报告已生成`, JSON.stringify(report.diagnostics));
		payload = outbox.savePayload({
			from, to: recipients, subject: `【运行日报】${range.day.replaceAll("-", "/")}`, text: report.text, html: report.html,
		});
	}
	if (payload.from !== from || JSON.stringify(payload.to) !== JSON.stringify(recipients)) {
		throw new Error("已准备的日报投递配置有变动，需确认");
	}
	if (range.day !== reportRange("", timezone).day) {
		throw new Error("已超出该统计日的正常投递窗口");
	}
	const result = await deliver({outbox, payload, apiKey: env.RESEND_API_KEY});
	console.log(`[${range.day}] ${result === "sent" ? "投递已确认" : "已确认投递，跳过"}`);
}

run().catch((error) => {
	// DB and network errors can contain infrastructure details. Keep logs limited to classified errors.
	const name = error?.name || "Error";
	const message = name === "Error" && /^[\u3400-\u9fff]/.test(error.message) ? error.message : name;
	console.error(`日报任务失败 · ${message}`);
	process.exitCode = 1;
});
