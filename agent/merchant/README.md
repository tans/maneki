# MANEKI merchant assistant: Deep Chat + Pi SDK

This changes the merchant layout only when configured globally. All signed-in stores get the same toggle, with three columns on wide screens and the chat above the page on narrow screens. Deep Chat is installed with the MANEKI server dependencies and served from that same origin. No Roam, extra login, browser API key, external script tag, or shared chat storage. The first pass is text only; it retains the latest few messages while the page is open and resets on a page reload.

## Local setup (isolated environment)

1. Install MANEKI server dependencies, which include the pinned Deep Chat bundle.
2. Install dependencies in `agent/merchant` on Node 22.19+. Start `npm start` with `MANEKI_ASSISTANT_INTERNAL_KEY` (separate shared internal key, at least 32 characters), `MANEKI_ASSISTANT_MODEL`, and `MANEKI_ASSISTANT_MODEL_KEY`. Optional `MANEKI_ASSISTANT_MODEL_BASE_URL` is an HTTPS OpenAI-compatible Chat Completions base URL, defaulting to the Token 供销社 endpoint. Keep the model key only in the worker environment.
3. Set `MANEKI_ASSISTANT_INTERNAL_URL=http://127.0.0.1:20203/chat` and the same internal key in MANEKI. The worker binds to loopback. For two isolated containers use a private TLS endpoint; do not expose it to the internet and do not mount production database volumes, application secrets, or home folders in the worker.
4. Open the merchant backend with two synthetic stores. Verify both have the toggle, signed-out calls are blocked, data is not shared, mobile layout works, and a configured known-safe model turn returns Japanese text. Unset the MANEKI internal URL to turn the UI off.

The proxy enforces the MANEKI shop session, same-origin JSON requests, and bounded requests per shop. It forwards only chat text and a page-category label, never the shop object, buyer data, cookies, API tokens from the browser, or a client-selected shop ID. This PR connects the UI and a no-tools assistant for opening guidance only; it neither implements nor removes merchant business actions. A later PR can add business actions through narrowly scoped server tools enforcing the same merchant permissions and existing confirmations, without giving Pi server/shell access.

Checks: `node --test server/test/merchant-assistant.test.cjs`. This uses a fake worker and never calls a model. Official docs: [Deep Chat configuration](https://deepchat.dev/docs/connect/) and [Pi Agent Core](https://github.com/earendil-works/pi/tree/main/packages/agent).
