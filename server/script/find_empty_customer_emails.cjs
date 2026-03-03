#!/usr/bin/env node

const path = require("path");
const monk = require("monk");

require("dotenv").config({path: path.resolve(__dirname, "../../.env")});
require("dotenv").config({path: path.resolve(__dirname, "../.env")});

const usage = () => {
	console.log("Usage:");
	console.log(
		"  DB_URL=mongodb://... node server/script/find_empty_customer_emails.cjs <shopid>",
	);
	console.log("");
	console.log("Example:");
	console.log(
		"  DB_URL=mongodb://127.0.0.1:27017/jst03 node server/script/find_empty_customer_emails.cjs 65f0e5b9d44f1b5a1e123456",
	);
};

const isValidObjectId = (value) => /^[0-9a-fA-F]{24}$/.test(String(value || ""));

const isEmptyEmail = (email) => {
	if (email === undefined || email === null) {
		return true;
	}
	const normalized = String(email).replace(/\u3000/g, " ").trim();
	return !normalized;
};

const run = async () => {
	const shopid = process.argv[2];
	if (!shopid || shopid === "-h" || shopid === "--help") {
		usage();
		process.exit(shopid ? 0 : 1);
	}
	if (!isValidObjectId(shopid)) {
		console.error("Invalid shopid, it must be a 24-char hex ObjectId.");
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
		const shopObjectId = monk.id(shopid);
		const shop = await SHOP.findOne({_id: shopObjectId});
		if (!shop) {
			console.error(`Shop not found: ${shopid}`);
			process.exit(1);
		}

		const customers = await QRCODE.find({shopid: shopObjectId}, {sort: {qrNo: 1}});
		const emptyEmailCustomers = customers.filter((customer) =>
			isEmptyEmail(customer.email),
		);
		console.log(
			`Shop: ${shop.name || "(no name)"} (${shopid}) | Empty email customers: ${emptyEmailCustomers.length}`,
		);

		if (!emptyEmailCustomers.length) {
			return;
		}

		for (const customer of emptyEmailCustomers) {
			console.log(JSON.stringify(customer, null, 2));
		}
	} finally {
		await db.close();
	}
};

run().catch((error) => {
	console.error(error);
	process.exit(1);
});
