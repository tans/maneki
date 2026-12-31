const fs = require("node:fs");
const path = require("node:path");

const logName = path.join(__dirname, "monitor_shinki_health.log");
const probeShop = "shinki";
const maxGap = 8 * 60000;

function healthFacts(file, range) {
	const empty = {available: false, checks: 0, failed: 0, explanation: "无采集日志或日志无法读取"};
	let raw;
	try {
		raw = fs.readFileSync(file, "utf8");
	} catch {
		return empty;
	}
	const start = +range.start;
	const end = +range.end;
	const samples = new Map();
	for (const line of raw.split("\n")) {
		if (!line) continue;
		let row;
		try {
			row = JSON.parse(line);
		} catch {
			continue;
		}
		const at = Date.parse(row?.ts);
		if (row?.shop === probeShop && typeof row.ok === "boolean" && Number.isFinite(at) &&
			at >= start - maxGap && at <= end + maxGap) samples.set(at, row.ok);
	}
	const sorted = [...samples].sort(([a], [b]) => a - b);
	const day = sorted.filter(([at]) => at >= start && at < end);
	const checks = day.length;
	const failed = day.filter(([, ok]) => !ok).length;
	if (!checks) return {...empty, explanation: "统计日无探测结果"};
	// Require coverage on both edges and reject gaps before reporting a full-day estimate.
	const covered = sorted.filter(([at]) => at < end);
	const prior = covered.findLastIndex(([at]) => at <= start);
	if (prior < 0 || end - covered.at(-1)[0] > maxGap ||
		covered.slice(prior + 1).some(([at], index) => at - covered[prior + index][0] > maxGap)) {
		return {available: false, checks, failed, explanation: "探测仅部分覆盖统计日"};
	}
	let startAt = start;
	let down = !covered[prior][1];
	let incidents = down ? 1 : 0;
	let duration = 0;
	for (const [at, ok] of covered.slice(prior + 1)) {
		if (down) duration += at - startAt;
		if (!ok && !down) incidents += 1;
		down = !ok;
		startAt = at;
	}
	if (down) duration += end - startAt;
	return {available: true, checks, failed, incidents, duration, availability: 100 * (1 - duration / (end - start))};
}

module.exports = {healthFacts, logName, probeShop};
