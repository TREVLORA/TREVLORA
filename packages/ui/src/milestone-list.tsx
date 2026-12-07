import type { ReactNode } from "react";
import type { EscrowView, MilestoneView } from "@trevlora/sdk";
import { MilestoneStatusBadge } from "./badges.js";

export interface MilestoneListProps {
  escrow: EscrowView;
  /** Currency label shown after amounts, e.g. "USDC". */
  symbol?: string;
  /** Extra content per milestone, typically action buttons. */
  renderActions?: (milestone: MilestoneView) => ReactNode;
  className?: string;
}

/** A read-only list of an escrow's milestones. Bring your own actions. */
export function MilestoneList({ escrow, symbol = "", renderActions, className }: MilestoneListProps) {
  return (
    <ol className={className ? `tv-milestones ${className}` : "tv-milestones"}>
      {escrow.milestones.map((m) => (
        <li key={m.index} className="tv-milestone">
          <div className="tv-milestone-head">
            <span className="tv-milestone-title">{m.title}</span>
            <span>{[m.amount, symbol].filter(Boolean).join(" ")}</span>
            <MilestoneStatusBadge status={m.status} />
          </div>
          {m.deadline && (
            <span className="tv-milestone-meta">
              Due <time dateTime={m.deadline.toISOString()}>{m.deadline.toLocaleDateString()}</time>
            </span>
          )}
          {renderActions?.(m)}
        </li>
      ))}
    </ol>
  );
}
