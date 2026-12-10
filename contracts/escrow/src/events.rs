//! Contract events. Every state change emits one, so indexers and the SDK can
//! rebuild escrow history from the ledger alone.
use soroban_sdk::{contractevent, Address, BytesN, Vec};

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EscrowCreated {
    #[topic]
    pub escrow_id: u64,
    pub client: Address,
    pub freelancer: Address,
    pub token: Address,
    pub total_amount: i128,
    /// Optional neutral party who may split a disputed milestone.
    pub arbiter: Option<Address>,
    /// Seconds the client has to review a submission before auto-approval. 0 means never.
    pub review_period: u64,
    /// SHA-256 fingerprint of the agreement text.
    pub terms_hash: BytesN<32>,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EscrowFunded {
    #[topic]
    pub escrow_id: u64,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MilestoneSubmitted {
    #[topic]
    pub escrow_id: u64,
    pub milestone: u32,
    pub submission: BytesN<32>,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SubmissionRejected {
    #[topic]
    pub escrow_id: u64,
    pub milestone: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MilestoneReleased {
    #[topic]
    pub escrow_id: u64,
    pub milestone: u32,
    pub amount: i128,
}

/// Emitted just before `MilestoneReleased` when the freelancer claims payment
/// after the review period ended without a response from the client.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MilestoneAutoApproved {
    #[topic]
    pub escrow_id: u64,
    pub milestone: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MilestoneRefunded {
    #[topic]
    pub escrow_id: u64,
    pub milestone: u32,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DisputeRaised {
    #[topic]
    pub escrow_id: u64,
    pub milestone: u32,
    pub raised_by: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DisputeResolved {
    #[topic]
    pub escrow_id: u64,
    pub milestone: u32,
    pub resolved_by: Address,
    pub to_freelancer: i128,
    pub to_client: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EscrowCompleted {
    #[topic]
    pub escrow_id: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EscrowCancelled {
    #[topic]
    pub escrow_id: u64,
    pub refunded: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TokenAllowlistUpdated {
    #[topic]
    pub token: Address,
    pub allowed: bool,
}

/// The admin named a new admin. Nothing changes until that account accepts.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AdminProposed {
    #[topic]
    pub new_admin: Address,
    /// The admin who made the proposal.
    pub admin: Address,
}

/// The proposed admin accepted, and now holds the role.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AdminChanged {
    #[topic]
    pub new_admin: Address,
    pub old_admin: Address,
}

/// The client named the extra approvers and how many approvals a milestone needs.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ApproversSet {
    #[topic]
    pub escrow_id: u64,
    pub approvers: Vec<Address>,
    pub threshold: u32,
}

/// An approval was recorded for a submission that still needs more before it is paid.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ApprovalRecorded {
    #[topic]
    pub escrow_id: u64,
    pub milestone: u32,
    pub approver: Address,
    /// Approvals now recorded for the current submission.
    pub approvals: u32,
    /// Approvals needed before it is paid.
    pub needed: u32,
}
