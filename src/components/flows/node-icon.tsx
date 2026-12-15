import type { ReactNode } from "react";

import type { FlowStepType } from "@/lib/flows/types";

function Svg({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`h-3.5 w-3.5 shrink-0 ${className}`}
    >
      {children}
    </svg>
  );
}

const ICONS: Record<FlowStepType, ReactNode> = {
  text: (
    <>
      <path d="M5 6h14M12 6v12M9 18h6" />
    </>
  ),
  image: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <circle cx="8.5" cy="9.5" r="1.5" />
      <path d="m4.5 17 4.5-4 3.5 3 2.5-2 4.5 4" />
    </>
  ),
  gif: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <text
        x="12"
        y="14.5"
        fontSize="6.5"
        fontWeight="700"
        textAnchor="middle"
        fill="currentColor"
        stroke="none"
      >
        GIF
      </text>
    </>
  ),
  video: (
    <>
      <rect x="3.5" y="5.5" width="11.5" height="13" rx="2" />
      <path d="m15 10 5.5-3v10L15 14" />
    </>
  ),
  audio: (
    <>
      <path d="M9.5 17V6l9.5-2v11" />
      <circle cx="7" cy="17.5" r="2.5" />
      <circle cx="16.5" cy="15.5" r="2.5" />
    </>
  ),
  file: (
    <>
      <path d="M7 3.5h7l4 4V20H7z" />
      <path d="M14 3.5V8h4M10 12h4M10 15.5h4" />
    </>
  ),
  link: (
    <>
      <path d="M10 14a4 4 0 0 0 5.6 0l2.4-2.4a4 4 0 0 0-5.6-5.6L11 7.4" />
      <path d="M14 10a4 4 0 0 0-5.6 0L6 12.4a4 4 0 0 0 5.6 5.6l1.4-1.4" />
    </>
  ),
  buttons: (
    <>
      <rect x="3.5" y="8" width="17" height="8" rx="4" />
      <path d="M8 12h4" />
    </>
  ),
  quick_replies: (
    <>
      <path d="M4 5.5h16v9.5H9.5L4 19z" />
      <circle cx="8" cy="10.2" r=".9" fill="currentColor" stroke="none" />
      <circle cx="12" cy="10.2" r=".9" fill="currentColor" stroke="none" />
      <circle cx="16" cy="10.2" r=".9" fill="currentColor" stroke="none" />
    </>
  ),
  card: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="2" />
      <path d="M3.5 10h17M7 14.5h4" />
    </>
  ),
  carousel: (
    <>
      <rect x="3.5" y="6" width="11" height="12" rx="1.5" />
      <path d="M17.5 7.5v9M20.5 9v6" />
    </>
  ),
  list: (
    <>
      <path d="M8 7h11M8 12h11M8 17h11" />
      <circle cx="4.5" cy="7" r="1" fill="currentColor" stroke="none" />
      <circle cx="4.5" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="4.5" cy="17" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  embed: (
    <>
      <path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 6l-3 12" />
    </>
  ),
  typing_delay: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  condition: (
    <>
      <path d="M5 4v16M5 12h5l4-4h5M10 12l4 4h5" />
      <circle cx="19" cy="8" r="1.5" />
      <circle cx="19" cy="16" r="1.5" />
    </>
  ),
  ai: (
    <>
      <path d="m12 3 1.7 4.8 4.8 1.7-4.8 1.7L12 16l-1.7-4.8L5.5 9.5l4.8-1.7z" />
      <path d="m18 15 .7 2 2 .8-2 .8-.7 2-.8-2-2-.8 2-.8z" />
    </>
  ),
  set_variable: (
    <>
      <path d="M9 4H7v16h2M15 4h2v16h-2" />
      <path d="m10 9 4 6M14 9l-4 6" />
    </>
  ),
  api_request: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c3 3 3 14 0 17M12 3.5c-3 3-3 14 0 17" />
    </>
  ),
  run_flow: (
    <>
      <rect x="3.5" y="5" width="7" height="6" rx="1.5" />
      <rect x="13.5" y="13" width="7" height="6" rx="1.5" />
      <path d="M10.5 8h2a2 2 0 0 1 2 2v3" />
    </>
  ),
  update_contact: (
    <>
      <circle cx="10" cy="8" r="3.5" />
      <path d="M3.5 20c0-4 2.5-6 6.5-6 1.2 0 2.3.2 3.2.5" />
      <path d="m15.5 18 2-2 3 3-2 2z" />
    </>
  ),
  send_email: (
    <>
      <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
      <path d="m4.5 7 7.5 6 7.5-6" />
    </>
  ),
  handoff: (
    <>
      <circle cx="10" cy="8" r="3.5" />
      <path d="M3.5 20c0-4 2.5-6 6.5-6 2 0 3.5.5 4.5 1.4" />
      <path d="M16 17h5M18.5 14.5 21 17l-2.5 2.5" />
    </>
  ),
  stripe_checkout: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="2" />
      <path d="M3.5 9.5h17M7 14.5h3" />
      <circle cx="16.5" cy="14.5" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
};

export function FlowNodeIcon({
  type,
  className = "",
}: {
  type: FlowStepType;
  className?: string;
}) {
  return <Svg className={className}>{ICONS[type]}</Svg>;
}
