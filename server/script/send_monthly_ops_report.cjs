#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const {parseArgs} = require("node:util");
const {bsonId, collectShop, email, listShops, monthRange, readConfig} = require("./monthly-ops-facts.cjs");
const {analyze, renderReport} = require("./monthly-ops-report.cjs");
const {deliver, installOnce, openOutbox, readJson} = require("./daily-ops-mail.cjs");

const root = path.resolve(__dirname, "../.monthly-ops-outbox");
const ownerFor = (shop, config, internal) => email(shop?.email) === config?.ownerEmail && config.ownerEmail !== internal ? config.ownerEmail : "";
function approvedStores(file) {
	if (!file) return new Map();
	if (!path.isAbsolute(file)) throw new Error("月报审批文件必须使用绝对路径");
	const stat = fs.statSync(file);
	if (!stat.isFile() || (stat.mode & 0o077)) throw new Error("月报审批文件必须为私有文件");
	return readConfig(readJson(file));
}

function internalFor(env) {
	const list = new Set((env.DEV_REPORT_EMAIL || env.DEV_PREVIEW_EMAIL || "").split(/[,;；\r\n]+/)
		.map(email).filter((address) => /^\d+@qq\.com$/.test(address)));
	const configured = env.MONTHLY_OPS_INTERNAL_EMAIL;
	return configured === undefined ? (list.size === 1 ? [...list][0] : "") : list.has(email(configured)) ? email(configured) : "";
}

async function sendStore({outboxRoot, shop, range, owner, internal, from, apiKey, prepare, stillApproved, transport = deliver}) {
	const id = bsonId(shop._id);
	if (!id || !/^\d{4}-(0[1-9]|1[0-2])$/.test(range.month) || !owner || !internal || owner === internal) throw new Error("Invalid delivery scope");
	const dir = path.join(outboxRoot, range.month, id);
	const file = path.join(dir, "report.json");
	let frozen = readJson(file);
	if (!frozen) {
		if (!prepare) return [];
		const report = await prepare();
		fs.mkdirSync(dir, {recursive: true, mode: 0o700});
		installOnce(file, {from, owner, internal, subject: report.subject, text: report.text, html: report.html});
		frozen = readJson(file);
	}
	const outcomes = [];
	for (const [role, to] of [["owner", owner], ["internal", internal]]) {
		try {
			if (frozen.from !== from || frozen[role] !== to || !await stillApproved()) {
				outcomes.push("blocked");
				continue;
			}
			const outbox = openOutbox(dir, {day: role}, Date.now, `maneki-monthly-ops/${range.month}/${id}/${role}`);
			const payload = {from: frozen.from, to: [frozen[role]], subject: frozen.subject, text: frozen.text, html: frozen.html};
			outcomes.push(await transport({outbox, payload, apiKey}));
		} catch { outcomes.push("failed"); }
	}
	return outcomes;
}

async function run() {
	const {values: args} = parseArgs({options: {
		help: {type: "boolean"}, "dry-run": {type: "boolean"}, month: {type: "string"}, "with-agent": {type: "boolean"},
		html: {type: "boolean"}, "shop-index": {type: "string"}, retry: {type: "boolean"},
	}});
	if (args.help) {
		console.log("send_monthly_ops_report.cjs [--dry-run [--month YYYY-MM] [--shop-index N] [--with-agent] [--html] | --retry]");
		return;
	}
	const dry = args["dry-run"];
	if ((dry && args.retry) || (!dry && Object.keys(args).some((key) => key !== "retry")) ||
		(args["shop-index"] !== undefined && !/^[1-9][0-9]{0,5}$/.test(args["shop-index"]))) throw new Error("月报参数无效");
	const range = monthRange(args.month);
	if (!dry && !args.retry && !range.today.endsWith("-01")) { console.log("月报只在月初执行"); return; }
	const env = process.env;
	const enabled = env.MONTHLY_OPS_SEND_ENABLED === "true";
	if (args.retry && !enabled) { console.log("月报发送关闭，未执行重试"); return; }
	const config = approvedStores(env.MONTHLY_OPS_CONFIG);
	const internal = internalFor(env);
	const mailEnabled = enabled && !dry;
	if (mailEnabled && (!internal || !env.RESEND_API_KEY)) throw new Error("月报邮件配置不完整");
	const {MongoClient} = require("mongodb");
	if (!env.DB_URL) throw new Error("DB_URL 未配置");
	const uri = /^mongodb(\+srv)?:\/\//.test(env.DB_URL) ? env.DB_URL : "mongodb://" + env.DB_URL;
	const client = new MongoClient(uri, {appName: "maneki-monthly-ops", serverSelectionTimeoutMS: 5000});
	try {
		const db = client.db();
		const shops = await listShops(db, range);
		const summary = {month: range.month, shops: shops.length, eligible: 0, unverified: 0,
			noActivity: 0, noActivityEligible: 0, failedShops: 0, outcomes: {}, mailEnabled};
		let sample;
		for (const [index, shop] of shops.entries()) {
			const settings = config.get(bsonId(shop._id));
			const owner = ownerFor(shop, settings, internal);
			if (owner) summary.eligible++; else summary.unverified++;
			try {
				const facts = args.retry ? null : await collectShop(db, shop, range, settings);
				if (facts && !facts.active) { summary.noActivity++; if (owner) summary.noActivityEligible++; }
				if (dry && (args["shop-index"] ? Number(args["shop-index"]) === index + 1 :
					!sample || facts.current.included > sample.current.included || (!sample.active && facts.active))) sample = facts;
				if (!mailEnabled || !owner) continue;
				const outcomes = await sendStore({outboxRoot: root, shop, range, owner, internal,
					from: env.MAIL_FROM || "maneki<noreply@minapp.xin>", apiKey: env.RESEND_API_KEY,
					prepare: facts && (() => renderReport(facts, range, settings, {model: (input) => analyze(input, env)})),
					async stillApproved() {
						const current = await db.collection("z03_shop").findOne({_id: shop._id}, {projection: {email: 1}, maxTimeMS: 5000});
						const latest = approvedStores(env.MONTHLY_OPS_CONFIG).get(bsonId(shop._id));
						return ownerFor(current, latest, internal) === owner;
					},
				});
				for (const outcome of outcomes) summary.outcomes[outcome] = (summary.outcomes[outcome] || 0) + 1;
			} catch { summary.failedShops++; }
		}
		if (args.retry) { summary.noActivity = null; summary.noActivityEligible = null; }
		console.error(JSON.stringify(summary));
		if (dry && sample) {
			const report = await renderReport(sample, range, null, {preview: true,
				model: args["with-agent"] && ((input) => analyze(input, env, fetch, (status) => console.error(`monthly-agent: ${status}`))),
			});
			console.log(args.html ? report.html : report.text);
		} else if (dry && args["shop-index"]) throw new Error("未找到指定店铺序号");
		if (summary.failedShops || summary.outcomes.failed || summary.outcomes.blocked) process.exitCode = 1;
	} finally { await client.close(); }
}

if (require.main === module) {
	require("dotenv").config({path: path.resolve(__dirname, "../../.env"), quiet: true});
	require("dotenv").config({path: path.resolve(__dirname, "../.env"), quiet: true});
	run().catch((error) => {
		const message = /^[\u3400-\u9fff]/.test(error.message) ? error.message : error.name;
		console.error(`月报任务失败 · ${message}`);
		process.exitCode = 1;
	});
}
module.exports = {internalFor, ownerFor, sendStore};
