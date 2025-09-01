import {ArrowRight, ChevronRight} from "lucide-react";
import Logo from "./Logo";

export default function Features() {
	return (
		<div className="border-b bg-primary relative  border-blue-800">
			<div
				style={{
					backgroundImage:
						"url(" + import.meta.env.BASE_URL + "noise.png)",
				}}
				className="pointer-events-none  absolute inset-0 bg-[size:180px] bg-repeat opacity-[0.035] dark:opacity-[0.015] [z-index:0]"></div>
			<div className="container pt-8 pb-2  border-l border-r border-blue-500 mx-auto">
				<div className="px-4 mb-4 gap-4 justify-end flex items-center text-secondary text-xs"></div>
				<div className="px-4 gap-4 justify-end flex items-end text-white ">
					<div className="leading-7">
						<Logo variant="secondary" />
					</div>
					<div className="flex-1"></div>
					<div className="text-right text-xs text-secondary ">
						<div>@2016-2025</div>
					</div>
				</div>
			</div>
		</div>
	);
}
