import {sendMail} from "@/lib/email";
import type {APIContext} from "astro";

export async function POST(context: APIContext) {
	const body = await context.request.json();
	const code = Math.random().toString(36).substring(2, 8);
	await sendMail({
		from: "support@maneki.cc",
		to: body.email,
		subject: "Maneki.cc verification code",
		text: `Your maneki.cc verification code is ${code}`,
	});

	return new Response(
		JSON.stringify({
			message:
				"To access Astro route params, use the context parameter in your function signature, e.g., POST(context). Then access params via context.params.",
		}),
		{
			status: 200,
			headers: {
				"Content-Type": "application/json",
			},
		},
	);
}
