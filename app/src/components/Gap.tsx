"use client";

import { cn } from "@/lib/utils";
import { DotPattern } from "@/components/magicui/dot-pattern";

export default function Gap() {
  return (
    <>
      <div className="border-b border-t  border-secondary">
        <div className="container  border-l border-r border-secondary mx-auto">
          <div className="relative flex size-full items-center justify-center overflow-hidden rounded-lg ">
            <svg className="pointer-events-none absolute inset-0 [z-index:-1] size-full select-none text-blue-400 dark:text-blue-400/10 !opacity-40 dark:!opacity-60">
              <defs>
                <pattern
                  id=":r31:"
                  width="3"
                  height="3"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <line
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="4"
                    stroke="currentColor"
                    stroke-width="1.5"
                  ></line>
                </pattern>
              </defs>
              <rect width="100%" height="100%" fill="url(#:r31:)"></rect>
            </svg>
            <br />
          </div>
        </div>
      </div>
    </>
  );
}
