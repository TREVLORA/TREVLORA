/** Contract error names (see contracts/escrow/src/errors.rs) plus transport failures. */
export type TrevloraErrorCode =
  | "EscrowNotFound"
  | "MilestoneNotFound"
  | "TokenNotAllowed"
  | "InvalidAmount"
  | "InvalidMilestoneCount"
  | "InvalidParties"
  | "InvalidEscrowState"
  | "InvalidMilestoneState"
  | "Unauthorized"
  | "TransferMismatch"
  | "DeadlineNotReached"
  | "InvalidResolution"
  | "InvalidDeadline"
  | "InvalidReviewPeriod"
  | "AutoApprovalDisabled"
  | "ReviewPeriodNotElapsed"
  | "SubmissionMismatch"
  | "InvalidMilestoneTitle"
  | "NoPendingAdmin"
  | "TransactionFailed";

/** An error returned by the escrow contract, or a failed transaction. */
export class TrevloraError extends Error {
  constructor(
    public readonly code: TrevloraErrorCode,
    message?: string,
    public readonly cause?: unknown,
  ) {
    super(message ?? code);
    this.name = "TrevloraError";
  }
}

/** Human-readable explanation for each contract error. */
export const ERROR_MESSAGES: Record<TrevloraErrorCode, string> = {
  EscrowNotFound: "That escrow does not exist.",
  MilestoneNotFound: "That milestone does not exist.",
  TokenNotAllowed: "This token is not accepted by the escrow contract.",
  InvalidAmount: "Milestone amounts must be greater than zero.",
  InvalidMilestoneCount: "An escrow needs between 1 and 20 milestones.",
  InvalidParties: "Client, freelancer and arbiter must be different accounts.",
  InvalidEscrowState: "The escrow is not in a state that allows this action.",
  InvalidMilestoneState: "The milestone is not in a state that allows this action.",
  Unauthorized: "Your account is not allowed to perform this action.",
  TransferMismatch: "The token transfer did not move the expected amount.",
  DeadlineNotReached: "The milestone deadline has not passed yet, or it has no deadline.",
  InvalidResolution: "That dispute resolution is not allowed for your role.",
  InvalidDeadline: "Deadlines must be in the future.",
  InvalidReviewPeriod: "The review period can be at most 90 days.",
  AutoApprovalDisabled: "This escrow has no review period, so payment can only be approved by the client.",
  ReviewPeriodNotElapsed: "The client's review period hasn't ended yet.",
  SubmissionMismatch: "The freelancer replaced the delivery after you reviewed it. Review the new one and try again.",
  InvalidMilestoneTitle: "A milestone title must be between 1 and 128 bytes.",
  NoPendingAdmin: "No admin handover is waiting to be accepted.",
  TransactionFailed: "The transaction failed.",
};
