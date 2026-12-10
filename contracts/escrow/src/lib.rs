//! # Trevlora escrow
//!
//! Non-custodial milestone escrow for Stellar assets (e.g. USDC).
//!
//! Lifecycle: `create_escrow` -> `fund_escrow` -> per milestone
//! `submit_milestone` -> `approve_milestone` (pays the freelancer).
//!
//! Trust model:
//! * The contract admin can only manage the token allowlist and hand over the
//!   admin role. It has no path to move escrowed funds.
//! * Funds only ever leave an escrow to its client or its freelancer.
//! * A disputed milestone can be settled by the party conceding (client pays in
//!   full, or freelancer refunds in full) or by the optional arbiter that both
//!   parties accepted when the escrow was created.
//! * The client can reclaim a milestone only if its deadline passed **and** the
//!   freelancer never submitted delivery. Deadlines never cause automatic
//!   refunds.
//! * The contract is not upgradeable.
#![no_std]
// Entry points take flat arguments so the generated client and SDK stay simple.
#![allow(clippy::too_many_arguments)]

mod errors;
mod events;
mod storage;
mod types;

#[cfg(test)]
mod test;

pub use errors::Error;
pub use types::*;

use soroban_sdk::{contract, contractimpl, token, Address, BytesN, Env, Vec};

use events::*;
use storage::*;

#[contract]
pub struct TrevloraEscrow;

#[contractimpl]
impl TrevloraEscrow {
    /// Deploy-time setup: sets the admin and the initial token allowlist.
    pub fn __constructor(env: Env, admin: Address, allowed_tokens: Vec<Address>) {
        set_admin(&env, &admin);
        for token in allowed_tokens.iter() {
            set_token_allowed(&env, &token, true);
        }
        bump_instance(&env);
    }

    // ------------------------------------------------------------------
    // Admin: token allowlist only
    // ------------------------------------------------------------------

    pub fn admin(env: Env) -> Address {
        get_admin(&env)
    }

    /// Start handing the admin role to `new_admin`. Nothing changes until that
    /// account calls `accept_admin`, so a mistyped address cannot lock the
    /// allowlist. Calling it again replaces the pending address.
    pub fn propose_admin(env: Env, new_admin: Address) {
        let admin = get_admin(&env);
        admin.require_auth();
        set_pending_admin(&env, &new_admin);
        bump_instance(&env);
        AdminProposed { new_admin, admin }.publish(&env);
    }

    /// Complete a handover started with `propose_admin`. Signed by the proposed admin.
    pub fn accept_admin(env: Env) -> Result<(), Error> {
        let pending = get_pending_admin(&env).ok_or(Error::NoPendingAdmin)?;
        pending.require_auth();
        let old_admin = get_admin(&env);
        set_admin(&env, &pending);
        clear_pending_admin(&env);
        bump_instance(&env);
        AdminChanged {
            new_admin: pending,
            old_admin,
        }
        .publish(&env);
        Ok(())
    }

    /// The address a handover is waiting on, if any.
    pub fn pending_admin(env: Env) -> Option<Address> {
        get_pending_admin(&env)
    }

    /// Allow or disallow a token for **new** escrows. Existing escrows are
    /// unaffected, so delisting a token can never trap funds.
    pub fn set_token_allowed(env: Env, token: Address, allowed: bool) {
        get_admin(&env).require_auth();
        set_token_allowed(&env, &token, allowed);
        bump_instance(&env);
        TokenAllowlistUpdated { token, allowed }.publish(&env);
    }

    pub fn is_token_allowed(env: Env, token: Address) -> bool {
        is_token_allowed(&env, &token)
    }

    /// Keep an escrow's storage (and the contract instance) alive. Anyone may call it, it needs
    /// no signature, and it changes nothing but expiry times, so it cannot be used to hurt a party.
    pub fn extend_ttl(env: Env, escrow_id: u64) -> Result<(), Error> {
        load_escrow(&env, escrow_id).map(|_| ())
    }

    /// Keep an allowlisted token's entry alive. Anyone may call it. A token that is not on the
    /// allowlist is left alone, so this cannot be used to re-list one. Returns whether it is listed.
    pub fn extend_token(env: Env, token: Address) -> bool {
        bump_instance(&env);
        is_token_allowed(&env, &token)
    }

    // ------------------------------------------------------------------
    // Escrow lifecycle
    // ------------------------------------------------------------------

    /// Record a new escrow agreement. Signed by the client. No funds move.
    pub fn create_escrow(
        env: Env,
        client: Address,
        freelancer: Address,
        token: Address,
        arbiter: Option<Address>,
        terms_hash: BytesN<32>,
        review_period: u64,
        milestones: Vec<MilestoneInput>,
    ) -> Result<u64, Error> {
        client.require_auth();

        if client == freelancer {
            return Err(Error::InvalidParties);
        }
        if let Some(a) = &arbiter {
            if *a == client || *a == freelancer {
                return Err(Error::InvalidParties);
            }
        }
        if !is_token_allowed(&env, &token) {
            return Err(Error::TokenNotAllowed);
        }
        if review_period > MAX_REVIEW_PERIOD {
            return Err(Error::InvalidReviewPeriod);
        }
        let count = milestones.len();
        if count == 0 || count > MAX_MILESTONES {
            return Err(Error::InvalidMilestoneCount);
        }

        let now = env.ledger().timestamp();
        let mut total: i128 = 0;
        let mut stored: Vec<Milestone> = Vec::new(&env);
        for m in milestones.iter() {
            if m.title.is_empty() || m.title.len() > MAX_TITLE_BYTES {
                return Err(Error::InvalidMilestoneTitle);
            }
            if m.amount <= 0 {
                return Err(Error::InvalidAmount);
            }
            if m.deadline != 0 && m.deadline <= now {
                return Err(Error::InvalidDeadline);
            }
            total = total.checked_add(m.amount).ok_or(Error::InvalidAmount)?;
            stored.push_back(Milestone {
                title: m.title,
                amount: m.amount,
                deadline: m.deadline,
                status: MilestoneStatus::Pending,
                submission: None,
                submitted_at: 0,
                disputed_by: None,
                disputed_at: 0,
                approvals: Vec::new(&env),
            });
        }

        let id = next_id(&env);
        let escrow = Escrow {
            id,
            client: client.clone(),
            freelancer: freelancer.clone(),
            arbiter: arbiter.clone(),
            token: token.clone(),
            terms_hash: terms_hash.clone(),
            review_period,
            total_amount: total,
            funded_amount: 0,
            released_amount: 0,
            refunded_amount: 0,
            status: EscrowStatus::Created,
            created_at: now,
            last_activity: now,
            approvers: Vec::new(&env),
            approval_threshold: 1,
            milestones: stored,
        };
        save_escrow(&env, &escrow);
        bump_instance(&env);

        EscrowCreated {
            escrow_id: id,
            client,
            freelancer,
            token,
            total_amount: total,
            arbiter,
            review_period,
            terms_hash,
        }
        .publish(&env);
        Ok(id)
    }

    /// Deposit the full escrow amount from the client into the contract.
    pub fn fund_escrow(env: Env, escrow_id: u64) -> Result<(), Error> {
        let mut escrow = load_escrow(&env, escrow_id)?;
        escrow.client.require_auth();
        if escrow.status != EscrowStatus::Created {
            return Err(Error::InvalidEscrowState);
        }

        let token = token::Client::new(&env, &escrow.token);
        let contract = env.current_contract_address();
        let before = token.balance(&contract);
        token.transfer(&escrow.client, &contract, &escrow.total_amount);
        let after = token.balance(&contract);
        // Reject fee-on-transfer or otherwise misbehaving tokens. `checked_sub` so that a token
        // reporting a nonsensical balance is refused instead of wrapping.
        if after.checked_sub(before) != Some(escrow.total_amount) {
            return Err(Error::TransferMismatch);
        }

        escrow.funded_amount = escrow.total_amount;
        escrow.status = EscrowStatus::Funded;
        escrow.last_activity = env.ledger().timestamp();
        save_escrow(&env, &escrow);

        EscrowFunded {
            escrow_id,
            amount: escrow.total_amount,
        }
        .publish(&env);
        Ok(())
    }

    /// Freelancer records delivery of a milestone. May be called again to
    /// replace a submission that is still awaiting review.
    pub fn submit_milestone(
        env: Env,
        escrow_id: u64,
        milestone: u32,
        submission: BytesN<32>,
    ) -> Result<(), Error> {
        let mut escrow = load_funded(&env, escrow_id)?;
        escrow.freelancer.require_auth();

        let mut m = get_milestone(&escrow, milestone)?;
        if !matches!(
            m.status,
            MilestoneStatus::Pending | MilestoneStatus::Submitted
        ) {
            return Err(Error::InvalidMilestoneState);
        }
        m.status = MilestoneStatus::Submitted;
        m.submission = Some(submission.clone());
        m.submitted_at = env.ledger().timestamp();
        m.approvals = Vec::new(&env);
        escrow.last_activity = m.submitted_at;
        escrow.milestones.set(milestone, m);
        save_escrow(&env, &escrow);

        MilestoneSubmitted {
            escrow_id,
            milestone,
            submission,
        }
        .publish(&env);
        Ok(())
    }

    /// Client sends a submitted milestone back for changes.
    pub fn reject_submission(env: Env, escrow_id: u64, milestone: u32) -> Result<(), Error> {
        let mut escrow = load_funded(&env, escrow_id)?;
        escrow.client.require_auth();

        let mut m = get_milestone(&escrow, milestone)?;
        if m.status != MilestoneStatus::Submitted {
            return Err(Error::InvalidMilestoneState);
        }
        m.status = MilestoneStatus::Pending;
        // Forget the rejected delivery, so that a milestone nobody ever
        // delivered acceptably can still be refunded after its deadline.
        m.submission = None;
        m.submitted_at = 0;
        m.approvals = Vec::new(&env);
        // Sending work back gives the freelancer a fresh period to respond.
        escrow.last_activity = env.ledger().timestamp();
        escrow.milestones.set(milestone, m);
        save_escrow(&env, &escrow);

        SubmissionRejected {
            escrow_id,
            milestone,
        }
        .publish(&env);
        Ok(())
    }

    /// Name the extra approvers whose approval a release needs, and how many approvals in total
    /// (the client counts as one). Signed by the client, only before funding, so the freelancer
    /// can see the rule on-chain and walk away (`cancel_escrow`) before any money is locked.
    /// `threshold` must be between 1 and `approvers.len() + 1`. No approvers with threshold 1
    /// is the ordinary escrow where the client alone approves. Approvers may never be the client,
    /// the freelancer or the arbiter, and cannot be listed twice.
    pub fn set_approvers(
        env: Env,
        escrow_id: u64,
        approvers: Vec<Address>,
        threshold: u32,
    ) -> Result<(), Error> {
        let mut escrow = load_escrow(&env, escrow_id)?;
        escrow.client.require_auth();
        if escrow.status != EscrowStatus::Created {
            return Err(Error::InvalidEscrowState);
        }
        let count = approvers.len();
        if count > MAX_APPROVERS || threshold < 1 || threshold > count + 1 {
            return Err(Error::InvalidApprovers);
        }
        for (i, a) in approvers.iter().enumerate() {
            if a == escrow.client || a == escrow.freelancer || escrow.arbiter.as_ref() == Some(&a) {
                return Err(Error::InvalidApprovers);
            }
            if approvers.first_index_of(&a) != Some(i as u32) {
                return Err(Error::InvalidApprovers);
            }
        }
        escrow.approvers = approvers.clone();
        escrow.approval_threshold = threshold;
        save_escrow(&env, &escrow);

        ApproversSet {
            escrow_id,
            approvers,
            threshold,
        }
        .publish(&env);
        Ok(())
    }

    /// Client approves a submitted milestone. With no extra approvers this pays the freelancer in
    /// the same transaction. Otherwise it records the client's approval, and the milestone is paid
    /// once `approval_threshold` approvals are in. `expected_submission` is the
    /// delivery the client reviewed: if the freelancer replaced it in the
    /// meantime the call fails with `SubmissionMismatch` instead of paying for
    /// work the client never saw.
    pub fn approve_milestone(
        env: Env,
        escrow_id: u64,
        milestone: u32,
        expected_submission: BytesN<32>,
    ) -> Result<(), Error> {
        let mut escrow = load_funded(&env, escrow_id)?;
        escrow.client.require_auth();
        check_submission(&escrow, milestone, &expected_submission)?;
        let client = escrow.client.clone();
        record_approval(&env, &mut escrow, milestone, client)
    }

    /// One of the escrow's extra approvers approves a submitted milestone. Same checks as
    /// `approve_milestone`; pays once enough approvals are in.
    pub fn co_approve_milestone(
        env: Env,
        escrow_id: u64,
        milestone: u32,
        approver: Address,
        expected_submission: BytesN<32>,
    ) -> Result<(), Error> {
        approver.require_auth();
        let mut escrow = load_funded(&env, escrow_id)?;
        if !escrow.approvers.contains(&approver) {
            return Err(Error::Unauthorized);
        }
        check_submission(&escrow, milestone, &expected_submission)?;
        record_approval(&env, &mut escrow, milestone, approver)
    }

    /// Freelancer claims payment for a submitted milestone once the escrow's
    /// review period has passed without the client approving, rejecting or
    /// disputing it. Only works if the client set a review period at creation.
    pub fn claim_auto_approval(
        env: Env,
        escrow_id: u64,
        milestone: u32,
        expected_submission: BytesN<32>,
    ) -> Result<(), Error> {
        let mut escrow = load_funded(&env, escrow_id)?;
        escrow.freelancer.require_auth();
        if escrow.review_period == 0 {
            return Err(Error::AutoApprovalDisabled);
        }
        let m = get_milestone(&escrow, milestone)?;
        if m.status != MilestoneStatus::Submitted {
            return Err(Error::InvalidMilestoneState);
        }
        check_submission(&escrow, milestone, &expected_submission)?;
        let due = m
            .submitted_at
            .checked_add(escrow.review_period)
            .ok_or(Error::InvalidReviewPeriod)?;
        if env.ledger().timestamp() < due {
            return Err(Error::ReviewPeriodNotElapsed);
        }
        MilestoneAutoApproved {
            escrow_id,
            milestone,
        }
        .publish(&env);
        release_milestone(&env, &mut escrow, milestone)
    }

    /// Client reclaims a milestone whose deadline has passed without any
    /// delivery being submitted.
    pub fn claim_refund(env: Env, escrow_id: u64, milestone: u32) -> Result<(), Error> {
        let mut escrow = load_funded(&env, escrow_id)?;
        escrow.client.require_auth();

        let mut m = get_milestone(&escrow, milestone)?;
        if m.status != MilestoneStatus::Pending || m.submission.is_some() {
            return Err(Error::InvalidMilestoneState);
        }
        if m.deadline == 0 || env.ledger().timestamp() <= m.deadline {
            return Err(Error::DeadlineNotReached);
        }
        let amount = m.amount;
        m.status = MilestoneStatus::Refunded;
        escrow.milestones.set(milestone, m);
        let client = escrow.client.clone();
        pay(&env, &mut escrow, &client, amount, false)?;

        MilestoneRefunded {
            escrow_id,
            milestone,
            amount,
        }
        .publish(&env);
        finish_if_done(&env, &mut escrow);
        save_escrow(&env, &escrow);
        Ok(())
    }

    /// Client takes back a milestone the freelancer never delivered, once the freelancer has done
    /// nothing for `INACTIVITY_PERIOD` (30 days). Unlike `claim_refund` it needs no deadline. It
    /// never touches a submitted or disputed milestone, so it cannot be used to dodge paying for
    /// delivered work.
    pub fn claim_inactive_refund(env: Env, escrow_id: u64, milestone: u32) -> Result<(), Error> {
        let mut escrow = load_funded(&env, escrow_id)?;
        escrow.client.require_auth();

        let mut m = get_milestone(&escrow, milestone)?;
        if m.status != MilestoneStatus::Pending || m.submission.is_some() {
            return Err(Error::InvalidMilestoneState);
        }
        let due = escrow
            .last_activity
            .checked_add(INACTIVITY_PERIOD)
            .ok_or(Error::InvalidAmount)?;
        if env.ledger().timestamp() < due {
            return Err(Error::InactivityPeriodNotElapsed);
        }
        let amount = m.amount;
        m.status = MilestoneStatus::Refunded;
        escrow.milestones.set(milestone, m);
        let client = escrow.client.clone();
        pay(&env, &mut escrow, &client, amount, false)?;

        MilestoneRefunded {
            escrow_id,
            milestone,
            amount,
        }
        .publish(&env);
        finish_if_done(&env, &mut escrow);
        save_escrow(&env, &escrow);
        Ok(())
    }

    /// Client or freelancer freezes a milestone that is not yet settled.
    pub fn raise_dispute(
        env: Env,
        escrow_id: u64,
        milestone: u32,
        caller: Address,
    ) -> Result<(), Error> {
        caller.require_auth();
        let mut escrow = load_funded(&env, escrow_id)?;
        if caller != escrow.client && caller != escrow.freelancer {
            return Err(Error::Unauthorized);
        }

        let mut m = get_milestone(&escrow, milestone)?;
        if !matches!(
            m.status,
            MilestoneStatus::Pending | MilestoneStatus::Submitted
        ) {
            return Err(Error::InvalidMilestoneState);
        }
        m.status = MilestoneStatus::Disputed;
        m.disputed_by = Some(caller.clone());
        m.disputed_at = env.ledger().timestamp();
        escrow.milestones.set(milestone, m);
        save_escrow(&env, &escrow);

        DisputeRaised {
            escrow_id,
            milestone,
            raised_by: caller,
        }
        .publish(&env);
        Ok(())
    }

    /// Settle a disputed milestone by sending `to_freelancer` to the freelancer
    /// and the rest of the milestone amount to the client.
    ///
    /// * The client may only resolve by paying the freelancer in full.
    /// * The freelancer may only resolve by refunding the client in full.
    /// * The arbiter (if one was agreed) may choose any split.
    pub fn resolve_dispute(
        env: Env,
        escrow_id: u64,
        milestone: u32,
        caller: Address,
        to_freelancer: i128,
    ) -> Result<(), Error> {
        caller.require_auth();
        let mut escrow = load_funded(&env, escrow_id)?;

        let mut m = get_milestone(&escrow, milestone)?;
        if m.status != MilestoneStatus::Disputed {
            return Err(Error::InvalidMilestoneState);
        }
        if to_freelancer < 0 || to_freelancer > m.amount {
            return Err(Error::InvalidResolution);
        }
        let is_arbiter = escrow.arbiter.as_ref() == Some(&caller);
        if caller == escrow.client {
            if to_freelancer != m.amount {
                return Err(Error::InvalidResolution);
            }
        } else if caller == escrow.freelancer {
            if to_freelancer != 0 {
                return Err(Error::InvalidResolution);
            }
        } else if !is_arbiter {
            return Err(Error::Unauthorized);
        }

        let to_client = m.amount - to_freelancer;
        m.status = MilestoneStatus::Resolved;
        escrow.milestones.set(milestone, m);
        let (client, freelancer) = (escrow.client.clone(), escrow.freelancer.clone());
        pay(&env, &mut escrow, &freelancer, to_freelancer, true)?;
        pay(&env, &mut escrow, &client, to_client, false)?;

        DisputeResolved {
            escrow_id,
            milestone,
            resolved_by: caller,
            to_freelancer,
            to_client,
        }
        .publish(&env);
        finish_if_done(&env, &mut escrow);
        save_escrow(&env, &escrow);
        Ok(())
    }

    /// End a dispute nobody resolved within `DISPUTE_TIMEOUT` (14 days) by splitting the milestone
    /// evenly. If the amount is odd, the extra unit goes to the client. The client, the freelancer
    /// or the arbiter may call it. Until it is called the usual `resolve_dispute` rules still apply,
    /// so an arbiter who answers late can still decide.
    pub fn resolve_expired_dispute(
        env: Env,
        escrow_id: u64,
        milestone: u32,
        caller: Address,
    ) -> Result<(), Error> {
        caller.require_auth();
        let mut escrow = load_funded(&env, escrow_id)?;
        let is_arbiter = escrow.arbiter.as_ref() == Some(&caller);
        if caller != escrow.client && caller != escrow.freelancer && !is_arbiter {
            return Err(Error::Unauthorized);
        }

        let mut m = get_milestone(&escrow, milestone)?;
        if m.status != MilestoneStatus::Disputed {
            return Err(Error::InvalidMilestoneState);
        }
        let due = m
            .disputed_at
            .checked_add(DISPUTE_TIMEOUT)
            .ok_or(Error::InvalidAmount)?;
        if env.ledger().timestamp() < due {
            return Err(Error::DisputeTimeoutNotElapsed);
        }

        let to_freelancer = m.amount / 2;
        let to_client = m.amount - to_freelancer;
        m.status = MilestoneStatus::Resolved;
        escrow.milestones.set(milestone, m);
        let (client, freelancer) = (escrow.client.clone(), escrow.freelancer.clone());
        pay(&env, &mut escrow, &freelancer, to_freelancer, true)?;
        pay(&env, &mut escrow, &client, to_client, false)?;

        DisputeResolved {
            escrow_id,
            milestone,
            resolved_by: caller,
            to_freelancer,
            to_client,
        }
        .publish(&env);
        finish_if_done(&env, &mut escrow);
        save_escrow(&env, &escrow);
        Ok(())
    }

    /// Cancel an escrow.
    ///
    /// * Before funding: either the client or the freelancer may cancel.
    /// * After funding: only the freelancer may cancel. All `Pending` and
    ///   `Submitted` milestones are refunded to the client. Not allowed while
    ///   any milestone is disputed.
    /// * Nobody else, including the arbiter and the admin, can cancel.
    pub fn cancel_escrow(env: Env, escrow_id: u64, caller: Address) -> Result<(), Error> {
        caller.require_auth();
        let mut escrow = load_escrow(&env, escrow_id)?;

        match escrow.status {
            EscrowStatus::Created => {
                if caller != escrow.client && caller != escrow.freelancer {
                    return Err(Error::Unauthorized);
                }
            }
            EscrowStatus::Funded => {
                if caller != escrow.freelancer {
                    return Err(Error::Unauthorized);
                }
            }
            _ => return Err(Error::InvalidEscrowState),
        }

        let mut refund: i128 = 0;
        if escrow.status == EscrowStatus::Funded {
            let mut updated = escrow.milestones.clone();
            for (i, mut m) in escrow.milestones.iter().enumerate() {
                match m.status {
                    MilestoneStatus::Disputed => return Err(Error::InvalidMilestoneState),
                    MilestoneStatus::Pending | MilestoneStatus::Submitted => {
                        refund += m.amount;
                        m.status = MilestoneStatus::Refunded;
                        updated.set(i as u32, m);
                    }
                    _ => {}
                }
            }
            escrow.milestones = updated;
            let client = escrow.client.clone();
            pay(&env, &mut escrow, &client, refund, false)?;
        }

        escrow.status = EscrowStatus::Cancelled;
        save_escrow(&env, &escrow);

        EscrowCancelled {
            escrow_id,
            refunded: refund,
        }
        .publish(&env);
        Ok(())
    }

    // ------------------------------------------------------------------
    // Views
    // ------------------------------------------------------------------

    pub fn get_escrow(env: Env, escrow_id: u64) -> Result<Escrow, Error> {
        load_escrow(&env, escrow_id)
    }

    pub fn get_milestone(env: Env, escrow_id: u64, milestone: u32) -> Result<Milestone, Error> {
        get_milestone(&load_escrow(&env, escrow_id)?, milestone)
    }

    /// Number of escrows ever created (ids are `1..=escrow_count`).
    pub fn escrow_count(env: Env) -> u64 {
        env.storage()
            .instance()
            .get::<_, u64>(&DataKey::NextId)
            .unwrap_or(1)
            - 1
    }
}

// ----------------------------------------------------------------------
// Internal helpers
// ----------------------------------------------------------------------

fn load_funded(env: &Env, escrow_id: u64) -> Result<Escrow, Error> {
    let escrow = load_escrow(env, escrow_id)?;
    if escrow.status != EscrowStatus::Funded {
        return Err(Error::InvalidEscrowState);
    }
    Ok(escrow)
}

fn get_milestone(escrow: &Escrow, index: u32) -> Result<Milestone, Error> {
    escrow.milestones.get(index).ok_or(Error::MilestoneNotFound)
}

/// Fail unless `expected` is the milestone's current submission.
fn check_submission(escrow: &Escrow, milestone: u32, expected: &BytesN<32>) -> Result<(), Error> {
    let m = get_milestone(escrow, milestone)?;
    if m.status == MilestoneStatus::Submitted && m.submission.as_ref() != Some(expected) {
        return Err(Error::SubmissionMismatch);
    }
    Ok(())
}

/// Transfer `amount` out of the escrow, updating its accounting. Refuses to
/// pay more than the escrow still holds.
fn pay(
    env: &Env,
    escrow: &mut Escrow,
    to: &Address,
    amount: i128,
    is_release: bool,
) -> Result<(), Error> {
    if amount == 0 {
        return Ok(());
    }
    if amount < 0 || amount > escrow.remaining() {
        return Err(Error::InvalidAmount);
    }
    if is_release {
        escrow.released_amount += amount;
    } else {
        escrow.refunded_amount += amount;
    }
    token::Client::new(env, &escrow.token).transfer(&env.current_contract_address(), to, &amount);
    Ok(())
}

/// Count `who`'s approval of the milestone's current submission, and pay it if that makes the
/// threshold. Callers have already checked who `who` is.
fn record_approval(
    env: &Env,
    escrow: &mut Escrow,
    milestone: u32,
    who: Address,
) -> Result<(), Error> {
    let mut m = get_milestone(escrow, milestone)?;
    if m.status != MilestoneStatus::Submitted {
        return Err(Error::InvalidMilestoneState);
    }
    if m.approvals.contains(&who) {
        return Err(Error::AlreadyApproved);
    }
    m.approvals.push_back(who.clone());
    let approvals = m.approvals.len();
    escrow.milestones.set(milestone, m);
    if approvals >= escrow.approval_threshold {
        return release_milestone(env, escrow, milestone);
    }
    save_escrow(env, escrow);
    ApprovalRecorded {
        escrow_id: escrow.id,
        milestone,
        approver: who,
        approvals,
        needed: escrow.approval_threshold,
    }
    .publish(env);
    Ok(())
}

/// Pay a `Submitted` milestone to the freelancer and persist the escrow.
/// Callers are responsible for authorization.
fn release_milestone(env: &Env, escrow: &mut Escrow, milestone: u32) -> Result<(), Error> {
    let mut m = get_milestone(escrow, milestone)?;
    if m.status != MilestoneStatus::Submitted {
        return Err(Error::InvalidMilestoneState);
    }
    let amount = m.amount;
    m.status = MilestoneStatus::Released;
    escrow.milestones.set(milestone, m);
    let freelancer = escrow.freelancer.clone();
    pay(env, escrow, &freelancer, amount, true)?;

    MilestoneReleased {
        escrow_id: escrow.id,
        milestone,
        amount,
    }
    .publish(env);
    finish_if_done(env, escrow);
    save_escrow(env, escrow);
    Ok(())
}

/// Mark the escrow completed once every milestone is settled. Called after the
/// milestone's own event so `escrow_completed` is always the last event.
fn finish_if_done(env: &Env, escrow: &mut Escrow) {
    if escrow.milestones.iter().all(|m| m.status.is_terminal()) {
        escrow.status = EscrowStatus::Completed;
        EscrowCompleted {
            escrow_id: escrow.id,
        }
        .publish(env);
    }
}
