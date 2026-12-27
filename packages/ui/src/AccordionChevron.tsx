export interface AccordionChevronProps {
  expanded: boolean;
}

export function AccordionChevron({ expanded }: AccordionChevronProps) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-950/80 text-slate-300 transition group-hover:border-slate-500 group-hover:text-white"
    >
      <svg
        viewBox="0 0 20 20"
        fill="none"
        className={`h-4 w-4 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}
      >
        <path
          d="M5 7.5L10 12.5L15 7.5"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
