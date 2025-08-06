export default function Logo({variant = "primary"}) {
	return (
		<>
			<div className="text-2xl italic font-mono inline-block font-black relative">
				<>
					MANEKI
					<span className="absolute text-xs top-3 -right-6">.cc</span>
				</>
			</div>
		</>
	);
}
