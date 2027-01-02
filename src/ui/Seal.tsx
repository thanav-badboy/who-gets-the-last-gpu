/** Drawn only after the validator has really passed or failed a schedule. */
export function Seal({ pass }: { pass: boolean }) {
  return (
    <svg key={String(pass)} className={`seal ${pass ? 'pass' : 'fail'}`} viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="22" />
      <path d={pass ? 'm14.5 24.5 6.5 6.5 12.5-13.5' : 'm16.5 16.5 15 15M31.5 16.5l-15 15'} pathLength="1" />
    </svg>
  );
}
