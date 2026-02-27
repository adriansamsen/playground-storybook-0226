import type { ReactNode, ButtonHTMLAttributes } from 'react';
import clsx from 'clsx';
import styles from './Button.module.css';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Figma variant "Type" */
  variant?: 'primary' | 'secondary';
  /** Figma variant "Size" */
  size?: 'medium' | 'small';
  /** Figma text property "Label" */
  children: ReactNode;
  /** Figma boolean property "Show Icon" */
  showIcon?: boolean;
  /** Figma instance swap property "Icon" */
  icon?: ReactNode;
}

export function Button({
  variant = 'primary',
  size = 'medium',
  children,
  showIcon = true,
  icon,
  className,
  ...rest
}: ButtonProps) {
  return (
    <button
      className={clsx(styles.root, styles[variant], styles[size], className)}
      {...rest}
    >
      {showIcon && icon && <span className={styles.icon}>{icon}</span>}
      <span className={styles.label}>{children}</span>
    </button>
  );
}
