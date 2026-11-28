import Link from "next/link";
import type { MouseEventHandler } from "react";

export function Brand({ href = "/", className = "", onClick }: { href?: string; className?: string; onClick?: MouseEventHandler<HTMLAnchorElement> }) {
  return (
    <Link href={href} className={`brand ${className}`.trim()} aria-label="SamePage home" onClick={onClick}>
      <span className="brand-symbol" aria-hidden="true">
        <svg viewBox="0 0 56 48" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M23 9.5h-3.5a9.6 9.6 0 0 0-6.8 2.8l-4.1 4.1a9.6 9.6 0 0 0 13.6 13.6l7-7" stroke="#7650EA" strokeWidth="7.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M33 38.5h3.5a9.6 9.6 0 0 0 6.8-2.8l4.1-4.1a9.6 9.6 0 0 0-13.6-13.6l-7 7" stroke="#5F78F1" strokeWidth="7.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <span>SamePage</span>
    </Link>
  );
}
