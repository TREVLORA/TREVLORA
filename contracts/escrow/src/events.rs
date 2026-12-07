//! Contract events. Every state change emits one, so indexers and the SDK can
//! rebuild escrow history from the ledger alone.
use soroban_sdk::{contractevent, Address, BytesN};

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EscrowCreated {
    #[topic]
    pub escrow_id: u64,
    pub client: Address,
    pub freelancer: Address,
    pub token: Address,
    pub total_amount: i128,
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
