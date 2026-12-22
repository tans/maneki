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
			widget.requestBodyLimits = {maxMessages: 6, totalMessagesMaxCharLength: 7000};
			widget.introMessage = {text: "こんにちは。商品登録や得意先QRの準備について聞いてください。"};
			widget.remarkable = {html: false, applyHTML: false};
			widget.textInput = {placeholder: {text: "開店準備について質問する"}, characterLimit: 1500};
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
	button.addEventListener("click", () => {
		panel.hidden = !panel.hidden;
		button.setAttribute("aria-expanded", String(!panel.hidden));
		if (!panel.hidden) openWidget();
	});
})();
