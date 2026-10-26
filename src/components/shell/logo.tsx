export function Logo({ className, inverted }: { className?: string; inverted?: boolean }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="8" fill={inverted ? "#eef3f0" : "#2d5b4e"} />
      <path d="M9 10.5h6.5a3.5 3.5 0 0 1 0 7H9z" fill={inverted ? "#203f37" : "#ffffff"} />
      <path d="M9 17.5h7.5a3.5 3.5 0 0 1 0 7H9z" fill={inverted ? "#5f9683" : "#b9d3c8"} />
    </svg>
  );
}
