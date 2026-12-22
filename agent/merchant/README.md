# MANEKI merchant assistant: Deep Chat + Pi SDK

This changes the merchant layout only when configured globally. All signed-in stores get the same toggle, with three columns on wide screens and the chat above the page on narrow screens. Deep Chat is installed with the MANEKI server dependencies and served from that same origin. No Roam, extra login, browser API key, external script tag, or shared chat storage. The chat retains recent messages while the page is open and resets on reload.

## Local setup (isolated environment)

1. Install MANEKI server dependencies, which include the pinned Deep Chat bundle.
2. Install dependencies in `agent/merchant` on Node 22.19+. Start `npm start` with `MANEKI_ASSISTANT_INTERNAL_KEY` (separate shared internal key, at least 32 characters), `MANEKI_ASSISTANT_MODEL`, and `MANEKI_ASSISTANT_MODEL_KEY`. Optional `MANEKI_ASSISTANT_MODEL_BASE_URL` is an HTTPS OpenAI-compatible Responses API base URL, defaulting to the Token 供销社 endpoint. Keep the model key only in the worker environment.
3. Set `MANEKI_ASSISTANT_INTERNAL_URL=http://127.0.0.1:20203/chat` and the same internal key in MANEKI. The worker binds to loopback. The worker calls MANEKI at `MANEKI_ASSISTANT_BACKEND_URL` (defaults to `http://127.0.0.1:20202/mine/assistant/tool`). For separate hosts, configure a private TLS endpoint. do not expose it to the internet and do not mount production database volumes, application secrets, or home folders in the worker.
4. Open the merchant backend with two synthetic stores. Verify both have the toggle, signed-out calls are blocked, data is not shared, mobile layout works, and a configured known-safe model turn returns Japanese text. Unset the MANEKI internal URL to turn the UI off.

The assistant can read order counts and sales for today, this week, last week or this month, search products and stock, list categories and give a shop overview. Order totals follow the backend analytics calculation and exclude canceled and deleted orders. Periods use Japan time and start the week on Monday. The configured model receives the chat and the bounded results of requested shop queries.

The assistant can propose a shop name or business status change, category creation or rename, and product name, regular price or listing status changes. MANEKI uses the authenticated shop for every tool call. The worker receives a capability valid for one chat request. The browser displays the proposed change and requires the same merchant session to confirm within five minutes. Confirmation is single-use, and edits fail if the reviewed value has changed. Changes to stock quantities, orders, and individual customer records still use their merchant pages.

Checks: `node --test server/test/merchant-assistant.test.cjs`. This uses a fake worker and never calls a model. Official docs: [Deep Chat configuration](https://deepchat.dev/docs/connect/) and [Pi Agent Core](https://github.com/earendil-works/pi/tree/main/packages/agent).
