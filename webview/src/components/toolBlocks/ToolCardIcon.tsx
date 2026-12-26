import React from 'react';

export type ToolCardIconKind = 'search' | 'read' | 'edit' | 'bash' | 'agent' | 'tool';

interface ToolCardIconProps {
  kind: ToolCardIconKind;
  size?: number;
  className?: string;
}

const ICON_COLORS: Record<ToolCardIconKind, string> = {
  search: 'var(--accent-secondary, #5294ff)',
  read: 'var(--color-success, #3ecf8e)',
  edit: 'var(--text-warning, #f5a524)',
  bash: 'var(--color-success, #3ecf8e)',
  agent: '#818cf8',
  tool: 'var(--text-secondary)',
};

/**
 * Shared 14x14 linear SVG icon for all chat timeline tool cards.
 * Eliminates codicon font-metric drift and matches the approved design system.
 */
export const ToolCardIcon: React.FC<ToolCardIconProps> = ({
  kind,
  size = 14,
  className,
}) => {
  const stroke = ICON_COLORS[kind];
  const baseProps = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke,
    strokeWidth: 1.9,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className: className ? `tool-card-svg-icon ${className}` : 'tool-card-svg-icon',
    'aria-hidden': true as const,
  };

  switch (kind) {
    case 'search':
      return (
        <svg {...baseProps}>
          <circle cx="11" cy="11" r="7" />
          <path d="M21 21l-4.35-4.35" />
        </svg>
      );
    case 'read':
      return (
        <svg {...baseProps}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
        </svg>
      );
    case 'edit':
      return (
        <svg {...baseProps}>
          <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
        </svg>
      );
    case 'bash':
      return (
        <svg {...baseProps}>
          <polyline points="4 17 10 11 4 5" />
          <line x1="12" y1="19" x2="20" y2="19" />
        </svg>
      );
    case 'agent':
      return (
        <svg {...baseProps}>
          <circle cx="12" cy="5" r="2.5" />
          <circle cx="6" cy="19" r="2.5" />
          <circle cx="18" cy="19" r="2.5" />
          <path d="M12 7.5v4M12 11.5H6v5M12 11.5h6v5" />
        </svg>
      );
    case 'tool':
    default:
      return (
        <svg {...baseProps}>
          <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
        </svg>
      );
  }
};
