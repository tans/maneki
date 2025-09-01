"use client";

import * as React from "react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Card, CardHeader, CardContent, CardTitle} from "@/components/ui/card";
import {Tabs, TabsList, TabsTrigger, TabsContent} from "@/components/ui/tabs";
import {BASE_URL} from "@/lib/utils";
import {toast} from "sonner";

export default function SignInJP() {
	const [email, setEmail] = React.useState("");
	const [password, setPassword] = React.useState("");
	const [code, setCode] = React.useState("");
	const [loading, setLoading] = React.useState(false);

	const [codeSent, setCodeSent] = React.useState(false);
	React.useEffect(function () {
		if (localStorage.getItem("email")) {
			setEmail(localStorage.getItem("email") || "");
		}
	}, []);

	const handlePasswordLogin = (e: React.FormEvent) => {
		e.preventDefault();
		setLoading(true);
		// TODO: ここでログイン処理
		console.log(email, password);
		setTimeout(() => setLoading(false), 1000);
	};

	const handleSendCode = async () => {
		setCodeSent(true);

		localStorage.setItem("email", email);

		await fetch(BASE_URL + "api/send-code", {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
			},
			body: JSON.stringify({email}),
		});

		toast("認証コードを送信しました");
	};

	const handleCodeLogin = (e: React.FormEvent) => {
		e.preventDefault();
		setLoading(true);
		console.log(email, code);
		setTimeout(() => setLoading(false), 1000);
	};

	return (
		<div className="flex items-center justify-center min-h-96">
			<Card className="w-full max-w-sm shadow-lg">
				<CardHeader>
					<CardTitle>ログイン</CardTitle>
				</CardHeader>
				<CardContent>
					<Tabs defaultValue="password" className="w-full">
						<TabsList className="grid w-full grid-cols-2 mb-4">
							<TabsTrigger value="password">
								パスワードで
							</TabsTrigger>
							<TabsTrigger value="code">認証コードで</TabsTrigger>
						</TabsList>
						<TabsContent value="password">
							<form
								onSubmit={handlePasswordLogin}
								className="space-y-4">
								<div>
									<Label htmlFor="email" className="mb-2">
										メールアドレス
									</Label>
									<Input
										id="email"
										type="email"
										placeholder="you@example.com"
										value={email}
										onChange={(e) =>
											setEmail(e.target.value)
										}
										required
									/>
								</div>
								<div>
									<Label htmlFor="password" className="mb-2">
										パスワード
									</Label>
									<Input
										id="password"
										type="password"
										placeholder="パスワードを入力してください"
										value={password}
										onChange={(e) =>
											setPassword(e.target.value)
										}
										required
									/>
								</div>
								<Button
									type="submit"
									className="w-full"
									disabled={loading}>
									{loading ? "ログイン中..." : "ログイン"}
								</Button>
							</form>
						</TabsContent>
						<TabsContent value="code">
							<form
								onSubmit={handleCodeLogin}
								className="space-y-4">
								<div>
									<Label
										htmlFor="email_code"
										className="mb-2">
										メールアドレス
									</Label>
									<Input
										id="email_code"
										type="email"
										placeholder="you@example.com"
										value={email}
										onChange={(e) =>
											setEmail(e.target.value)
										}
										required
									/>
								</div>
								<div className="flex gap-2 items-end">
									<div className="flex-1">
										<Label htmlFor="code" className="mb-2">
											認証コード
										</Label>
										<Input
											id="code"
											type="text"
											placeholder="6桁のコード"
											value={code}
											onChange={(e) =>
												setCode(e.target.value)
											}
											required
											disabled={!codeSent}
										/>
									</div>
									<Button
										type="button"
										variant="outline"
										className=""
										onClick={handleSendCode}
										disabled={codeSent || !email}>
										{codeSent ? "送信済み" : "コード送信"}
									</Button>
								</div>
								<Button
									type="submit"
									className="w-full"
									disabled={loading || !codeSent}>
									{loading ? "ログイン中..." : "ログイン"}
								</Button>
							</form>
						</TabsContent>
					</Tabs>
				</CardContent>
			</Card>
		</div>
	);
}
