#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const monk = require("monk");
const nodemailer = require("nodemailer");

require("dotenv").config({path: path.resolve(__dirname, "../../.env"), quiet: true});
require("dotenv").config({path: path.resolve(__dirname, "../.env"), quiet: true});

const DEFAULT_SUBJECT = "【{{shopName}}】受注システム不具合のお詫びと復旧のお知らせ";
const DEV_PREVIEW_EMAIL = "369600584@qq.com";
const DEFAULT_TEXT = `お客様各位

平素より大変お世話になっております。
{{shopName}}でございます。

この度、弊社の受注システムに不具合が発生し、一時的にご利用いただけない状況となっておりました。
お客様には大変ご不便とご迷惑をお掛けしましたこと、心よりお詫び申し上げます。

現在はシステムの復旧作業が完了し、通常通りご利用いただける状態となっております。

お手数ではございますが、受注システムよりご注文を再度お送りいただけますと幸いです。

今後このようなことがないよう、再発防止に努めてまいります。
何卒よろしくお願い申し上げます。

{{shopName}}`;

const usage = () => {
	console.log("Usage:");
	console.log(
		"  bun server/script/send_apology_to_qrcode_customers.cjs <shopid> [--send] [--test-shop] [--dev-preview] [--subject \"...\"] [--text-file /abs/path.txt] [--html-file /abs/path.html] [--limit 100]",
	);
	console.log("");
	console.log("Examples:");
	console.log(
		"  bun server/script/send_apology_to_qrcode_customers.cjs 60b1e2615c64cd20dc682cae",
	);
	console.log(
		"  bun server/script/send_apology_to_qrcode_customers.cjs 60b1e2615c64cd20dc682cae --send --limit 50",
	);
	console.log(
		"  bun server/script/send_apology_to_qrcode_customers.cjs 60b1e2615c64cd20dc682cae --send --test-shop",
	);
	console.log(
		"  bun server/script/send_apology_to_qrcode_customers.cjs 60b1e2615c64cd20dc682cae --send --dev-preview",
	);
	console.log("");
	console.log("Notes:");
	console.log("  - Default is preview mode. Add --send to actually send emails.");
	console.log(
		"  - Use --test-shop to only send to shop email(s) from shop.mail/shop.email.",
	);
	console.log(
		`  - Use --dev-preview to only send to developer preview email: ${DEV_PREVIEW_EMAIL}.`,
	);
	console.log("  - Templates support {{shopName}} and {{customerName}} placeholders.");
	console.log(
		"  - SMTP envs (optional): SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, MAIL_FROM",
	);
};

const isValidObjectId = (value) => /^[0-9a-fA-F]{24}$/.test(String(value || ""));

const normalizeWhitespace = (value) =>
	String(value || "")
		.replace(/\u3000/g, " ")
		.trim();

const normalizeEmail = (email) => normalizeWhitespace(email).toLowerCase();

const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

const escapeHtml = (text) =>
	String(text || "")
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");

const textToHtml = (text) => escapeHtml(text).replace(/\n/g, "<br>");

const renderTemplate = (template, vars) =>
	String(template || "")
		.replace(/\{\{\s*shopName\s*\}\}/g, vars.shopName || "")
		.replace(/\{\{\s*customerName\s*\}\}/g, vars.customerName || "");

const parseArgs = (argv) => {
	const options = {
		shopid: "",
		send: false,
		testShop: false,
		devPreview: false,
		subject: "",
		textFile: "",
		htmlFile: "",
		limit: 0,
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
		if (arg === "--test-shop") {
			options.testShop = true;
			continue;
		}
		if (arg === "--dev-preview") {
			options.devPreview = true;
			continue;
		}
		if (arg === "--subject") {
			options.subject = argv[++i] || "";
			continue;
		}
		if (arg === "--text-file") {
			options.textFile = argv[++i] || "";
			continue;
		}
		if (arg === "--html-file") {
			options.htmlFile = argv[++i] || "";
			continue;
		}
		if (arg === "--limit") {
			options.limit = Number(argv[++i] || 0);
			continue;
		}
		if (!arg.startsWith("-") && !options.shopid) {
			options.shopid = arg;
			continue;
		}
		console.error(`Unknown argument: ${arg}`);
		options.help = true;
		return options;
	}

	return options;
};

const loadTemplate = (filePath) => {
	if (!filePath) {
		return "";
	}
	const resolved = path.isAbsolute(filePath)
		? filePath
		: path.resolve(process.cwd(), filePath);
	return fs.readFileSync(resolved, "utf8");
};

const extractEmails = (value) => {
	if (!value) {
		return [];
	}
	const source = Array.isArray(value) ? value.join(",") : String(value);
	const chunks = source
		.replace(/[\n\r]/g, ",")
		.replace(/[；;]/g, ",")
		.split(",")
		.map((i) => i.trim())
		.filter(Boolean);

	const found = [];
	for (const item of chunks) {
		const match = item.match(/<([^>]+)>/);
		const raw = match ? match[1] : item;
		const email = normalizeEmail(raw);
		if (isValidEmail(email)) {
			found.push(email);
		}
	}
	return Array.from(new Set(found));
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

const run = async () => {
	const options = parseArgs(process.argv.slice(2));
	if (options.help || !options.shopid) {
		usage();
		process.exit(options.help ? 0 : 1);
	}
	if (!isValidObjectId(options.shopid)) {
		console.error("Invalid shopid, it must be a 24-char hex ObjectId.");
		process.exit(1);
	}
	if (options.limit && (!Number.isFinite(options.limit) || options.limit < 1)) {
		console.error("--limit must be a positive number.");
		process.exit(1);
	}

	const dbUrl = process.env.DB_URL;
	if (!dbUrl) {
		console.error("DB_URL is required.");
		process.exit(1);
	}

	const db = monk(dbUrl);
	const QRCODE = db.get("qrcode");
	const SHOP = db.get("z03_shop");

	try {
		const shopObjectId = monk.id(options.shopid);
		const shop = await SHOP.findOne({_id: shopObjectId});
		if (!shop) {
			console.error(`Shop not found: ${options.shopid}`);
			process.exit(1);
		}

		const customers = await QRCODE.find(
			{shopid: shopObjectId},
			{sort: {qrNo: 1}, fields: {name: 1, email: 1, qrNo: 1}},
		);

		const byEmail = new Map();
		let emptyEmailCount = 0;
		let invalidEmailCount = 0;

		for (const customer of customers) {
			const rawEmail = normalizeWhitespace(customer.email);
			if (!rawEmail) {
				emptyEmailCount++;
				continue;
			}
			const email = normalizeEmail(rawEmail);
			if (!isValidEmail(email)) {
				invalidEmailCount++;
				continue;
			}

			const existed = byEmail.get(email);
			if (existed) {
				existed.qrNos.push(customer.qrNo);
				if (!existed.name && normalizeWhitespace(customer.name)) {
					existed.name = normalizeWhitespace(customer.name);
				}
				continue;
			}

			byEmail.set(email, {
				email,
				name: normalizeWhitespace(customer.name),
				qrNos: [customer.qrNo],
			});
		}

		let recipients = Array.from(byEmail.values());
		if (options.limit) {
			recipients = recipients.slice(0, options.limit);
		}
		if (options.testShop) {
			const shopEmails = Array.from(
				new Set([
					...extractEmails(shop.mail),
					...extractEmails(shop.email),
				]),
			);
			recipients = shopEmails.map((email) => ({
				email,
				name: normalizeWhitespace(shop.name),
				qrNos: [],
			}));
		}
		if (options.devPreview) {
			recipients = [
				{
					email: DEV_PREVIEW_EMAIL,
					name: "Developer Preview",
					qrNos: [],
				},
			];
		}

		const shopName = normalizeWhitespace(shop.name) || "MANEKI";
		const subjectTemplate = options.subject || DEFAULT_SUBJECT;
		const textTemplate = options.textFile
			? loadTemplate(options.textFile)
			: DEFAULT_TEXT;
		const htmlTemplate = options.htmlFile ? loadTemplate(options.htmlFile) : "";

		console.log(
			`Shop: ${shopName} (${options.shopid}) | QRCODE total: ${customers.length}`,
		);
		if (options.testShop) {
			console.log("Mode: TEST SHOP EMAIL ONLY");
		}
		if (options.devPreview) {
			console.log("Mode: DEV PREVIEW EMAIL ONLY");
		}
		console.log(
			`Valid unique recipients: ${recipients.length}, empty email: ${emptyEmailCount}, invalid email: ${invalidEmailCount}`,
		);

		if (!recipients.length) {
			console.log("No recipients found.");
			return;
		}

		console.log("");
		console.log("Recipient preview (first 10):");
		for (const recipient of recipients.slice(0, 10)) {
			console.log(
				`- ${recipient.email} | name: ${recipient.name || "(empty)"} | qrNo: ${(recipient.qrNos || []).join(",")}`,
			);
		}
		if (recipients.length > 10) {
			console.log(`... and ${recipients.length - 10} more`);
		}

		if (!options.send) {
			console.log("");
			console.log("Preview mode only. Add --send to actually send emails.");
			return;
		}

		const transporter = buildTransporter();
		const fromAddress =
			process.env.MAIL_FROM ||
			`"${shopName.replace(/"/g, "")}" <${process.env.SMTP_USER || "support@maneki.cc"}>`;

		let success = 0;
		let failed = 0;
		const failedList = [];

		for (const recipient of recipients) {
			const customerName = recipient.name || "お客様";
			const subject = renderTemplate(subjectTemplate, {shopName, customerName});
			const text = renderTemplate(textTemplate, {shopName, customerName});
			const html = htmlTemplate
				? renderTemplate(htmlTemplate, {shopName, customerName})
				: textToHtml(text);

			try {
				const info = await transporter.sendMail({
					from: fromAddress,
					to: recipient.email,
					subject,
					text,
					html,
				});
				success++;
				console.log(
					`[OK] ${recipient.email} | qrNo: ${(recipient.qrNos || []).join(",")} | messageId: ${info.messageId}`,
				);
			} catch (error) {
				failed++;
				failedList.push({
					email: recipient.email,
					qrNos: recipient.qrNos || [],
					error: error && error.message ? error.message : String(error),
				});
				console.error(
					`[FAIL] ${recipient.email} | qrNo: ${(recipient.qrNos || []).join(",")} | ${error.message}`,
				);
			}
		}

		console.log("");
		console.log(
			`Done. Success: ${success}, Failed: ${failed}, Total attempted: ${recipients.length}`,
		);
		if (failedList.length) {
			console.log("Failed recipients:");
			for (const item of failedList) {
				console.log(
					`- ${item.email} | qrNo: ${item.qrNos.join(",")} | error: ${item.error}`,
				);
			}
		}
	} finally {
		await db.close();
	}
};

run().catch((error) => {
	console.error(error);
	process.exit(1);
});
