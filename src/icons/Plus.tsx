import type { SVGProps } from 'react';

export function Plus(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      {...props}
    >
      <line y1="9.5" x2="20" y2="9.5" stroke="currentColor" />
      <line x1="10.5" x2="10.5" y2="20" stroke="currentColor" />
    </svg>
  );
}
