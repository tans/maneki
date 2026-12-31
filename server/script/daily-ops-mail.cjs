const fs = require("node:fs");
const path = require("node:path");
const {randomUUID} = require("node:crypto");

const deliveryWindow = 86400000;

function readJson(file) {
	try {
		return JSON.parse(fs.readFileSync(file, "utf8"));
	} catch (error) {
		if (error.code === "ENOENT") return null;
		throw error;
	}
}

function installOnce(file, data) {
	const temp = `${file}.${randomUUID()}.tmp`;
	try {
		fs.writeFileSync(temp, JSON.stringify(data), {flag: "wx", mode: 0o600, flush: true});
		try {
			fs.linkSync(temp, file);
			return true;
		} catch (error) {
			if (error.code === "EEXIST") return false;
			throw error;
		}
	} finally {
		fs.rmSync(temp, {force: true});
	}
}

function openOutbox(root, range, now = Date.now, key = `maneki-daily-ops/${range.day}`) {
	const dir = path.join(root, range.day);
	fs.mkdirSync(dir, {recursive: true, mode: 0o700});
	const payloadFile = path.join(dir, "payload.json");
	const sentFile = path.join(dir, "sent.json");
	const claimFile = path.join(dir, "analysis.json");
	const attemptFile = path.join(dir, "attempt.json");
	return {
		key,
		sent: () => readJson(sentFile),
		readPayload: () => readJson(payloadFile),
		savePayload(payload) {
			installOnce(payloadFile, payload);
			return readJson(payloadFile);
		},
		claimAnalysis() {
			const claimed = installOnce(claimFile, {at: now()});
			const current = readJson(claimFile);
			return {
				claimed,
				pending: !claimed && now() - current.at < 45000,
			};
		},
		startAttempt() {
			installOnce(attemptFile, {at: now()});
			if (now() - readJson(attemptFile).at >= deliveryWindow - 60000) {
				throw new Error("邮件投递重试窗口已结束，需确认上次投递结果");
			}
		},
		markSent(id) {
			installOnce(sentFile, {id, at: now()});
		},
	};
}

async function deliver({outbox, payload, apiKey, fetchMail = fetch}) {
	if (outbox.sent()) return "already-sent";
	outbox.startAttempt();
	const response = await fetchMail("https://api.resend.com/emails", {
		method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
		headers: {
			"Content-Type": "application/json", Authorization: "Bearer " + apiKey,
			"Idempotency-Key": outbox.key,
		},
		body: JSON.stringify(payload),
	});
	if (!response.ok) throw new Error(`日报投递未确认（HTTP ${response.status}）`);
	const result = await response.json();
	if (typeof result?.id !== "string" || !result.id) throw new Error("日报投递回执缺少邮件 ID");
	outbox.markSent(result.id);
	return "sent";
}

module.exports = {deliver, installOnce, openOutbox, readJson};
