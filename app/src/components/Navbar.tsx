import Logo from "./Logo";
import { ChevronRightIcon } from "lucide-react";
import { Button } from "./ui/button";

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

export default function Navbar({ showBtn = true, showNav = false }) {
  return (
    <div className="border-b bg-white border-secondary">
      <div className="container border-l border-r border-secondary mx-auto">
        <div className="max-w-6xl flex item-center mx-auto">
          <div className="p-4">
            <Logo variant="primary" />
          </div>
          <div className="flex-1 flex items-center pl-8">
            {showNav && (
              <NavigationMenu>
                <NavigationMenuList>
                  <NavigationMenuItem>
                    <NavigationMenuLink href={import.meta.env.BASE_URL}>
                      小店
                    </NavigationMenuLink>
                  </NavigationMenuItem>
                  <NavigationMenuItem>
                    <NavigationMenuLink
                      href={import.meta.env.BASE_URL + "/bot"}
                    >
                      小助手
                    </NavigationMenuLink>
                  </NavigationMenuItem>
                </NavigationMenuList>
              </NavigationMenu>
            )}
          </div>
          {showBtn && (
            <a
              href="/mine/sign"
              className="bg-primary flex items-center justify-center min-h-full
          w-32 text-center text-white"
            >
              立即开始 <ChevronRightIcon className="w-6 h-6" />{" "}
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
