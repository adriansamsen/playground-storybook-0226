import type { SVGProps } from 'react';

export function ArrowRight(props: SVGProps<SVGSVGElement>) {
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
      <path
        d="M18.7071 10.7071C19.0976 10.3166 19.0976 9.68342 18.7071 9.29289L12.3431 2.92893C11.9526 2.53841 11.3195 2.53841 10.9289 2.92893C10.5384 3.31946 10.5384 3.95262 10.9289 4.34315L16.5858 10L10.9289 15.6569C10.5384 16.0474 10.5384 16.6805 10.9289 17.0711C11.3195 17.4616 11.9526 17.4616 12.3431 17.0711L18.7071 10.7071ZM2 10V11H18V10V9H2V10Z"
        fill="currentColor"
      />
    </svg>
  );
}
