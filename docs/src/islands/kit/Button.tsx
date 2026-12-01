import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { Icon, type IconName } from './Icon';
import styles from './controls.module.css';

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** Visible text. Omit it for an icon-only button and give `label`. */
  children?: ReactNode;
  /** Accessible name for icon-only buttons (also shown as the tooltip). */
  label?: string;
  icon?: IconName;
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'md' | 'sm';
  /** Pressed state for toggle-style buttons (sets aria-pressed). */
  pressed?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

/** Text, icon or icon + text button in the site's visual language. Defaults to type="button". */
export function Button({ children, label, icon, variant = 'secondary', size = 'md', pressed, className, type = 'button', ...rest }: ButtonProps) {
  const iconOnly = children === undefined || children === null || children === false;
  return (
    <button
      type={type}
      className={[styles.button, styles[variant], size === 'sm' ? styles.sm : '', iconOnly ? styles.iconOnly : '', className ?? ''].join(' ').trim()}
      aria-label={iconOnly ? label : undefined}
      title={label}
      aria-pressed={pressed}
      {...rest}
    >
      {icon && <Icon name={icon} size={size === 'sm' ? 16 : 18} />}
      {!iconOnly && <span>{children}</span>}
    </button>
  );
}
