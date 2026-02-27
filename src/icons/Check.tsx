import type { SVGProps } from 'react';

export function Check(props: SVGProps<SVGSVGElement>) {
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
      <line x1="2.38411" y1="4.67991" x2="12.3841" y2="16.6799" stroke="currentColor" />
      <line x1="18.3796" y1="10.3254" x2="12.3796" y2="17.3254" stroke="currentColor" />
    </svg>
  );
}
