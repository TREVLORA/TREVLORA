use soroban_sdk::{contracttype, Address, BytesN, String, Vec};

/// Maximum number of milestones per escrow. Keeps each escrow inside a
/// single storage entry with bounded read/write cost.
pub const MAX_MILESTONES: u32 = 20;

/// Longest allowed milestone title, in bytes. Keeps an escrow's single storage
/// entry well inside Soroban's size limits.
pub const MAX_TITLE_BYTES: u32 = 128;

/// Longest allowed review period: 90 days, in seconds.
pub const MAX_REVIEW_PERIOD: u64 = 90 * 24 * 60 * 60;

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum EscrowStatus {
    /// Agreement recorded, no funds deposited yet.
    Created = 0,
    /// Fully funded; milestones are in progress.
    Funded = 1,
    /// Every milestone reached a terminal state.
    Completed = 2,
    /// Cancelled; any unspent funds were returned to the client.
    Cancelled = 3,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum MilestoneStatus {
    /// Waiting for the freelancer to deliver.
    Pending = 0,
    /// Delivery submitted, waiting for the client's review.
    Submitted = 1,
    /// Under dispute: normal approval and refunds are blocked.
    Disputed = 2,
    /// Paid to the freelancer (terminal).
    Released = 3,
    /// Returned to the client (terminal).
    Refunded = 4,
    /// Settled by dispute resolution, possibly split (terminal).
    Resolved = 5,
}

impl MilestoneStatus {
    pub fn is_terminal(&self) -> bool {
        matches!(
            self,
            MilestoneStatus::Released | MilestoneStatus::Refunded | MilestoneStatus::Resolved
        )
    }
}

/// Milestone terms supplied when an escrow is created.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MilestoneInput {
    pub title: String,
    pub amount: i128,
    /// Unix timestamp (seconds). `0` means no deadline.
    pub deadline: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Milestone {
    pub title: String,
    pub amount: i128,
    pub deadline: u64,
    pub status: MilestoneStatus,
    /// Hash of the latest delivery (e.g. sha256 of a file or IPFS CID).
    pub submission: Option<BytesN<32>>,
    /// Ledger time of the latest submission, `0` until one is made.
    pub submitted_at: u64,
    /// Who raised the dispute, if any.
    pub disputed_by: Option<Address>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Escrow {
    pub id: u64,
    pub client: Address,
    pub freelancer: Address,
    /// Optional third party, agreed at creation, who may split a disputed
    /// milestone. The arbiter can never send funds anywhere except to the
    /// client or the freelancer.
    pub arbiter: Option<Address>,
    pub token: Address,
    /// Hash of the off-chain agreement document.
    pub terms_hash: BytesN<32>,
    /// Seconds the client has to review a submission before the freelancer may
    /// claim payment. `0` disables auto-approval.
    pub review_period: u64,
    pub total_amount: i128,
    pub funded_amount: i128,
    pub released_amount: i128,
    pub refunded_amount: i128,
    pub status: EscrowStatus,
    pub created_at: u64,
    pub milestones: Vec<Milestone>,
}

impl Escrow {
    /// Funds still held by the contract for this escrow.
    pub fn remaining(&self) -> i128 {
        self.funded_amount - self.released_amount - self.refunded_amount
    }
}
