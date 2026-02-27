import type { ReactNode, HTMLAttributes } from 'react';
import clsx from 'clsx';
import styles from './Card.module.css';

export interface CardProps extends HTMLAttributes<HTMLElement> {
  /** Figma variant "Layout" */
  layout?: 'default' | 'compact';
  /** Figma text property "Title" */
  title?: string;
  /** Figma text property "Description" */
  description?: string;
  /** Figma boolean property "Show description" */
  showDescription?: boolean;
  /** Figma instance swap property "Action" — accepts a Button or any ReactNode */
  action?: ReactNode;
}

export function Card({
  layout = 'default',
  title = 'Card Title',
  description = 'Description text goes here',
  showDescription = true,
  action,
  className,
  ...rest
}: CardProps) {
  return (
    <article
      className={clsx(styles.root, styles[layout], className)}
      {...rest}
    >
      <h3 className={styles.title}>{title}</h3>
      {showDescription && (
        <p className={styles.description}>{description}</p>
      )}
      {action && <div className={styles.action}>{action}</div>}
    </article>
  );
}
