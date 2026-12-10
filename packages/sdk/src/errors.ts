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
  | "InactivityPeriodNotElapsed"
  | "DisputeTimeoutNotElapsed"
  | "InvalidApprovers"
  | "AlreadyApproved"
  | "TransactionFailed"
  | "TokenDecimalsUnreadable"
  | "EscrowArchived"
  | "TermsTooLarge"
  | "InvalidTerms"
  | "UserRejected"
  | "NetworkRejected"
  | "TransactionPending";

/**
 * An error returned by the escrow contract, or a failed transaction.
 *
 * After signing, three outcomes need different handling:
 * - `UserRejected`: the wallet declined to sign. Nothing was sent.
 * - `NetworkRejected`: the network refused the transaction. Nothing happened, so retrying is safe.
 * - `TransactionPending`: it was sent and the result is unknown. It may still land, so do not retry
 *   blindly: call `waitForTransaction(error.txHash)` first.
 */
export class TrevloraError extends Error {
  constructor(
    public readonly code: TrevloraErrorCode,
    message?: string,
    public readonly cause?: unknown,
    /** Hash of the transaction, when it was signed. Set for `TransactionPending`. */
    public readonly txHash?: string,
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
  InactivityPeriodNotElapsed: "The freelancer has been active within the last 30 days, so this milestone cannot be taken back yet.",
  DisputeTimeoutNotElapsed: "This dispute is less than 14 days old. Until then the parties or the arbiter can resolve it.",
  InvalidApprovers: "The approvers are not valid. Use at most 5 different accounts that are not the client, the freelancer or the arbiter, and a number of approvals between 1 and the number of approvers plus one.",
  AlreadyApproved: "This account has already approved the current delivery.",
  TransactionFailed: "The transaction failed.",
  TermsTooLarge: "The agreement text is too long for the document service to store. It would be recorded on-chain and then could never be shared, so it is refused.",
  InvalidTerms: "The agreement text contains a NUL character (U+0000), which the document service cannot store.",
  EscrowArchived: "This escrow's data has expired on the network and must be restored first. Restoring costs a small network fee and one wallet signature, and changes nothing about the escrow.",
  TokenDecimalsUnreadable: "Could not read how many decimals this token uses, so amounts cannot be converted safely.",
  UserRejected: "Cancelled in your wallet. Nothing was sent.",
  NetworkRejected: "The network did not accept the transaction. Nothing happened, so it is safe to try again.",
  TransactionPending: "The transaction was sent but is not confirmed yet. Check its status before trying again, or you may do the same thing twice.",
};
