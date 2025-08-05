export default function GirdBg() {
  return (
    <div className="absolute inset-0 [z-index:1]">
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 [z-index:-1] size-full fill-blue-500/50 stroke-blue-500/50 opacity-[.15]"
        style={{ visibility: "visible" }}
      >
        <defs>
          <pattern
            id=":r45:"
            width="16"
            height="16"
            patternUnits="userSpaceOnUse"
            x="-1"
            y="-1"
          >
            <path d="M.5 16V.5H16" fill="none" stroke-dasharray="0"></path>
          </pattern>
        </defs>
        <rect
          width="100%"
          height="100%"
          stroke-width="0"
          fill="url(#:r45:)"
        ></rect>
      </svg>
    </div>
  );
}
