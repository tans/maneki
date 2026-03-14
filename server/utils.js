const crypto = require("crypto");
// const monk=require("monk");
const SALT = "daapsin";
const axios = require("axios");
const nodemailer = require("nodemailer");

const normalizeRecipientField = (value) => {
	if (!value) {
		return "";
	}
	const list = Array.isArray(value) ? value : [value];
	const normalized = list
		.map((part) => String(part || ""))
		.map((part) => part.replace(/[\n\r]/g, ","))
		.map((part) => part.replace(/[；;]/g, ","))
		.join(",");

	// Keep "Name <mail@x.com>" format, only split by separators.
	const recipients = normalized
		.split(",")
		.map((i) => i.trim())
		.filter(Boolean)
		.filter((i) => {
			const match = i.match(/<([^>]+)>/);
			const email = match ? match[1].trim() : i;
			return /.+@.+\..+/.test(email);
		});

	return recipients.join(", ");
};

const splitRecipients = (value) => {
	if (!value) {
		return [];
	}
	return value
		.split(",")
		.map((i) => i.trim())
		.filter(Boolean);
};

const buildSmtpTransport = () => {
	const port = Number(process.env.SMTP_PORT || 465);
	const secure =
		process.env.SMTP_SECURE === undefined
			? port === 465
			: String(process.env.SMTP_SECURE).toLowerCase() === "true";
	return nodemailer.createTransport({
		host: process.env.SMTP_HOST || "smtp.zoho.com",
		port,
		secure,
		auth: {
			user: process.env.SMTP_USER || "support@maneki.cc",
			pass: process.env.SMTP_PASS || "m59P9MB92fZW",
		},
	});
};

module.exports = {
	toHalfWidth: (str) => {
		if (!str) return str;
		return str.replace(/[\uFF01-\uFF5E]/g, (s) => {
			return String.fromCharCode(s.charCodeAt(0) - 0xfee0);
		});
	},
	toFullWidth: (str) => {
		if (!str) return str;
		return str.replace(/[\u0021-\u007E]/g, (s) => {
			return String.fromCharCode(s.charCodeAt(0) + 0xfee0);
		});
	},
	hash: (pwd) => {
		const hmac = crypto.createHmac("sha256", SALT);
		hmac.update(pwd);
		return hmac.digest("hex");
	},
	objectIdWithTimestamp: function (timestamp) {
		// Convert string date to Date object (otherwise assume timestamp is a date)
		if (typeof timestamp == "string") {
			timestamp = new Date(timestamp);
		}

		// Convert date object to hex seconds since Unix epoch
		var hexSeconds = Math.floor(timestamp / 1000).toString(16);

		// Create an ObjectId with that hex timestamp
		var constructedObjectId = monk.id(hexSeconds + "0000000000000000");

		return constructedObjectId;
	},
	sendOrderEmail: async function () {},
	sendMail: async function (options) {
		if (!options || typeof options !== "object") {
			return;
		}
		options.to = normalizeRecipientField(options.to);
		options.cc = normalizeRecipientField(options.cc);
		options.bcc = normalizeRecipientField(options.bcc);
		if (!options.to && !options.cc && !options.bcc) {
			console.warn("sendMail skipped: no valid recipients");
			return;
		}
		try {
			const apiKey = (process.env.RESEND_API_KEY || "").trim();
			if (apiKey) {
				const payload = {
					from:
						options.from ||
						process.env.RESEND_FROM ||
						"Maneki <support@maneki.cc>",
					to: splitRecipients(options.to),
					cc: splitRecipients(options.cc),
					bcc: splitRecipients(options.bcc),
					subject: options.subject || "(no subject)",
					text: options.text || "",
					html: options.html || "",
				};
				if (options.replyTo) {
					payload.reply_to = options.replyTo;
				}
				const response = await axios({
					url: "https://api.resend.com/emails",
					method: "POST",
					headers: {
						Authorization: `Bearer ${apiKey}`,
						"Content-Type": "application/json",
					},
					data: payload,
					validateStatus: () => true,
					timeout: 15000,
				});
				if (response.status < 200 || response.status >= 300) {
					console.error("sendMail failed:", response.status, response.data);
					return null;
				}
				return response.data;
			}
			console.warn(
				"sendMail fallback: RESEND_API_KEY not configured, using SMTP transport",
			);
			const transporter = buildSmtpTransport();
			return await transporter.sendMail(options);
		} catch (error) {
			console.error(error);
			return null;
		}
	},
};
