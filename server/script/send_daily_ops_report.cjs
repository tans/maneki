#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const monk = require("monk");
const {ObjectId} = require("mongodb");

require("dotenv").config({path: path.resolve(__dirname, "../../.env"), quiet: true});
require("dotenv").config({path: path.resolve(__dirname, "../.env"), quiet: true});

const DEFAULT_TIMEZONE = process.env.REPORT_TIMEZONE || "Asia/Shanghai";
const DEFAULT_HEALTH_LOG = path.resolve(__dirname, "monitor_shinki_health.log");

const logStep = (message, extra) => {
	const stamp = new Date().toISOString();
	if (extra === undefined) {
		console.log(`[send_daily_ops_report] ${stamp} ${message}`);
		return;
	}
	console.log(`[send_daily_ops_report] ${stamp} ${message}`, extra);
};

const usage = () => {
	console.log("Usage:");
	console.log(
		"  node server/script/send_daily_ops_report.cjs [--date YYYY-MM-DD] [--shop-short shinki] [--dev-email dev@example.com] [--health-log ./server/script/monitor_shinki_health.log] [--dry-run]",
	);
	console.log("");
	console.log("Notes:");
	console.log("  - Default report date is yesterday (local timezone).");
	console.log("  - Registrations are counted from qrcode collection by ObjectId timestamp.");
	console.log("  - Downtime is inferred from monitor_shinki_health JSON logs.");
};

const normalizeText = (value) => String(value || "").trim();

const parseEmails = (input) => {
	if (!input) return [];
	const items = String(input)
		.replace(/[\n\r]/g, ",")
		.replace(/[；;]/g, ",")
		.split(",")
		.map((i) => i.trim())
		.filter(Boolean);
	const emailReg = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
	return Array.from(new Set(items.filter((i) => emailReg.test(i.toLowerCase()))));
};

const parseArgs = (argv) => {
	const options = {
		date: "",
		shopShort: "",
		devEmail: "",
		healthLog: DEFAULT_HEALTH_LOG,
		dryRun: false,
		timezone: DEFAULT_TIMEZONE,
	};

	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === "-h" || arg === "--help") {
			options.help = true;
			continue;
		}
		if (arg === "--date") {
			options.date = normalizeText(argv[++i]);
			continue;
		}
		if (arg === "--shop-short") {
			options.shopShort = normalizeText(argv[++i]);
			continue;
		}
		if (arg === "--dev-email") {
			options.devEmail = normalizeText(argv[++i]);
			continue;
		}
		if (arg === "--health-log") {
			const raw = normalizeText(argv[++i]);
			if (raw) {
				options.healthLog = path.resolve(process.cwd(), raw);
			}
			continue;
		}
		if (arg === "--dry-run") {
			options.dryRun = true;
			continue;
		}
		if (arg === "--timezone") {
			options.timezone = normalizeText(argv[++i]) || DEFAULT_TIMEZONE;
			continue;
		}
		console.error(`Unknown argument: ${arg}`);
		options.help = true;
		return options;
	}

	return options;
};

const formatDateLabel = (dateObj, timezone) => {
	return dateObj.toLocaleDateString("zh-CN", {
		timeZone: timezone,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	});
};

const getReportRange = (dateInput, timezone) => {
	let target = null;
	if (dateInput) {
		if (!/^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
			throw new Error("--date format must be YYYY-MM-DD");
		}
		target = new Date(`${dateInput}T00:00:00`);
	} else {
		const now = new Date();
		target = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 0, 0, 0, 0);
	}

	const start = new Date(target.getFullYear(), target.getMonth(), target.getDate(), 0, 0, 0, 0);
	const end = new Date(target.getFullYear(), target.getMonth(), target.getDate() + 1, 0, 0, 0, 0);
	return {
		start,
		end,
		label: formatDateLabel(start, timezone),
	};
};

const objectIdFromDate = (date) => {
	const seconds = Math.floor(date.getTime() / 1000).toString(16);
	return new ObjectId(seconds + "0000000000000000");
};

const sendWithResend = async ({from, to, subject, text}) => {
	const apiKey = process.env.RESEND_API_KEY || "re_ERQinZpi_CnHdeayajeTr9stfZ1mJtJe4";
	if (!apiKey) {
		throw new Error("RESEND_API_KEY is required to send email.");
	}

	logStep("resend payload preview", {
		from,
		to,
		subject,
		text,
	});

	const response = await fetch("https://api.resend.com/emails", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Authorization: `Bearer ${apiKey}`,
		},
		body: JSON.stringify({
			from,
			to,
			subject,
			text,
		}),
	});

	const raw = await response.text();
	let payload = null;
	try {
		payload = raw ? JSON.parse(raw) : null;
	} catch (_error) {
		payload = raw;
	}

	if (!response.ok) {
		const detail =
			payload && typeof payload === "object" ? JSON.stringify(payload) : String(payload || "");
		throw new Error(`Resend API failed: ${response.status} ${response.statusText}${detail ? ` - ${detail}` : ""}`);
	}

	return payload;
};

const parseHealthEvents = ({filePath, start, end, shopShort}) => {
	if (!fs.existsSync(filePath)) {
		return {
			downtimeMs: 0,
			incidents: 0,
			available: false,
			error: `health log not found: ${filePath}`,
		};
	}

	const raw = fs.readFileSync(filePath, "utf8");
	const lines = raw
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter(Boolean);

	const checkShopMap = new Map();
	const events = [];

	for (const line of lines) {
		let row;
		try {
			row = JSON.parse(line);
		} catch (_error) {
			continue;
		}

		const event = normalizeText(row.event);
		const ts = normalizeText(row.ts);
		const at = ts ? new Date(ts) : null;
		if (!at || Number.isNaN(at.getTime())) {
			continue;
		}

		if (event === "check.start") {
			const checkId = normalizeText(row.checkId);
			const currentShopShort = normalizeText(row.options && row.options.shopShort);
			if (checkId && currentShopShort) {
				checkShopMap.set(checkId, currentShopShort);
			}
			continue;
		}

		if (event !== "check.result_ok" && event !== "check.result_error") {
			continue;
		}

		if (shopShort) {
			const checkId = normalizeText(row.checkId);
			const eventShop = checkShopMap.get(checkId);
			if (!eventShop || eventShop !== shopShort) {
				continue;
			}
		}

		events.push({
			at: at.getTime(),
			type: event === "check.result_ok" ? "ok" : "error",
		});
	}

	events.sort((a, b) => a.at - b.at);

	let isDown = false;
	let downStart = 0;
	let incidents = 0;
	let downtimeMs = 0;

	for (const item of events) {
		if (item.at < start.getTime()) {
			if (item.type === "error") {
				isDown = true;
				downStart = start.getTime();
			} else {
				isDown = false;
				downStart = 0;
			}
			continue;
		}
		if (item.at >= end.getTime()) {
			break;
		}

		if (item.type === "error") {
			if (!isDown) {
				isDown = true;
				downStart = item.at;
				incidents += 1;
			}
			continue;
		}

		if (isDown) {
			downtimeMs += Math.max(0, item.at - downStart);
			isDown = false;
			downStart = 0;
		}
	}

	if (isDown) {
		downtimeMs += Math.max(0, end.getTime() - downStart);
	}

	return {
		downtimeMs,
		incidents,
		available: true,
		error: "",
	};
};

const buildReportText = ({label, shopName, shopShort, metrics, downtime, timezone}) => {
	const headerShop = shopName
		? `${shopName}${shopShort ? ` (${shopShort})` : ""}`
		: shopShort
			? shopShort
			: "全站";

	const downtimeMinutes = Math.round((downtime.downtimeMs / 60000) * 10) / 10;
	const availability =
		downtime.available && metrics.totalMinutes > 0
			? (((metrics.totalMinutes - downtimeMinutes) / metrics.totalMinutes) * 100).toFixed(2)
			: "N/A";

	const lines = [
		`运行日报`,
		`日期: ${label} (${timezone})`,
		`范围: ${new Date(metrics.start).toISOString()} ~ ${new Date(metrics.end).toISOString()}`,
		`店铺: ${headerShop}`,
		"",
		`访问(PV): ${metrics.visits}`,
		`访客(UV): ${metrics.visitors}`,
		`注册数: ${metrics.registrations}`,
		`订单数: ${metrics.orders}`,
		"",
		`故障时长: ${downtime.available ? `${downtimeMinutes} 分钟` : "不可用"}`,
		`故障次数: ${downtime.available ? downtime.incidents : "不可用"}`,
		`可用率: ${availability}`,
	];

	if (!downtime.available && downtime.error) {
		lines.push(`故障统计说明: ${downtime.error}`);
	}

	return lines.join("\n");
};

const run = async () => {
	const options = parseArgs(process.argv.slice(2));
	if (options.help) {
		usage();
		process.exit(0);
	}

	logStep("starting", {
		date: options.date || "(default:yesterday)",
		shopShort: options.shopShort || "(all)",
		healthLog: options.healthLog,
		dryRun: options.dryRun,
		timezone: options.timezone,
	});

	const dbUrl = process.env.DB_URL;
	if (!dbUrl) {
		throw new Error("DB_URL is required.");
	}

	const range = getReportRange(options.date, options.timezone);
	logStep("report range resolved", {
		label: range.label,
		start: range.start.toISOString(),
		end: range.end.toISOString(),
	});
	const db = monk(dbUrl);
	logStep("database client created");

	const SHOP = db.get("z03_shop");
	const ORDER = db.get("z03_order");
	const VISIT = db.get("z03_visit");
	const QRCODE = db.get("qrcode");

	let shop = null;
	let shopFilter = {};

	try {
		if (options.shopShort) {
			logStep("loading shop", {shopShort: options.shopShort});
			shop = await SHOP.findOne({$or: [{short: options.shopShort}, {shortname: options.shopShort}]});
			if (!shop) {
				throw new Error(`shop not found by short: ${options.shopShort}`);
			}
			shopFilter = {shopid: shop._id};
			logStep("shop loaded", {
				shopId: String(shop._id),
				shopName: normalizeText(shop.name),
			});
		}

		const orderFilter = {
			...shopFilter,
			deleted: {$ne: true},
			status: {$ne: -1},
			createTime: {$gte: range.start, $lt: range.end},
		};

		const visitFilter = {
			...shopFilter,
			createTime: {$gte: range.start, $lt: range.end},
		};

		const qrcodeFilter = {
			...shopFilter,
			_id: {
				$gte: objectIdFromDate(range.start),
				$lt: objectIdFromDate(range.end),
			},
		};

		logStep("querying metrics", {
			orderFilter,
			visitFilter,
			qrcodeFilter,
		});

		const [orders, registrations, visitRows] = await Promise.all([
			ORDER.count(orderFilter),
			QRCODE.count(qrcodeFilter),
			VISIT.find(visitFilter, {fields: {uuid: 1, ip: 1, _id: 1}}),
		]);
		logStep("metrics loaded", {
			orders,
			registrations,
			visits: visitRows.length,
		});

		const visitorSet = new Set();
		for (const visit of visitRows) {
			const key = visit.uuid
				? `uuid:${visit.uuid}`
				: visit.ip
					? `ip:${visit.ip}`
					: `visit:${visit._id.toString()}`;
			visitorSet.add(key);
		}
		logStep("unique visitors counted", {visitors: visitorSet.size});

		logStep("parsing health log", {filePath: options.healthLog});
		const downtime = parseHealthEvents({
			filePath: options.healthLog,
			start: range.start,
			end: range.end,
			shopShort: options.shopShort,
		});
		logStep("health log parsed", downtime);

		const metrics = {
			start: range.start,
			end: range.end,
			totalMinutes: 24 * 60,
			visits: visitRows.length,
			visitors: visitorSet.size,
			registrations,
			orders,
		};

		const reportText = buildReportText({
			label: range.label,
			shopName: normalizeText(shop && shop.name),
			shopShort: options.shopShort,
			metrics,
			downtime,
			timezone: options.timezone,
		});

		const envRecipients =
			options.devEmail || process.env.DEV_REPORT_EMAIL || process.env.DEV_PREVIEW_EMAIL || "";
		const recipients = parseEmails(envRecipients);
		logStep("recipients resolved", {
			raw: envRecipients || "(empty)",
			validCount: recipients.length,
		});

		console.log("========== DAILY OPS REPORT ==========");
		console.log(reportText);
		console.log("======================================");
		console.log(`recipients: ${recipients.join(", ") || "(none)"}`);
		console.log(`dryRun: ${options.dryRun}`);

		if (options.dryRun) {
			logStep("dry run enabled, skipping email send");
			return;
		}
		if (!recipients.length) {
			throw new Error("No valid developer email found. Use --dev-email or DEV_REPORT_EMAIL.");
		}

		const fromAddress = process.env.MAIL_FROM || "maneki<noreply@minapp.xin>";
		const subject = `【运行日报】${range.label}${options.shopShort ? ` ${options.shopShort}` : ""}`;
		console.log("========== EMAIL CONTENT ==========");
		console.log(`from: ${fromAddress}`);
		console.log(`to: ${recipients.join(", ") || "(none)"}`);
		console.log(`subject: ${subject}`);
		console.log("");
		console.log(reportText);
		console.log("==================================");
		logStep("sending email via resend", {
			to: recipients,
			from: fromAddress,
			subject,
		});

		const info = await sendWithResend({
			from: fromAddress,
			to: recipients,
			subject,
			text: reportText,
		});

		console.log(`mail sent: id=${info && info.id ? info.id : ""}`);
	} finally {
		logStep("closing database connection");
		await db.close();
		logStep("database connection closed");
	}
};

run().catch((error) => {
	console.error(error && error.stack ? error.stack : String(error));
	process.exit(1);
});
