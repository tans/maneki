import Logo from "./Logo";
import {ChevronRightIcon} from "lucide-react";
import {Button} from "./ui/button";

import {
	NavigationMenu,
	NavigationMenuContent,
	NavigationMenuIndicator,
	NavigationMenuItem,
	NavigationMenuLink,
	NavigationMenuList,
	NavigationMenuTrigger,
	NavigationMenuViewport,
} from "@/components/ui/navigation-menu";

export default function Navbar({showBtn = true, showNav = false}) {
	return (
		<div className="border-b bg-white border-secondary">
			<div className="container border-l border-r border-secondary mx-auto">
				<div className=" flex item-center mx-auto">
					<div className="p-4">
						<Logo variant="primary" />
					</div>
					<div className="flex-1 flex items-center pl-8">
						{showNav && (
							<NavigationMenu>
								<NavigationMenuList>
									<NavigationMenuItem>
										<NavigationMenuLink
											href={import.meta.env.BASE_URL}>
											HOME
										</NavigationMenuLink>
									</NavigationMenuItem>
								</NavigationMenuList>
							</NavigationMenu>
						)}
					</div>
					{showBtn && (
						<a
							href="/app/sign"
							className="bg-primary flex items-center justify-center min-h-full
          w-32 text-center text-white">
							START
							<ChevronRightIcon className="w-6 h-6" />{" "}
						</a>
					)}
				</div>
			</div>
		</div>
	);
}
