use soroban_sdk::contracterror;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// The escrow id does not exist.
    EscrowNotFound = 1,
    /// The milestone index is out of range.
    MilestoneNotFound = 2,
    /// The token is not on the contract's allowlist.
    TokenNotAllowed = 3,
    /// A milestone amount was zero or negative, or the total overflowed.
    InvalidAmount = 4,
    /// Milestone list is empty or longer than `MAX_MILESTONES`.
    InvalidMilestoneCount = 5,
    /// Client, freelancer and arbiter must be distinct addresses.
    InvalidParties = 6,
    /// The escrow is not in a state that allows this action.
    InvalidEscrowState = 7,
    /// The milestone is not in a state that allows this action.
    InvalidMilestoneState = 8,
    /// The caller is not a party allowed to perform this action.
    Unauthorized = 9,
    /// The token transfer did not move the expected amount.
    TransferMismatch = 10,
    /// A refund was requested before the milestone deadline passed,
    /// or the milestone has no deadline.
    DeadlineNotReached = 11,
    /// The dispute resolution split is invalid for this caller.
    InvalidResolution = 12,
    /// The deadline is in the past.
    InvalidDeadline = 13,
    /// The review period is longer than `MAX_REVIEW_PERIOD`.
    InvalidReviewPeriod = 14,
    /// The escrow was created without a review period, so there is no auto-approval.
    AutoApprovalDisabled = 15,
    /// The client's review period for this submission has not ended yet.
    ReviewPeriodNotElapsed = 16,
    /// The submission named by the caller is not the milestone's current one.
    SubmissionMismatch = 17,
    /// A milestone title is empty or longer than `MAX_TITLE_BYTES`.
    InvalidMilestoneTitle = 18,
    /// There is no pending admin handover to accept.
    NoPendingAdmin = 19,
    /// The freelancer has been active within `INACTIVITY_PERIOD`, so the client cannot take the milestone back yet.
    InactivityPeriodNotElapsed = 20,
    /// The dispute is younger than `DISPUTE_TIMEOUT`, so it cannot be split by timeout yet.
    DisputeTimeoutNotElapsed = 21,
    /// The approvers are not valid: too many, repeated, one of the other parties, or a threshold
    /// the client and approvers cannot reach.
    InvalidApprovers = 22,
    /// This account already approved the current submission.
    AlreadyApproved = 23,
}
