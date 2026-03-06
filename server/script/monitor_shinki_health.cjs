#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const monk = require("monk");
const axios = require("axios");
const nodemailer = require("nodemailer");

require("dotenv").config({path: path.resolve(__dirname, "../../.env"), quiet: true});
require("dotenv").config({path: path.resolve(__dirname, "../.env"), quiet: true});

const DEV_PREVIEW_EMAIL = "369600584@qq.com";
const DEFAULT_URL = "https://maneki.cc/shinki";
const DEFAULT_SHOP_SHORT = "shinki";
const DEFAULT_TIMEOUT_MS = 12000;
const DEFAULT_COOLDOWN_MINUTES = 60;
const DEFAULT_STATE_FILE = path.resolve(__dirname, ".monitor_shinki_health_state.json");

const usage = () => {
	console.log("Usage:");
	console.log(
		"  bun server/script/monitor_shinki_health.cjs [--send] [--interval-minutes 5] [--url https://maneki.cc/shinki] [--shop-short shinki] [--cooldown-minutes 60]",
	);
	console.log("");
	console.log("Examples:");
	console.log("  bun server/script/monitor_shinki_health.cjs --send");
	console.log(
		"  bun server/script/monitor_shinki_health.cjs --send --interval-minutes 5",
	);
	console.log(
		"  bun server/script/monitor_shinki_health.cjs --send --interval-minutes 5 --cooldown-minutes 30",
	);
	console.log("");
	console.log("Notes:");
	console.log(
		`  - Alert recipients include shop.mail/shop.email and developer email ${DEV_PREVIEW_EMAIL}.`,
	);
	console.log("  - Default is dry-run (only log). Add --send to send alert emails.");
};

const normalizeWhitespace = (value) =>
	String(value || "")
		.replace(/\u3000/g, " ")
		.trim();

const normalizeEmail = (email) => normalizeWhitespace(email).toLowerCase();

const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

const extractEmails = (value) => {
	if (!value) {
		return [];
	}
	const source = Array.isArray(value) ? value.join(",") : String(value);
	const chunks = source
		.replace(/[\n\r]/g, ",")
		.replace(/[；;]/g, ",")
		.split(",")
		.map((item) => item.trim())
		.filter(Boolean);

	const emails = [];
	for (const item of chunks) {
		const match = item.match(/<([^>]+)>/);
		const raw = match ? match[1] : item;
		const email = normalizeEmail(raw);
		if (isValidEmail(email)) {
			emails.push(email);
		}
	}
	return Array.from(new Set(emails));
};

const parseNumberArg = (raw, fallback) => {
	const value = Number(raw);
	return Number.isFinite(value) && value >= 0 ? value : fallback;
};

const parseArgs = (argv) => {
	const options = {
		send: false,
		intervalMinutes: 0,
		url: DEFAULT_URL,
		shopShort: DEFAULT_SHOP_SHORT,
		timeoutMs: DEFAULT_TIMEOUT_MS,
		cooldownMinutes: DEFAULT_COOLDOWN_MINUTES,
		stateFile: DEFAULT_STATE_FILE,
	};

	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === "-h" || arg === "--help") {
			options.help = true;
			continue;
		}
		if (arg === "--send") {
			options.send = true;
			continue;
		}
		if (arg === "--interval-minutes") {
			options.intervalMinutes = parseNumberArg(argv[++i], 0);
			continue;
		}
		if (arg === "--url") {
			options.url = argv[++i] || DEFAULT_URL;
			continue;
		}
		if (arg === "--shop-short") {
			options.shopShort = (argv[++i] || DEFAULT_SHOP_SHORT).trim();
			continue;
		}
		if (arg === "--timeout-ms") {
			options.timeoutMs = parseNumberArg(argv[++i], DEFAULT_TIMEOUT_MS);
			continue;
		}
		if (arg === "--cooldown-minutes") {
			options.cooldownMinutes = parseNumberArg(
				argv[++i],
				DEFAULT_COOLDOWN_MINUTES,
			);
			continue;
		}
		if (arg === "--state-file") {
			const raw = argv[++i] || "";
			options.stateFile = raw
				? path.resolve(process.cwd(), raw)
				: DEFAULT_STATE_FILE;
			continue;
		}
		console.error(`Unknown argument: ${arg}`);
		options.help = true;
		return options;
	}

	return options;
};

const readState = (stateFile) => {
	try {
		if (!fs.existsSync(stateFile)) {
			return {};
		}
		const raw = fs.readFileSync(stateFile, "utf8");
		return JSON.parse(raw || "{}");
	} catch (error) {
		console.error("Failed to read state file:", error.message);
		return {};
	}
};

const writeState = (stateFile, state) => {
	try {
		fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
	} catch (error) {
		console.error("Failed to write state file:", error.message);
	}
};

const buildTransporter = () => {
	const smtpHost = process.env.SMTP_HOST || "smtp.zoho.com";
	const smtpPort = Number(process.env.SMTP_PORT || 465);
	const smtpSecure =
		process.env.SMTP_SECURE === undefined
			? smtpPort === 465
			: String(process.env.SMTP_SECURE).toLowerCase() === "true";
	const smtpUser = process.env.SMTP_USER || "support@maneki.cc";
	const smtpPass = process.env.SMTP_PASS || "m59P9MB92fZW";

	return nodemailer.createTransport({
		host: smtpHost,
		port: smtpPort,
		secure: smtpSecure,
		auth: {
			user: smtpUser,
			pass: smtpPass,
		},
	});
};

const checkUrlHealth = async ({url, timeoutMs}) => {
	const beginAt = Date.now();
	try {
		const resp = await axios.get(url, {
			timeout: timeoutMs,
			maxRedirects: 5,
			validateStatus: () => true,
			headers: {
				"User-Agent": "maneki-health-monitor/1.0",
			},
		});

		const durationMs = Date.now() - beginAt;
		const status = Number(resp.status || 0);
		const body =
			typeof resp.data === "string"
				? resp.data
				: JSON.stringify(resp.data || {});
		const bodyText = String(body || "");

		if (status >= 400) {
			return {
				ok: false,
				reason: `HTTP ${status}`,
				status,
				durationMs,
			};
		}
		if (!bodyText.trim()) {
			return {
				ok: false,
				reason: "Empty response body",
				status,
				durationMs,
			};
		}

		return {
			ok: true,
			reason: "",
			status,
			durationMs,
		};
	} catch (error) {
		return {
			ok: false,
			reason: error && error.message ? error.message : String(error),
			status: 0,
			durationMs: Date.now() - beginAt,
		};
	}
};

const shouldAlertNow = (state, now, reason, cooldownMinutes) => {
	const last = state.lastAlertAt ? Number(state.lastAlertAt) : 0;
	const cooldownMs = cooldownMinutes * 60 * 1000;
	if (!last) {
		return true;
	}
	if (state.lastReason && state.lastReason !== reason) {
		return true;
	}
	return now - last >= cooldownMs;
};

const runOnce = async (options) => {
	const dbUrl = process.env.DB_URL;
	if (!dbUrl) {
		throw new Error("DB_URL is required.");
	}

	const db = monk(dbUrl);
	const SHOP = db.get("z03_shop");
	const now = Date.now();

	try {
		const shop = await SHOP.findOne({
			$or: [{short: options.shopShort}, {shortname: options.shopShort}],
		});

		const shopName = normalizeWhitespace(shop && shop.name) || options.shopShort;
		const shopEmails = Array.from(
			new Set([
				...extractEmails(shop && shop.mail),
				...extractEmails(shop && shop.email),
			]),
		);
		const recipients = Array.from(new Set([...shopEmails, DEV_PREVIEW_EMAIL]));

		const result = await checkUrlHealth({
			url: options.url,
			timeoutMs: options.timeoutMs,
		});

		const state = readState(options.stateFile);
		const nowText = new Date(now).toLocaleString("zh-CN", {
			hour12: false,
			timeZone: "Asia/Shanghai",
		});

		if (result.ok) {
			console.log(
				`[${nowText}] OK ${options.url} status=${result.status} duration=${result.durationMs}ms`,
			);
			writeState(options.stateFile, {
				lastStatus: "ok",
				lastCheckAt: now,
				lastReason: "",
				lastAlertAt: state.lastAlertAt || 0,
			});
			return;
		}

		console.error(
			`[${nowText}] ALERT ${options.url} reason=${result.reason} status=${result.status} duration=${result.durationMs}ms`,
		);
		console.error(
			`Notify recipients: ${recipients.length ? recipients.join(", ") : "(none)"}`,
		);

		const doAlert = shouldAlertNow(
			state,
			now,
			result.reason,
			options.cooldownMinutes,
		);
		if (!doAlert) {
			console.log(
				`Skip email alert due to cooldown (${options.cooldownMinutes} minutes).`,
			);
			writeState(options.stateFile, {
				lastStatus: "error",
				lastCheckAt: now,
				lastReason: result.reason,
				lastAlertAt: state.lastAlertAt || 0,
			});
			return;
		}

		if (!options.send) {
			console.log("Dry-run mode, email not sent. Add --send to send alerts.");
			writeState(options.stateFile, {
				lastStatus: "error",
				lastCheckAt: now,
				lastReason: result.reason,
				lastAlertAt: now,
			});
			return;
		}

		if (!recipients.length) {
			console.error("No valid recipients found, skip sending.");
			writeState(options.stateFile, {
				lastStatus: "error",
				lastCheckAt: now,
				lastReason: result.reason,
				lastAlertAt: now,
			});
			return;
		}

		const transporter = buildTransporter();
		const fromAddress =
			process.env.MAIL_FROM ||
			`"Maneki Monitor" <${process.env.SMTP_USER || "support@maneki.cc"}>`;
		const subject = `【告警】${shopName} (${options.shopShort}) 访问异常`;
		const text = `检测时间: ${nowText}
检测地址: ${options.url}
店铺: ${shopName} (${options.shopShort})
异常原因: ${result.reason}
HTTP状态: ${result.status}
响应耗时: ${result.durationMs}ms

通知对象:
${recipients.join("\n")}`;

		await transporter.sendMail({
			from: fromAddress,
			to: recipients.join(", "),
			subject,
			text,
			html: text.replace(/\n/g, "<br>"),
		});

		console.log("Alert email sent.");
		writeState(options.stateFile, {
			lastStatus: "error",
			lastCheckAt: now,
			lastReason: result.reason,
			lastAlertAt: now,
		});
	} finally {
		await db.close();
	}
};

const run = async () => {
	const options = parseArgs(process.argv.slice(2));
	if (options.help) {
		usage();
		process.exit(0);
	}

	if (options.intervalMinutes <= 0) {
		await runOnce(options);
		return;
	}

	const intervalMs = options.intervalMinutes * 60 * 1000;
	console.log(
		`Start monitor: every ${options.intervalMinutes} minute(s), target=${options.url}, send=${options.send}`,
	);

	let running = false;
	const tick = async () => {
		if (running) {
			console.log("Previous check still running, skip this round.");
			return;
		}
		running = true;
		try {
			await runOnce(options);
		} catch (error) {
			console.error("Monitor check failed:", error.message);
		} finally {
			running = false;
		}
	};

	await tick();
	setInterval(tick, intervalMs);
};

run().catch((error) => {
	console.error(error);
	process.exit(1);
});
