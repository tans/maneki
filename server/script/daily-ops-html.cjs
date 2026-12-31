const {refs} = require("./daily-ops-report.cjs");

const entities = {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"};
const escape = (value) => String(value).replace(/[&<>"']/g, (char) => entities[char]);
const muted = "color:#4b5563;font-size:14px;line-height:1.6";
const copy = "margin:0 0 12px;font-size:16px;line-height:1.7;overflow-wrap:anywhere;word-wrap:break-word";
const grid = 'class="table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;table-layout:fixed;font-size:14px;line-height:1.6"';
const head = "padding:9px 8px;text-align:left;background-color:#eef3f2;color:#223832";
const cell = "padding:10px 8px;text-align:left;vertical-align:top;border-bottom:1px solid #e2e8e6;word-break:break-word;overflow-wrap:anywhere";
const section = (name) => `<h2 style="margin:26px 0 10px;padding-top:12px;border-top:1px solid #d1dad6;font-size:19px;line-height:1.4;color:#162c26">${escape(name)}</h2>`;
const p = (value) => `<p style="${copy}">${escape(value)}</p>`;

function shopName({name, url}) {
	const text = escape(name);
	return /^https:\/\/maneki\.cc\/[a-z0-9-]+$/i.test(url || "")
		? `<a href="${escape(url)}" style="color:#12604e;text-decoration:underline">${text}</a>` : text;
}

function renderHtml(view) {
	const narrative = (key) => `<p style="${copy}">${escape(view.paragraphs[key]).replace(refs, (_, id) =>
		`${id.startsWith("S") ? "<br>" : ""}「<strong>${shopName(view.refs[id])}</strong>」`)}</p>`;
	const followUp = view.paragraphs ? narrative("focus") : p(view.focusIntro) +
		(view.focus.length ? view.focus.map((row) => `<p style="${copy}"><strong>${shopName(row)}</strong> · ${escape(row.reason)}<br>${escape(row.facts)}<br>${escape(row.advice)}</p>`).join("")
			: p("本期暂无优先跟进商家。"));
	const recent = view.recent.length ? `<table ${grid} aria-label="近7日新入驻"><thead><tr>
		<th scope="col" width="40%" style="${head}">店铺</th><th scope="col" style="${head}">入驻与商品</th>
		</tr></thead><tbody>${view.recent.map((row) => `<tr><th scope="row" style="${cell}">${shopName(row)}</th>
		<td style="${cell}">档案 ${escape(row.date)}<br>当前 ${escape(row.catalog)} 件商品<br>最近建档 ${escape(row.lastCatalog)}</td></tr>`).join("")}</tbody></table>`
		: p("近7日无新增店铺档案。");
	const business = `<table ${grid} aria-label="访客与订单"><thead><tr>${["当日", "近7日", "近30日"].map((window) =>
		`<th scope="col" style="${head};width:33%">${window}</th>`).join("")}</tr></thead>${view.rows.map((row) => `<tbody>
		<tr><th scope="rowgroup" colspan="3" style="${cell};background-color:#f6f8f7;font-size:15px">${shopName(row)}${row.evidence
			? `<br><span style="${muted};font-weight:normal">${escape(row.evidence)}</span>` : ""}</th></tr>
		<tr>${row.stats.map((m) => `<td style="${cell}">浏览 ${escape(m.pv)}<br>访客 ${escape(m.uv ?? "未知")}<br><strong>订单 ${escape(m.orders)}</strong></td>`).join("")}</tr>
		</tbody>`).join("")}</table>`;
	return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(view.title)}</title></head>
<body style="margin:0;padding:0;background-color:#ffffff;color:#202b27;-webkit-text-size-adjust:100%">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;margin:0 auto"><tr>
<td align="left" style="padding:24px 16px 32px;font-family:Arial,'Microsoft YaHei',sans-serif;color:#202b27;overflow-wrap:anywhere;word-wrap:break-word">
<h1 style="margin:0 0 8px;font-size:25px;line-height:1.32;color:#162c26">${escape(view.title)}</h1>
<p style="margin:0 0 4px;${muted}">${escape(view.date)}</p>
<p style="margin:0;${muted}">${escape(view.status)}</p>
${section("要点与优先跟进")}
${view.paragraphs ? "" : p(view.intro)}${followUp}
${section("商家侧：入驻与商品建档")}
${view.paragraphs ? narrative("merchant") : view.merchant.map(p).join("")}
${section("近7日新入驻")}
${recent}${view.recentHidden ? p(`另有 ${view.recentHidden} 家近期入驻未逐一列出。`) : ""}
${section("访客与订单")}
${view.paragraphs ? narrative("business") : ""}${!view.active ? p("近30日无已归属店铺的访客或订单。") : ""}${business}
${section("健康与统计口径")}
${view.paragraphs ? narrative("health") : p(view.health)}
<p style="margin:0;${muted}">${escape(view.notes)}</p>
</td></tr></table></td></tr></table></body></html>`;
}

module.exports = {renderHtml};
