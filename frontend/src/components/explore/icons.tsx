export function ArrowDownIcon({ className = "size-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden>
      <path d="M8 2.5v10.2M8 12.7 3.7 8.4M8 12.7l4.3-4.3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ArrowCornerIcon({ className = "size-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden>
      <path d="M4 3.2h8.3v8.3M12.3 3.5 3.4 12.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function HamburgerIcon({ open = false, className = "size-4" }: { open?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 18 14" fill="none" className={className} aria-hidden>
      <line
        x1="0.5"
        y1="1"
        x2="17.5"
        y2="1"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        style={{
          transformOrigin: "9px 1px",
          transform: open ? "translateY(6px) rotate(45deg)" : "none",
          transition: "transform 260ms cubic-bezier(0.16, 1, 0.3, 1)",
        }}
      />
      <line
        x1="0.5"
        y1="7"
        x2="17.5"
        y2="7"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        style={{ opacity: open ? 0 : 1, transition: "opacity 160ms ease" }}
      />
      <line
        x1="0.5"
        y1="13"
        x2="17.5"
        y2="13"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        style={{
          transformOrigin: "9px 13px",
          transform: open ? "translateY(-6px) rotate(-45deg)" : "none",
          transition: "transform 260ms cubic-bezier(0.16, 1, 0.3, 1)",
        }}
      />
    </svg>
  );
}
