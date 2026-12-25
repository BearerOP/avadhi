export default function Logo({ className = "size-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 200 200" fill="none" aria-hidden="true" className={className}>
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M100 0H0L100 100H0L100 200H200L100 100H200L100 0Z"
        fill="url(#avadhi-mark)"
      />
      <defs>
        <linearGradient id="avadhi-mark" x1="20.5" y1="16" x2="100" y2="200" gradientUnits="userSpaceOnUse">
          <stop stopColor="#14b8a6" />
          <stop offset="1" stopColor="#99f6e4" />
        </linearGradient>
      </defs>
    </svg>
  );
}
