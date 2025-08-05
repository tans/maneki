export default function Logo({ variant = "primary" }) {
  return (
    <>
      <div className="text-2xl italic font-mono inline-block font-black relative">
        {import.meta.env.PUBLIC_TITLE == "CAIDAN2" && (
          <>
            C<span className={"text-" + variant}>AI</span>DAN
            <span className="absolute text-sm top-0 -right-3">2</span>
          </>
        )}
        {import.meta.env.PUBLIC_TITLE !== "CAIDAN2" && (
          <>{import.meta.env.PUBLIC_TITLE}</>
        )}
      </div>
    </>
  );
}
