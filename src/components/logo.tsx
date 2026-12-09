type LogoProps = {
  size?: number;
  showWordmark?: boolean;
  variant?: "dark" | "light";
};

export function LogoMark({ size = 34 }: { size?: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/fusionbot-logo.svg"
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      className="shrink-0 rounded-full"
    />
  );
}

export function Logo({
  size = 34,
  showWordmark = true,
  variant = "dark",
}: LogoProps) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <LogoMark size={size} />
      {showWordmark && (
        <span
          className={`text-[17px] font-semibold tracking-tight ${
            variant === "light" ? "text-white" : "text-zinc-900"
          }`}
        >
          FusionBot{" "}
          <span
            className={
              variant === "light" ? "text-brand-300" : "text-brand-600"
            }
          >
            AI
          </span>
        </span>
      )}
    </span>
  );
}
