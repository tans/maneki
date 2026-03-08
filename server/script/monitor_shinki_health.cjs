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
const LOCAL_TIMEZONE = "Asia/Shanghai";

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

const createCheckId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const toLocalTime = (timestamp = Date.now()) =>
	new Date(timestamp).toLocaleString("zh-CN", {
		hour12: false,
		timeZone: LOCAL_TIMEZONE,
	});

const safeJson = (value) => {
	try {
		return JSON.stringify(value);
	} catch (error) {
		return JSON.stringify({jsonError: error.message});
	}
};

const logLine = (level, event, meta = {}) => {
	const payload = {
		ts: new Date().toISOString(),
		localTime: toLocalTime(),
		level,
		event,
		...meta,
	};
	const line = safeJson(payload);
	if (level === "ERROR") {
		console.error(line);
		return;
	}
	console.log(line);
};

const extractEmailsWithStats = (value, source) => {
	if (!value) {
		return {
			source,
			rawCount: 0,
			validCount: 0,
			emails: [],
			invalidEntries: [],
		};
	}

	const raw = Array.isArray(value) ? value.join(",") : String(value);
	const chunks = raw
		.replace(/[\n\r]/g, ",")
		.replace(/[；;]/g, ",")
		.split(",")
		.map((item) => item.trim())
		.filter(Boolean);

	const emails = [];
	const invalidEntries = [];
	for (const item of chunks) {
		const match = item.match(/<([^>]+)>/);
		const rawEmail = match ? match[1] : item;
		const email = normalizeEmail(rawEmail);
		if (isValidEmail(email)) {
			emails.push(email);
		} else {
			invalidEntries.push(item);
		}
	}

	return {
		source,
		rawCount: chunks.length,
		validCount: emails.length,
		emails: Array.from(new Set(emails)),
		invalidEntries,
	};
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
		logLine("ERROR", "args.unknown", {arg});
		options.help = true;
		return options;
	}

	return options;
};

const readState = (stateFile, checkId) => {
	try {
		if (!fs.existsSync(stateFile)) {
			logLine("INFO", "state.missing", {checkId, stateFile});
			return {};
		}
		const raw = fs.readFileSync(stateFile, "utf8");
		const state = JSON.parse(raw || "{}");
		logLine("INFO", "state.loaded", {
			checkId,
			stateFile,
			state,
		});
		return state;
	} catch (error) {
		logLine("ERROR", "state.load_failed", {
			checkId,
			stateFile,
			error: error.message,
		});
		return {};
	}
};

const writeState = (stateFile, state, checkId) => {
	try {
		fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
		logLine("INFO", "state.saved", {
			checkId,
			stateFile,
			state,
		});
	} catch (error) {
		logLine("ERROR", "state.save_failed", {
			checkId,
			stateFile,
			error: error.message,
		});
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

	logLine("INFO", "smtp.config", {
		host: smtpHost,
		port: smtpPort,
		secure: smtpSecure,
		user: smtpUser,
	});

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

const checkUrlHealth = async ({url, timeoutMs, checkId}) => {
	const beginAt = Date.now();
	logLine("INFO", "http.check_start", {
		checkId,
		url,
		timeoutMs,
	});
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
		const preview = bodyText.replace(/\s+/g, " ").slice(0, 120);
		const contentType = normalizeWhitespace(resp.headers && resp.headers["content-type"]);
		const finalUrl =
			normalizeWhitespace(resp.request && resp.request.res && resp.request.res.responseUrl) ||
			url;

		const meta = {
			checkId,
			status,
			durationMs,
			contentType,
			bodyLength: bodyText.length,
			bodyPreview: preview,
			finalUrl,
		};

		if (status >= 400) {
			logLine("WARN", "http.check_failed_status", meta);
			return {
				ok: false,
				reason: `HTTP ${status}`,
				status,
				durationMs,
				contentType,
				bodyLength: bodyText.length,
				finalUrl,
			};
		}
		if (!bodyText.trim()) {
			logLine("WARN", "http.check_failed_empty_body", meta);
			return {
				ok: false,
				reason: "Empty response body",
				status,
				durationMs,
				contentType,
				bodyLength: bodyText.length,
				finalUrl,
			};
		}

		logLine("INFO", "http.check_ok", meta);
		return {
			ok: true,
			reason: "",
			status,
			durationMs,
			contentType,
			bodyLength: bodyText.length,
			finalUrl,
		};
	} catch (error) {
		const durationMs = Date.now() - beginAt;
		logLine("ERROR", "http.check_exception", {
			checkId,
			url,
			durationMs,
			error: error.message,
			code: error.code,
			name: error.name,
			stack: error.stack ? String(error.stack).split("\n").slice(0, 4).join(" | ") : "",
		});
		return {
			ok: false,
			reason: error && error.message ? error.message : String(error),
			status: 0,
			durationMs,
			contentType: "",
			bodyLength: 0,
			finalUrl: url,
		};
	}
};

const buildAlertDecision = (state, now, reason, cooldownMinutes) => {
	const cooldownMs = cooldownMinutes * 60 * 1000;
	const lastAlertAt = state.lastAlertAt ? Number(state.lastAlertAt) : 0;
	const elapsedMs = lastAlertAt ? now - lastAlertAt : null;

	if (!lastAlertAt) {
		return {
			shouldAlert: true,
			decision: "first_alert",
			cooldownMs,
			lastAlertAt,
			elapsedMs,
		};
	}

	if (state.lastReason && state.lastReason !== reason) {
		return {
			shouldAlert: true,
			decision: "reason_changed",
			cooldownMs,
			lastAlertAt,
			elapsedMs,
		};
	}

	if (elapsedMs >= cooldownMs) {
		return {
			shouldAlert: true,
			decision: "cooldown_elapsed",
			cooldownMs,
			lastAlertAt,
			elapsedMs,
		};
	}

	return {
		shouldAlert: false,
		decision: "cooldown_blocked",
		cooldownMs,
		lastAlertAt,
		elapsedMs,
	};
};

const runOnce = async (options) => {
	const checkId = createCheckId();
	const startAt = Date.now();
	logLine("INFO", "check.start", {
		checkId,
		options: {
			send: options.send,
			url: options.url,
			shopShort: options.shopShort,
			timeoutMs: options.timeoutMs,
			cooldownMinutes: options.cooldownMinutes,
			stateFile: options.stateFile,
		},
	});

	const dbUrl = process.env.DB_URL;
	if (!dbUrl) {
		throw new Error("DB_URL is required.");
	}

	const db = monk(dbUrl);
	const SHOP = db.get("z03_shop");
	const now = Date.now();

	try {
		logLine("INFO", "db.connect_ok", {checkId});

		const shop = await SHOP.findOne({
			$or: [{short: options.shopShort}, {shortname: options.shopShort}],
		});
		if (!shop) {
			logLine("WARN", "shop.not_found", {
				checkId,
				shopShort: options.shopShort,
			});
		}

		const shopName = normalizeWhitespace(shop && shop.name) || options.shopShort;
		const fromMail = extractEmailsWithStats(shop && shop.mail, "shop.mail");
		const fromEmail = extractEmailsWithStats(shop && shop.email, "shop.email");
		const recipients = Array.from(
			new Set([...fromMail.emails, ...fromEmail.emails, DEV_PREVIEW_EMAIL]),
		);

		logLine("INFO", "recipients.resolved", {
			checkId,
			shopName,
			sources: [
				{
					source: fromMail.source,
					rawCount: fromMail.rawCount,
					validCount: fromMail.validCount,
					invalidEntries: fromMail.invalidEntries,
				},
				{
					source: fromEmail.source,
					rawCount: fromEmail.rawCount,
					validCount: fromEmail.validCount,
					invalidEntries: fromEmail.invalidEntries,
				},
			],
			recipientCount: recipients.length,
			recipients,
		});

		const result = await checkUrlHealth({
			url: options.url,
			timeoutMs: options.timeoutMs,
			checkId,
		});

		const state = readState(options.stateFile, checkId);

		if (result.ok) {
			logLine("INFO", "check.result_ok", {
				checkId,
				url: options.url,
				status: result.status,
				durationMs: result.durationMs,
			});
			writeState(
				options.stateFile,
				{
					lastStatus: "ok",
					lastCheckAt: now,
					lastReason: "",
					lastAlertAt: state.lastAlertAt || 0,
					lastCheckId: checkId,
				},
				checkId,
			);
			return;
		}

		logLine("WARN", "check.result_error", {
			checkId,
			url: options.url,
			reason: result.reason,
			status: result.status,
			durationMs: result.durationMs,
			contentType: result.contentType,
			bodyLength: result.bodyLength,
			finalUrl: result.finalUrl,
		});

		const decision = buildAlertDecision(
			state,
			now,
			result.reason,
			options.cooldownMinutes,
		);
		logLine("INFO", "alert.decision", {
			checkId,
			decision,
		});

		if (!decision.shouldAlert) {
			logLine("INFO", "alert.skipped_cooldown", {
				checkId,
				cooldownMinutes: options.cooldownMinutes,
			});
			writeState(
				options.stateFile,
				{
					lastStatus: "error",
					lastCheckAt: now,
					lastReason: result.reason,
					lastAlertAt: state.lastAlertAt || 0,
					lastCheckId: checkId,
				},
				checkId,
			);
			return;
		}

		if (!options.send) {
			logLine("INFO", "alert.dry_run", {
				checkId,
				reason: result.reason,
				recipients,
			});
			writeState(
				options.stateFile,
				{
					lastStatus: "error",
					lastCheckAt: now,
					lastReason: result.reason,
					lastAlertAt: state.lastAlertAt || 0,
					lastCheckId: checkId,
				},
				checkId,
			);
			return;
		}

		if (!recipients.length) {
			logLine("ERROR", "alert.no_recipients", {
				checkId,
				reason: result.reason,
			});
			writeState(
				options.stateFile,
				{
					lastStatus: "error",
					lastCheckAt: now,
					lastReason: result.reason,
					lastAlertAt: state.lastAlertAt || 0,
					lastCheckId: checkId,
				},
				checkId,
			);
			return;
		}

		const transporter = buildTransporter();
		const fromAddress =
			process.env.MAIL_FROM ||
			`"Maneki Monitor" <${process.env.SMTP_USER || "support@maneki.cc"}>`;
		const subject = `【告警】${shopName} (${options.shopShort}) 访问异常`;
		const text = `检测时间: ${toLocalTime(now)}
检测地址: ${options.url}
店铺: ${shopName} (${options.shopShort})
异常原因: ${result.reason}
HTTP状态: ${result.status}
响应耗时: ${result.durationMs}ms

通知对象:\n${recipients.join("\n")}`;

		logLine("INFO", "alert.sending", {
			checkId,
			from: fromAddress,
			subject,
			recipientCount: recipients.length,
			recipients,
		});

		const info = await transporter.sendMail({
			from: fromAddress,
			to: recipients.join(", "),
			subject,
			text,
			html: text.replace(/\n/g, "<br>"),
		});

		logLine("INFO", "alert.sent", {
			checkId,
			messageId: info && info.messageId,
			accepted: info && info.accepted,
			rejected: info && info.rejected,
			response: info && info.response,
		});

		writeState(
			options.stateFile,
			{
				lastStatus: "error",
				lastCheckAt: now,
				lastReason: result.reason,
				lastAlertAt: now,
				lastCheckId: checkId,
			},
			checkId,
		);
	} finally {
		await db.close();
		logLine("INFO", "db.closed", {checkId});
		logLine("INFO", "check.end", {
			checkId,
			totalDurationMs: Date.now() - startAt,
		});
	}
};

const run = async () => {
	const options = parseArgs(process.argv.slice(2));
	if (options.help) {
		usage();
		process.exit(0);
	}

	logLine("INFO", "monitor.start", {
		options: {
			send: options.send,
			intervalMinutes: options.intervalMinutes,
			url: options.url,
			shopShort: options.shopShort,
			timeoutMs: options.timeoutMs,
			cooldownMinutes: options.cooldownMinutes,
			stateFile: options.stateFile,
		},
	});

	if (options.intervalMinutes <= 0) {
		await runOnce(options);
		return;
	}

	const intervalMs = options.intervalMinutes * 60 * 1000;
	let running = false;
	let tickNo = 0;

	const tick = async () => {
		tickNo++;
		if (running) {
			logLine("WARN", "tick.skipped_busy", {tickNo});
			return;
		}
		running = true;
		logLine("INFO", "tick.start", {tickNo});
		try {
			await runOnce(options);
		} catch (error) {
			logLine("ERROR", "tick.failed", {
				tickNo,
				error: error.message,
				stack: error.stack
					? String(error.stack).split("\n").slice(0, 4).join(" | ")
					: "",
			});
		} finally {
			running = false;
			logLine("INFO", "tick.end", {tickNo});
		}
	};

	await tick();
	logLine("INFO", "monitor.interval_set", {
		intervalMinutes: options.intervalMinutes,
		intervalMs,
	});
	setInterval(tick, intervalMs);
};

run().catch((error) => {
	logLine("ERROR", "monitor.fatal", {
		error: error.message,
		stack: error.stack ? String(error.stack).split("\n").slice(0, 6).join(" | ") : "",
	});
	process.exit(1);
});
