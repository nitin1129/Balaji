import type { Icon } from '@/components/icons';

/* What a section shows before it has anything in it: what will appear here and how to get it
   there, with the action that does it when that page exists. Never just "nothing here". */

export default function EmptyState({
  icon: IconEl,
  title,
  children,
  action,
  compact = false,
}: {
  icon?: Icon;
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={`st-empty${compact ? ' st-empty--compact' : ''}`}>
      {IconEl ? (
        <span className="st-empty__icon">
          <IconEl />
        </span>
      ) : null}
      <p className="st-empty__title">{title}</p>
      {children ? <p className="st-empty__text">{children}</p> : null}
      {action ? <div className="st-empty__action">{action}</div> : null}
    </div>
  );
}
