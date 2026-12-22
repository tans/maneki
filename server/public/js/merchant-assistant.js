(() => {
	const root = document.querySelector("[data-merchant-assistant]");
	if (!root) return;
	const button = root.querySelector("[data-assistant-toggle]");
	const panel = root.querySelector("#merchant-assistant-panel");
	const status = root.querySelector("[data-assistant-status]");
	const mount = root.querySelector("[data-assistant-widget]");
	let widget;
	let loading;
	function openWidget() {
		if (widget || loading) return;
		status.hidden = false;
		status.textContent = "読み込み中…";
		loading = true;
		const script = document.createElement("script");
		script.type = "module";
		script.src = "/mine/assistant/component.js?v=2.5.1";
		script.onload = () => {
			if (!customElements.get("deep-chat")) return failed();
			widget = document.createElement("deep-chat");
			widget.connect = {url: "/mine/assistant/chat", method: "POST"};
			widget.responseInterceptor = ({proposal, ...response}) => {
				if (proposal) showProposal(proposal);
				return response;
			};
			widget.requestBodyLimits = {maxMessages: 6, totalMessagesMaxCharLength: 7000};
			widget.introMessage = {text: "今週の注文・売上、商品や在庫について聞いてください。店舗や商品の変更も依頼できます。"};
			widget.remarkable = {html: false, applyHTML: false};
			widget.textInput = {placeholder: {text: "店舗運営について質問する"}, characterLimit: 1500};
			widget.style.width = "100%";
			mount.appendChild(widget);
			status.hidden = true;
			loading = false;
		};
		function failed() {
			loading = false;
			script.remove();
			status.textContent = "接続できませんでした。閉じてから、もう一度お試しください。";
		}
		script.onerror = failed;
		document.head.appendChild(script);
	}
	function showProposal(proposal) {
		const card = root.querySelector("[data-assistant-proposal]");
		const summary = card.querySelector("[data-proposal-summary]");
		const confirm = card.querySelector("[data-proposal-confirm]");
		const cancel = card.querySelector("[data-proposal-cancel]");
		summary.textContent = proposal.summary;
		card.hidden = confirm.hidden = cancel.hidden = false;
		confirm.disabled = cancel.disabled = false;

		async function decide(approved) {
			confirm.disabled = cancel.disabled = true;
			try {
				const result = await fetch("/mine/assistant/confirm", {
					method: "POST",
					headers: {"content-type": "application/json"},
					body: JSON.stringify({id: proposal.id, confirm: approved}),
					redirect: "error",
				});
				const reply = await result.json();
				if (confirm.onclick !== apply) return;
				summary.textContent = reply.text || reply.error;
				if (result.status === 429) confirm.disabled = cancel.disabled = false;
				else confirm.hidden = cancel.hidden = true;
			} catch {
				if (confirm.onclick !== apply) return;
				summary.textContent = "結果を確認できませんでした。店舗の現在の状態を確認してください。";
				confirm.hidden = cancel.hidden = true;
			}
		}
		const apply = () => decide(true);
		confirm.onclick = apply;
		cancel.onclick = () => decide(false);
	}
	button.addEventListener("click", () => {
		panel.hidden = !panel.hidden;
		button.setAttribute("aria-expanded", String(!panel.hidden));
		if (!panel.hidden) openWidget();
	});
})();
