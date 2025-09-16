const conf = require("../config");
const langs = {
	ja: require("./ja"),
	en: require("./en"),
};
module.exports = {
	translate: (text, lang) => {
		lang = lang || conf.language || "ja";
		if (!langs[lang]) {
			return text;
		}
		return langs[lang][text] || text;
	},
};
