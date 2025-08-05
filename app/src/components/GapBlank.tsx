import { cn } from "@/lib/utils";

export default function MarginContainer({ children, className = "" }) {
  return (
    <div className={cn("border-b  border-secondary", className)}>
      <div className="container  border-l border-r border-secondary mx-auto">
        {children}
      </div>
    </div>
  );
}
