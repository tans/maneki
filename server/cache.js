const Cacheman = require("cacheman-promise");

var cache = new Cacheman({
	engine: "file",
	ttl: 60 * 60 * 24 * 365
});

module.exports = cache;
