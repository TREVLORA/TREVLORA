#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    vec, Address, BytesN, Env, String,
};

struct Setup<'a> {
    env: Env,
    escrow: TrevloraEscrowClient<'a>,
    token: TokenClient<'a>,
    client: Address,
    freelancer: Address,
    arbiter: Address,
    admin: Address,
}

fn setup<'a>() -> Setup<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 1_000);

    let admin = Address::generate(&env);
    let issuer = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(issuer);
    let token_id = sac.address();

    let contract_id = env.register(
        TrevloraEscrow,
        (admin.clone(), vec![&env, token_id.clone()]),
    );
    let escrow = TrevloraEscrowClient::new(&env, &contract_id);

    let client = Address::generate(&env);
    let freelancer = Address::generate(&env);
    let arbiter = Address::generate(&env);
    StellarAssetClient::new(&env, &token_id).mint(&client, &10_000);

    Setup {
        token: TokenClient::new(&env, &token_id),
        env,
        escrow,
        client,
        freelancer,
        arbiter,
        admin,
    }
}

fn hash(env: &Env, n: u8) -> BytesN<32> {
    BytesN::from_array(env, &[n; 32])
}

fn ms(env: &Env, title: &str, amount: i128, deadline: u64) -> MilestoneInput {
    MilestoneInput {
        title: String::from_str(env, title),
        amount,
        deadline,
    }
}

/// The README example: $500 over three milestones.
/// The submission an honest caller would name: the milestone's current one, or
/// an all-zero hash when there is none (or no such milestone).
fn cur(s: &Setup, id: &u64, milestone: &u32) -> BytesN<32> {
    match s.escrow.try_get_milestone(id, milestone) {
        Ok(Ok(m)) => m.submission.unwrap_or_else(|| hash(&s.env, 0)),
        _ => hash(&s.env, 0),
    }
}

fn create_500(s: &Setup) -> u64 {
    let e = &s.env;
    s.escrow.create_escrow(
        &s.client,
        &s.freelancer,
        &s.token.address,
        &Some(s.arbiter.clone()),
        &hash(e, 0),
        &0u64,
        &vec![
            e,
            ms(e, "Website design", 100, 5_000),
            ms(e, "Frontend development", 200, 0),
            ms(e, "Final delivery", 200, 0),
        ],
    )
}

fn assert_invariant(s: &Setup, id: u64) {
    let esc = s.escrow.get_escrow(&id);
    assert_eq!(
        esc.funded_amount,
        esc.released_amount + esc.refunded_amount + esc.remaining()
    );
    assert!(esc.remaining() >= 0);
}

#[test]
fn happy_path_three_milestones() {
    let s = setup();
    let id = create_500(&s);
    assert_eq!(id, 1);
    assert_eq!(s.escrow.escrow_count(), 1);
    assert_eq!(s.escrow.get_escrow(&id).status, EscrowStatus::Created);

    s.escrow.fund_escrow(&id);
    assert_eq!(s.token.balance(&s.client), 9_500);
    assert_eq!(s.token.balance(&s.escrow.address), 500);

    for (i, amount) in [(0u32, 100i128), (1, 200), (2, 200)] {
        let before = s.token.balance(&s.freelancer);
        s.escrow
            .submit_milestone(&id, &i, &hash(&s.env, i as u8 + 1));
        s.escrow.approve_milestone(&id, &i, &cur(&s, &id, &i));
        assert_eq!(s.token.balance(&s.freelancer), before + amount);
        assert_invariant(&s, id);
    }

    let esc = s.escrow.get_escrow(&id);
    assert_eq!(esc.status, EscrowStatus::Completed);
    assert_eq!(esc.released_amount, 500);
    assert_eq!(s.token.balance(&s.freelancer), 500);
    assert_eq!(s.token.balance(&s.escrow.address), 0);
}

#[test]
fn only_client_can_fund_and_approve_only_freelancer_submits() {
    let s = setup();
    let id = create_500(&s);

    s.escrow.fund_escrow(&id);
    assert_eq!(
        s.env.auths()[0].0,
        s.client,
        "fund_escrow must require the client's signature"
    );

    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    assert_eq!(s.env.auths()[0].0, s.freelancer);

    s.escrow.approve_milestone(&id, &0, &cur(&s, &id, &0));
    assert_eq!(s.env.auths()[0].0, s.client);
}

#[test]
#[should_panic]
fn approve_without_client_auth_fails() {
    let s = setup();
    let id = create_500(&s);
    s.escrow.fund_escrow(&id);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    s.env.set_auths(&[]); // nobody signs
    s.escrow.approve_milestone(&id, &0, &cur(&s, &id, &0));
}

#[test]
fn cannot_pay_milestone_twice() {
    let s = setup();
    let id = create_500(&s);
    s.escrow.fund_escrow(&id);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    s.escrow.approve_milestone(&id, &0, &cur(&s, &id, &0));

    assert_eq!(
        s.escrow.try_approve_milestone(&id, &0, &cur(&s, &id, &0)),
        Err(Ok(Error::InvalidMilestoneState))
    );
    assert_eq!(
        s.escrow.try_submit_milestone(&id, &0, &hash(&s.env, 9)),
        Err(Ok(Error::InvalidMilestoneState))
    );
    assert_eq!(s.token.balance(&s.freelancer), 100);
}

#[test]
fn cannot_approve_unsubmitted_or_unfunded() {
    let s = setup();
    let id = create_500(&s);
    assert_eq!(
        s.escrow.try_submit_milestone(&id, &0, &hash(&s.env, 1)),
        Err(Ok(Error::InvalidEscrowState))
    );
    s.escrow.fund_escrow(&id);
    assert_eq!(
        s.escrow.try_approve_milestone(&id, &0, &cur(&s, &id, &0)),
        Err(Ok(Error::InvalidMilestoneState))
    );
    assert_eq!(
        s.escrow.try_approve_milestone(&id, &7, &cur(&s, &id, &7)),
        Err(Ok(Error::MilestoneNotFound))
    );
    assert_eq!(
        s.escrow.try_fund_escrow(&id),
        Err(Ok(Error::InvalidEscrowState))
    );
}

#[test]
fn create_validation() {
    let s = setup();
    let e = &s.env;
    let t = &s.token.address;
    let good = vec![e, ms(e, "a", 10, 0)];

    // same party
    assert_eq!(
        s.escrow
            .try_create_escrow(&s.client, &s.client, t, &None, &hash(e, 0), &0u64, &good),
        Err(Ok(Error::InvalidParties))
    );
    // arbiter is a party
    assert_eq!(
        s.escrow.try_create_escrow(
            &s.client,
            &s.freelancer,
            t,
            &Some(s.client.clone()),
            &hash(e, 0),
            &0u64,
            &good
        ),
        Err(Ok(Error::InvalidParties))
    );
    // token not allowlisted
    let other = e
        .register_stellar_asset_contract_v2(Address::generate(e))
        .address();
    assert_eq!(
        s.escrow.try_create_escrow(
            &s.client,
            &s.freelancer,
            &other,
            &None,
            &hash(e, 0),
            &0u64,
            &good
        ),
        Err(Ok(Error::TokenNotAllowed))
    );
    // zero / negative amounts
    for bad in [0i128, -5] {
        assert_eq!(
            s.escrow.try_create_escrow(
                &s.client,
                &s.freelancer,
                t,
                &None,
                &hash(e, 0),
                &0u64,
                &vec![e, ms(e, "a", bad, 0)]
            ),
            Err(Ok(Error::InvalidAmount))
        );
    }
    // overflow
    assert_eq!(
        s.escrow.try_create_escrow(
            &s.client,
            &s.freelancer,
            t,
            &None,
            &hash(e, 0),
            &0u64,
            &vec![e, ms(e, "a", i128::MAX, 0), ms(e, "b", 1, 0)]
        ),
        Err(Ok(Error::InvalidAmount))
    );
    // empty / too many milestones
    assert_eq!(
        s.escrow.try_create_escrow(
            &s.client,
            &s.freelancer,
            t,
            &None,
            &hash(e, 0),
            &0u64,
            &vec![e]
        ),
        Err(Ok(Error::InvalidMilestoneCount))
    );
    let mut many = vec![e];
    for _ in 0..=MAX_MILESTONES {
        many.push_back(ms(e, "x", 1, 0));
    }
    assert_eq!(
        s.escrow.try_create_escrow(
            &s.client,
            &s.freelancer,
            t,
            &None,
            &hash(e, 0),
            &0u64,
            &many
        ),
        Err(Ok(Error::InvalidMilestoneCount))
    );
    // review period over the 90-day maximum
    assert_eq!(
        s.escrow.try_create_escrow(
            &s.client,
            &s.freelancer,
            t,
            &None,
            &hash(e, 0),
            &(MAX_REVIEW_PERIOD + 1),
            &good
        ),
        Err(Ok(Error::InvalidReviewPeriod))
    );
    // deadline in the past
    assert_eq!(
        s.escrow.try_create_escrow(
            &s.client,
            &s.freelancer,
            t,
            &None,
            &hash(e, 0),
            &0u64,
            &vec![e, ms(e, "a", 1, 500)]
        ),
        Err(Ok(Error::InvalidDeadline))
    );
}

#[test]
fn insufficient_balance_cannot_fund() {
    let s = setup();
    let e = &s.env;
    let id = s.escrow.create_escrow(
        &s.client,
        &s.freelancer,
        &s.token.address,
        &None,
        &hash(e, 0),
        &0u64,
        &vec![e, ms(e, "big", 1_000_000, 0)],
    );
    assert!(s.escrow.try_fund_escrow(&id).is_err());
    assert_eq!(s.escrow.get_escrow(&id).status, EscrowStatus::Created);
    assert_eq!(s.token.balance(&s.client), 10_000);
}

#[test]
fn reject_then_resubmit() {
    let s = setup();
    let id = create_500(&s);
    s.escrow.fund_escrow(&id);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    s.escrow.reject_submission(&id, &0);
    let m = s.escrow.get_milestone(&id, &0);
    assert_eq!(m.status, MilestoneStatus::Pending);
    assert_eq!(
        s.escrow.try_approve_milestone(&id, &0, &cur(&s, &id, &0)),
        Err(Ok(Error::InvalidMilestoneState))
    );
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 2));
    assert_eq!(
        s.escrow.get_milestone(&id, &0).submission,
        Some(hash(&s.env, 2))
    );
    s.escrow.approve_milestone(&id, &0, &cur(&s, &id, &0));
    assert_eq!(s.token.balance(&s.freelancer), 100);
}

#[test]
fn disputed_milestone_blocks_normal_settlement() {
    let s = setup();
    let id = create_500(&s);
    s.escrow.fund_escrow(&id);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    s.escrow.raise_dispute(&id, &0, &s.client);

    assert_eq!(
        s.escrow.try_approve_milestone(&id, &0, &cur(&s, &id, &0)),
        Err(Ok(Error::InvalidMilestoneState))
    );
    assert_eq!(
        s.escrow.try_reject_submission(&id, &0),
        Err(Ok(Error::InvalidMilestoneState))
    );
    assert_eq!(
        s.escrow.try_submit_milestone(&id, &0, &hash(&s.env, 2)),
        Err(Ok(Error::InvalidMilestoneState))
    );
    s.env.ledger().with_mut(|l| l.timestamp = 10_000);
    assert_eq!(
        s.escrow.try_claim_refund(&id, &0),
        Err(Ok(Error::InvalidMilestoneState))
    );
    assert_eq!(
        s.escrow.try_cancel_escrow(&id, &s.freelancer),
        Err(Ok(Error::InvalidMilestoneState))
    );
    // Strangers cannot raise disputes.
    let stranger = Address::generate(&s.env);
    assert_eq!(
        s.escrow.try_raise_dispute(&id, &1, &stranger),
        Err(Ok(Error::Unauthorized))
    );
}

#[test]
fn dispute_resolution_rules() {
    let s = setup();
    let id = create_500(&s);
    s.escrow.fund_escrow(&id);
    for i in 0..3u32 {
        s.escrow.raise_dispute(&id, &i, &s.freelancer);
    }

    // Client may only concede in full.
    assert_eq!(
        s.escrow.try_resolve_dispute(&id, &0, &s.client, &50),
        Err(Ok(Error::InvalidResolution))
    );
    s.escrow.resolve_dispute(&id, &0, &s.client, &100);
    assert_eq!(s.token.balance(&s.freelancer), 100);

    // Freelancer may only concede in full.
    assert_eq!(
        s.escrow.try_resolve_dispute(&id, &1, &s.freelancer, &200),
        Err(Ok(Error::InvalidResolution))
    );
    s.escrow.resolve_dispute(&id, &1, &s.freelancer, &0);
    assert_eq!(s.token.balance(&s.client), 9_500 + 200);

    // Strangers and the admin cannot resolve.
    let stranger = Address::generate(&s.env);
    assert_eq!(
        s.escrow.try_resolve_dispute(&id, &2, &stranger, &200),
        Err(Ok(Error::Unauthorized))
    );
    assert_eq!(
        s.escrow.try_resolve_dispute(&id, &2, &s.admin, &200),
        Err(Ok(Error::Unauthorized))
    );
    // Arbiter can split, but never more than the milestone.
    assert_eq!(
        s.escrow.try_resolve_dispute(&id, &2, &s.arbiter, &201),
        Err(Ok(Error::InvalidResolution))
    );
    s.escrow.resolve_dispute(&id, &2, &s.arbiter, &120);

    assert_eq!(s.token.balance(&s.freelancer), 100 + 120);
    assert_eq!(s.token.balance(&s.client), 9_500 + 200 + 80);
    let esc = s.escrow.get_escrow(&id);
    assert_eq!(esc.status, EscrowStatus::Completed);
    assert_eq!(esc.released_amount, 220);
    assert_eq!(esc.refunded_amount, 280);
    assert_invariant(&s, id);
    assert_eq!(s.token.balance(&s.escrow.address), 0);
}

#[test]
fn refund_requires_passed_deadline_and_no_submission() {
    let s = setup();
    let id = create_500(&s);
    s.escrow.fund_escrow(&id);

    // Deadline not yet reached.
    assert_eq!(
        s.escrow.try_claim_refund(&id, &0),
        Err(Ok(Error::DeadlineNotReached))
    );
    // No deadline set.
    s.env.ledger().with_mut(|l| l.timestamp = 6_000);
    assert_eq!(
        s.escrow.try_claim_refund(&id, &1),
        Err(Ok(Error::DeadlineNotReached))
    );

    s.escrow.claim_refund(&id, &0);
    assert_eq!(s.token.balance(&s.client), 9_600);
    assert_eq!(
        s.escrow.get_milestone(&id, &0).status,
        MilestoneStatus::Refunded
    );
    assert_invariant(&s, id);
}

#[test]
fn late_submission_blocks_refund() {
    let s = setup();
    let id = create_500(&s);
    s.escrow.fund_escrow(&id);
    s.env.ledger().with_mut(|l| l.timestamp = 6_000);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    assert_eq!(
        s.escrow.try_claim_refund(&id, &0),
        Err(Ok(Error::InvalidMilestoneState))
    );
    // Once the client rejects it, nothing acceptable was delivered and the refund works.
    s.escrow.reject_submission(&id, &0);
    s.escrow.claim_refund(&id, &0);
}

#[test]
fn cancel_rules() {
    let s = setup();
    // Unfunded: client may cancel.
    let id = create_500(&s);
    s.escrow.cancel_escrow(&id, &s.client);
    assert_eq!(s.escrow.get_escrow(&id).status, EscrowStatus::Cancelled);
    assert_eq!(
        s.escrow.try_fund_escrow(&id),
        Err(Ok(Error::InvalidEscrowState))
    );

    // Funded: the client alone cannot pull funds back.
    let id = create_500(&s);
    s.escrow.fund_escrow(&id);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    s.escrow.approve_milestone(&id, &0, &cur(&s, &id, &0));
    assert_eq!(
        s.escrow.try_cancel_escrow(&id, &s.client),
        Err(Ok(Error::Unauthorized))
    );

    // The freelancer can withdraw; unpaid milestones return to the client.
    s.escrow.cancel_escrow(&id, &s.freelancer);
    let esc = s.escrow.get_escrow(&id);
    assert_eq!(esc.status, EscrowStatus::Cancelled);
    assert_eq!(esc.released_amount, 100);
    assert_eq!(esc.refunded_amount, 400);
    assert_eq!(s.token.balance(&s.client), 10_000 - 100);
    assert_eq!(s.token.balance(&s.escrow.address), 0);
    assert_invariant(&s, id);
    assert_eq!(
        s.escrow.try_cancel_escrow(&id, &s.freelancer),
        Err(Ok(Error::InvalidEscrowState))
    );
}

#[test]
fn cancel_permissions_before_and_after_funding() {
    let s = setup();
    let stranger = Address::generate(&s.env);

    // Unfunded: either party may cancel, nobody else.
    let id = create_500(&s);
    assert_eq!(
        s.escrow.try_cancel_escrow(&id, &stranger),
        Err(Ok(Error::Unauthorized))
    );
    s.escrow.cancel_escrow(&id, &s.freelancer);
    assert_eq!(s.escrow.get_escrow(&id).status, EscrowStatus::Cancelled);

    // Funded: only the freelancer. Neither the client nor a stranger can.
    let id = create_500(&s);
    s.escrow.fund_escrow(&id);
    for who in [&s.client, &stranger] {
        assert_eq!(
            s.escrow.try_cancel_escrow(&id, who),
            Err(Ok(Error::Unauthorized))
        );
    }
    assert_eq!(s.escrow.get_escrow(&id).status, EscrowStatus::Funded);
    s.escrow.cancel_escrow(&id, &s.freelancer);
    assert_eq!(s.token.balance(&s.client), 10_000);
    assert_invariant(&s, id);
}

#[test]
fn escrows_are_isolated() {
    let s = setup();
    let a = create_500(&s);
    let b = create_500(&s);
    s.escrow.fund_escrow(&a);
    s.escrow.fund_escrow(&b);
    s.escrow.submit_milestone(&a, &0, &hash(&s.env, 1));
    s.escrow.approve_milestone(&a, &0, &cur(&s, &a, &0));
    assert_eq!(s.escrow.get_escrow(&b).released_amount, 0);
    assert_eq!(s.token.balance(&s.escrow.address), 900);
}

#[test]
fn admin_manages_allowlist_only() {
    let s = setup();
    let e = &s.env;
    let new_token = e
        .register_stellar_asset_contract_v2(Address::generate(e))
        .address();
    assert!(!s.escrow.is_token_allowed(&new_token));
    s.escrow.set_token_allowed(&new_token, &true);
    assert_eq!(e.auths()[0].0, s.admin);
    assert!(s.escrow.is_token_allowed(&new_token));

    // Delisting does not affect existing escrows.
    let id = create_500(&s);
    s.escrow.set_token_allowed(&s.token.address, &false);
    s.escrow.fund_escrow(&id);
    s.escrow.submit_milestone(&id, &0, &hash(e, 1));
    s.escrow.approve_milestone(&id, &0, &cur(&s, &id, &0));
    assert_eq!(s.token.balance(&s.freelancer), 100);
}

/// Pseudo-random sequences of actions must always preserve
/// funded == released + refunded + remaining, and the contract's token
/// balance must equal the sum of all escrows' remaining amounts.
#[test]
fn accounting_invariant_random_sequences() {
    let mut auto_claims = 0u32;
    for seed in 0u64..200 {
        let s = setup();
        let e = &s.env;
        let mut rng = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        let mut next = |n: u64| {
            rng = rng
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            (rng >> 33) % n
        };

        let mut ids = std::vec::Vec::new();
        for _ in 0..3 {
            let count = 1 + next(4) as u32;
            let mut list = vec![e];
            for i in 0..count {
                list.push_back(ms(
                    e,
                    "m",
                    1 + next(300) as i128,
                    if i % 2 == 0 { 2_000 } else { 0 },
                ));
            }
            let id = s.escrow.create_escrow(
                &s.client,
                &s.freelancer,
                &s.token.address,
                &Some(s.arbiter.clone()),
                &hash(e, 0),
                &(if next(2) == 0 { 0 } else { 500 }),
                &list,
            );
            let _ = s.escrow.try_fund_escrow(&id);
            ids.push(id);
        }

        for step in 0..40 {
            if step == 20 {
                e.ledger().with_mut(|l| l.timestamp = 3_000);
            }
            let id = ids[next(ids.len() as u64) as usize];
            let mi = next(5) as u32;
            let _ = match next(9) {
                0 => s
                    .escrow
                    .try_submit_milestone(&id, &mi, &hash(e, 1))
                    .map(|_| ())
                    .map_err(|_| ()),
                1 => s
                    .escrow
                    .try_approve_milestone(&id, &mi, &cur(&s, &id, &mi))
                    .map(|_| ())
                    .map_err(|_| ()),
                2 => s
                    .escrow
                    .try_reject_submission(&id, &mi)
                    .map(|_| ())
                    .map_err(|_| ()),
                3 => s
                    .escrow
                    .try_claim_refund(&id, &mi)
                    .map(|_| ())
                    .map_err(|_| ()),
                4 => s
                    .escrow
                    .try_raise_dispute(&id, &mi, &s.client)
                    .map(|_| ())
                    .map_err(|_| ()),
                5 => {
                    let amt = next(301) as i128;
                    s.escrow
                        .try_resolve_dispute(&id, &mi, &s.arbiter, &amt)
                        .map(|_| ())
                        .map_err(|_| ())
                }
                6 => s
                    .escrow
                    .try_cancel_escrow(&id, &s.freelancer)
                    .map(|_| ())
                    .map_err(|_| ()),
                7 => {
                    let r = s
                        .escrow
                        .try_claim_auto_approval(&id, &mi, &cur(&s, &id, &mi));
                    if matches!(r, Ok(Ok(()))) {
                        auto_claims += 1;
                    }
                    r.map(|_| ()).map_err(|_| ())
                }
                _ => s
                    .escrow
                    .try_submit_milestone(&id, &mi, &hash(e, 2))
                    .map(|_| ())
                    .map_err(|_| ()),
            };

            let mut held = 0i128;
            for id in &ids {
                assert_invariant(&s, *id);
                held += s.escrow.get_escrow(id).remaining();
            }
            assert_eq!(
                s.token.balance(&s.escrow.address),
                held,
                "seed {seed} step {step}"
            );
            assert_eq!(
                s.token.balance(&s.client) + s.token.balance(&s.freelancer) + held,
                10_000,
                "value conserved, seed {seed}"
            );
        }
    }
    // Make sure the sequences really exercise auto-approval, not just reject it.
    assert!(
        auto_claims > 5,
        "only {auto_claims} auto-approvals succeeded"
    );
}

/// Indexers rely on `escrow_completed` being the last event of the final
/// settlement, after the milestone's own payout event.
#[test]
fn completion_event_comes_last() {
    use crate::events::{EscrowCompleted, MilestoneReleased};
    use soroban_sdk::{testutils::Events as _, Event as _};

    let s = setup();
    let e = &s.env;
    let id = s.escrow.create_escrow(
        &s.client,
        &s.freelancer,
        &s.token.address,
        &None,
        &hash(e, 0),
        &0u64,
        &vec![e, ms(e, "only", 100, 0)],
    );
    s.escrow.fund_escrow(&id);
    s.escrow.submit_milestone(&id, &0, &hash(e, 1));
    s.escrow.approve_milestone(&id, &0, &cur(&s, &id, &0));

    let ours = e.events().all().filter_by_contract(&s.escrow.address);
    let events = ours.events();
    let n = events.len();
    assert!(n >= 2);
    let addr = &s.escrow.address;
    assert_eq!(
        events[n - 2],
        MilestoneReleased {
            escrow_id: id,
            milestone: 0,
            amount: 100
        }
        .to_xdr(e, addr)
    );
    assert_eq!(
        events[n - 1],
        EscrowCompleted { escrow_id: id }.to_xdr(e, addr)
    );
}

#[test]
fn review_period_is_stored_and_bounded() {
    let s = setup();
    let e = &s.env;
    let list = vec![e, ms(e, "a", 10, 0)];
    let id = s.escrow.create_escrow(
        &s.client,
        &s.freelancer,
        &s.token.address,
        &None,
        &hash(e, 0),
        &MAX_REVIEW_PERIOD,
        &list,
    );
    assert_eq!(s.escrow.get_escrow(&id).review_period, MAX_REVIEW_PERIOD);
    let none = s.escrow.create_escrow(
        &s.client,
        &s.freelancer,
        &s.token.address,
        &None,
        &hash(e, 0),
        &0,
        &list,
    );
    assert_eq!(s.escrow.get_escrow(&none).review_period, 0);
}

#[test]
fn submission_time_is_recorded_and_resubmission_restarts_it() {
    let s = setup(); // ledger time starts at 1_000
    let id = create_500(&s);
    s.escrow.fund_escrow(&id);
    assert_eq!(s.escrow.get_milestone(&id, &0).submitted_at, 0);

    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    assert_eq!(s.escrow.get_milestone(&id, &0).submitted_at, 1_000);

    s.env.ledger().with_mut(|l| l.timestamp = 1_500);
    s.escrow.reject_submission(&id, &0);
    s.env.ledger().with_mut(|l| l.timestamp = 2_000);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 2));
    assert_eq!(s.escrow.get_milestone(&id, &0).submitted_at, 2_000);

    // Replacing a submission that is still awaiting review also restarts the clock.
    s.env.ledger().with_mut(|l| l.timestamp = 2_300);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 3));
    assert_eq!(s.escrow.get_milestone(&id, &0).submitted_at, 2_300);
    // Other milestones are untouched.
    assert_eq!(s.escrow.get_milestone(&id, &1).submitted_at, 0);
}

const DAY: u64 = 86_400;

/// A funded one-milestone-per-step escrow with a 7-day review period.
fn funded_with_review(s: &Setup, period: u64) -> u64 {
    let e = &s.env;
    let id = s.escrow.create_escrow(
        &s.client,
        &s.freelancer,
        &s.token.address,
        &Some(s.arbiter.clone()),
        &hash(e, 0),
        &period,
        &vec![e, ms(e, "design", 100, 0), ms(e, "build", 200, 0)],
    );
    s.escrow.fund_escrow(&id);
    id
}

fn at(s: &Setup, t: u64) {
    s.env.ledger().with_mut(|l| l.timestamp = t);
}

#[test]
fn freelancer_can_claim_after_the_review_period() {
    let s = setup(); // t = 1_000
    let id = funded_with_review(&s, 7 * DAY);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));

    // One second early is too early; exactly on time works.
    at(&s, 1_000 + 7 * DAY - 1);
    assert_eq!(
        s.escrow.try_claim_auto_approval(&id, &0, &cur(&s, &id, &0)),
        Err(Ok(Error::ReviewPeriodNotElapsed))
    );
    at(&s, 1_000 + 7 * DAY);
    s.escrow.claim_auto_approval(&id, &0, &cur(&s, &id, &0));

    assert_eq!(
        s.env.auths()[0].0,
        s.freelancer,
        "only the freelancer's signature is needed"
    );
    assert_eq!(s.token.balance(&s.freelancer), 100);
    let esc = s.escrow.get_escrow(&id);
    assert_eq!(esc.released_amount, 100);
    assert_eq!(
        esc.milestones.get(0).unwrap().status,
        MilestoneStatus::Released
    );
    assert_invariant(&s, id);

    // Cannot be paid twice, by either path.
    assert_eq!(
        s.escrow.try_claim_auto_approval(&id, &0, &cur(&s, &id, &0)),
        Err(Ok(Error::InvalidMilestoneState))
    );
    assert_eq!(
        s.escrow.try_approve_milestone(&id, &0, &cur(&s, &id, &0)),
        Err(Ok(Error::InvalidMilestoneState))
    );
}

#[test]
fn auto_approval_requires_a_review_period() {
    let s = setup();
    let id = funded_with_review(&s, 0);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    at(&s, 1_000 + 365 * DAY);
    assert_eq!(
        s.escrow.try_claim_auto_approval(&id, &0, &cur(&s, &id, &0)),
        Err(Ok(Error::AutoApprovalDisabled))
    );
    assert_eq!(s.token.balance(&s.freelancer), 0);
}

#[test]
fn auto_approval_needs_an_undisputed_submission() {
    let s = setup();
    let id = funded_with_review(&s, DAY);
    // Nothing submitted yet.
    at(&s, 1_000 + 2 * DAY);
    assert_eq!(
        s.escrow.try_claim_auto_approval(&id, &0, &cur(&s, &id, &0)),
        Err(Ok(Error::InvalidMilestoneState))
    );
    assert_eq!(
        s.escrow.try_claim_auto_approval(&id, &9, &cur(&s, &id, &9)),
        Err(Ok(Error::MilestoneNotFound))
    );

    // A dispute freezes the milestone, even after the review period ends.
    at(&s, 5_000);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    s.escrow.raise_dispute(&id, &0, &s.client);
    at(&s, 5_000 + 2 * DAY);
    assert_eq!(
        s.escrow.try_claim_auto_approval(&id, &0, &cur(&s, &id, &0)),
        Err(Ok(Error::InvalidMilestoneState))
    );
    assert_eq!(s.token.balance(&s.freelancer), 0);
}

#[test]
fn a_late_client_can_still_act_until_the_freelancer_claims() {
    let s = setup();
    let id = funded_with_review(&s, DAY);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    at(&s, 1_000 + 3 * DAY);
    // The window has passed but nobody has claimed, so the client may still reject.
    s.escrow.reject_submission(&id, &0);
    assert_eq!(
        s.escrow.try_claim_auto_approval(&id, &0, &cur(&s, &id, &0)),
        Err(Ok(Error::InvalidMilestoneState))
    );
}

#[test]
fn resubmitting_restarts_the_review_period() {
    let s = setup();
    let id = funded_with_review(&s, DAY);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1)); // t = 1_000
    at(&s, 1_000 + DAY / 2);
    s.escrow.reject_submission(&id, &0);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 2)); // t = 1_000 + DAY/2

    // The first submission's window would have ended now, but the new one has not.
    at(&s, 1_000 + DAY);
    assert_eq!(
        s.escrow.try_claim_auto_approval(&id, &0, &cur(&s, &id, &0)),
        Err(Ok(Error::ReviewPeriodNotElapsed))
    );
    at(&s, 1_000 + DAY / 2 + DAY);
    s.escrow.claim_auto_approval(&id, &0, &cur(&s, &id, &0));
    assert_eq!(s.token.balance(&s.freelancer), 100);
}

#[test]
fn final_auto_approval_completes_the_escrow_with_events_in_order() {
    use crate::events::{EscrowCompleted, MilestoneAutoApproved, MilestoneReleased};
    use soroban_sdk::{testutils::Events as _, Event as _};

    let s = setup();
    let e = &s.env;
    let id = s.escrow.create_escrow(
        &s.client,
        &s.freelancer,
        &s.token.address,
        &None,
        &hash(e, 0),
        &DAY,
        &vec![e, ms(e, "only", 100, 0)],
    );
    s.escrow.fund_escrow(&id);
    s.escrow.submit_milestone(&id, &0, &hash(e, 1));
    at(&s, 1_000 + DAY);
    s.escrow.claim_auto_approval(&id, &0, &cur(&s, &id, &0));
    // Read events straight away: later calls would replace them.
    let ours = e.events().all().filter_by_contract(&s.escrow.address);
    let ev = ours.events();
    let n = ev.len();
    let addr = &s.escrow.address;
    assert_eq!(
        ev[n - 3],
        MilestoneAutoApproved {
            escrow_id: id,
            milestone: 0
        }
        .to_xdr(e, addr)
    );
    assert_eq!(
        ev[n - 2],
        MilestoneReleased {
            escrow_id: id,
            milestone: 0,
            amount: 100
        }
        .to_xdr(e, addr)
    );
    assert_eq!(ev[n - 1], EscrowCompleted { escrow_id: id }.to_xdr(e, addr));

    assert_eq!(s.escrow.get_escrow(&id).status, EscrowStatus::Completed);
    assert_eq!(s.token.balance(&s.escrow.address), 0);
}

#[test]
fn unknown_escrow_ids_are_rejected_everywhere() {
    let s = setup();
    let e = &s.env;
    assert_eq!(s.escrow.try_get_escrow(&99), Err(Ok(Error::EscrowNotFound)));
    assert_eq!(
        s.escrow.try_get_milestone(&99, &0),
        Err(Ok(Error::EscrowNotFound))
    );
    assert_eq!(
        s.escrow.try_fund_escrow(&99),
        Err(Ok(Error::EscrowNotFound))
    );
    assert_eq!(
        s.escrow.try_submit_milestone(&99, &0, &hash(e, 1)),
        Err(Ok(Error::EscrowNotFound))
    );
    assert_eq!(
        s.escrow.try_approve_milestone(&99, &0, &cur(&s, &99, &0)),
        Err(Ok(Error::EscrowNotFound))
    );
    assert_eq!(
        s.escrow.try_reject_submission(&99, &0),
        Err(Ok(Error::EscrowNotFound))
    );
    assert_eq!(
        s.escrow.try_claim_refund(&99, &0),
        Err(Ok(Error::EscrowNotFound))
    );
    assert_eq!(
        s.escrow.try_claim_auto_approval(&99, &0, &cur(&s, &99, &0)),
        Err(Ok(Error::EscrowNotFound))
    );
    assert_eq!(
        s.escrow.try_cancel_escrow(&99, &s.client),
        Err(Ok(Error::EscrowNotFound))
    );
}

#[test]
fn milestone_index_out_of_range_is_rejected() {
    let s = setup();
    let id = create_500(&s);
    s.escrow.fund_escrow(&id);
    assert_eq!(
        s.escrow.try_get_milestone(&id, &3),
        Err(Ok(Error::MilestoneNotFound))
    );
    assert_eq!(
        s.escrow.try_submit_milestone(&id, &3, &hash(&s.env, 1)),
        Err(Ok(Error::MilestoneNotFound))
    );
    assert_eq!(
        s.escrow.try_approve_milestone(&id, &3, &cur(&s, &id, &3)),
        Err(Ok(Error::MilestoneNotFound))
    );
    assert_eq!(
        s.escrow.try_reject_submission(&id, &3),
        Err(Ok(Error::MilestoneNotFound))
    );
    assert_eq!(
        s.escrow.try_claim_refund(&id, &u32::MAX),
        Err(Ok(Error::MilestoneNotFound))
    );
}

#[test]
fn escrow_cannot_be_funded_twice() {
    let s = setup();
    let id = create_500(&s);
    s.escrow.fund_escrow(&id);
    assert_eq!(
        s.escrow.try_fund_escrow(&id),
        Err(Ok(Error::InvalidEscrowState))
    );
    assert_eq!(s.token.balance(&s.escrow.address), 500);
    assert_eq!(s.token.balance(&s.client), 9_500);
}

#[test]
fn cannot_submit_before_funding() {
    let s = setup();
    let id = create_500(&s);
    assert_eq!(
        s.escrow.try_submit_milestone(&id, &0, &hash(&s.env, 1)),
        Err(Ok(Error::InvalidEscrowState))
    );
    assert_eq!(
        s.escrow.get_milestone(&id, &0).status,
        MilestoneStatus::Pending
    );
}

#[test]
fn escrow_ids_are_sequential() {
    let s = setup();
    assert_eq!(s.escrow.escrow_count(), 0);
    let a = create_500(&s);
    let b = create_500(&s);
    let c = create_500(&s);
    assert_eq!((a, b, c), (1, 2, 3));
    assert_eq!(s.escrow.escrow_count(), 3);
    assert_eq!(s.escrow.get_escrow(&b).id, 2);
}

#[test]
fn deadline_must_be_strictly_in_the_future() {
    let s = setup(); // now = 1_000
    let e = &s.env;
    let try_with = |deadline: u64| {
        s.escrow.try_create_escrow(
            &s.client,
            &s.freelancer,
            &s.token.address,
            &None,
            &hash(e, 0),
            &0u64,
            &vec![e, ms(e, "a", 10, deadline)],
        )
    };
    assert_eq!(try_with(1_000), Err(Ok(Error::InvalidDeadline)));
    assert_eq!(try_with(999), Err(Ok(Error::InvalidDeadline)));
    assert!(try_with(1_001).is_ok());
    assert!(try_with(0).is_ok()); // 0 means no deadline
}

#[test]
fn refund_boundary_is_strictly_after_the_deadline() {
    let s = setup();
    let id = create_500(&s); // first milestone: deadline 5_000
    s.escrow.fund_escrow(&id);
    at(&s, 5_000);
    assert_eq!(
        s.escrow.try_claim_refund(&id, &0),
        Err(Ok(Error::DeadlineNotReached))
    );
    at(&s, 5_001);
    s.escrow.claim_refund(&id, &0);
    assert_eq!(s.token.balance(&s.client), 9_600);
    assert_refunded_100(&s, id);
}

fn assert_refunded_100(s: &Setup, id: u64) {
    assert_invariant(s, id);
    assert_eq!(s.escrow.get_escrow(&id).refunded_amount, 100);
}

#[test]
fn milestone_without_deadline_cannot_be_reclaimed() {
    let s = setup();
    let id = create_500(&s); // milestone 1 has no deadline
    s.escrow.fund_escrow(&id);
    at(&s, 1_000_000_000);
    assert_eq!(
        s.escrow.try_claim_refund(&id, &1),
        Err(Ok(Error::DeadlineNotReached))
    );
}

#[test]
fn disputed_milestone_cannot_be_refunded() {
    let s = setup();
    let id = create_500(&s);
    s.escrow.fund_escrow(&id);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    s.escrow.raise_dispute(&id, &0, &s.client);
    at(&s, 10_000);
    assert!(s.escrow.try_claim_refund(&id, &0).is_err());
    assert_eq!(s.token.balance(&s.client), 9_500);
}

#[test]
fn only_the_arbiter_can_split_a_dispute() {
    let s = setup();
    let id = create_500(&s);
    s.escrow.fund_escrow(&id);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    s.escrow.raise_dispute(&id, &0, &s.freelancer);
    // The parties can only concede in full; they cannot choose a split.
    assert_eq!(
        s.escrow.try_resolve_dispute(&id, &0, &s.client, &50),
        Err(Ok(Error::InvalidResolution))
    );
    assert_eq!(
        s.escrow.try_resolve_dispute(&id, &0, &s.freelancer, &50),
        Err(Ok(Error::InvalidResolution))
    );
    // Anyone else, including the admin, has no say at all.
    assert_eq!(
        s.escrow.try_resolve_dispute(&id, &0, &s.admin, &50),
        Err(Ok(Error::Unauthorized))
    );
    s.escrow.resolve_dispute(&id, &0, &s.arbiter, &50);
    assert_eq!(s.token.balance(&s.freelancer), 50);
}

#[test]
fn cancel_after_partial_release_refunds_only_the_rest() {
    let s = setup();
    let id = create_500(&s);
    s.escrow.fund_escrow(&id);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    s.escrow.approve_milestone(&id, &0, &cur(&s, &id, &0));
    s.escrow.cancel_escrow(&id, &s.freelancer);

    assert_eq!(s.token.balance(&s.freelancer), 100);
    assert_eq!(s.token.balance(&s.client), 9_900);
    assert_eq!(s.token.balance(&s.escrow.address), 0);
    let esc = s.escrow.get_escrow(&id);
    assert_eq!(esc.status, EscrowStatus::Cancelled);
    assert_eq!(
        esc.milestones.get(0).unwrap().status,
        MilestoneStatus::Released
    );
    assert_eq!(
        esc.milestones.get(1).unwrap().status,
        MilestoneStatus::Refunded
    );
    assert_invariant(&s, id);
}

#[test]
fn cancel_is_blocked_while_a_milestone_is_disputed() {
    let s = setup();
    let id = create_500(&s);
    s.escrow.fund_escrow(&id);
    s.escrow.submit_milestone(&id, &1, &hash(&s.env, 1));
    s.escrow.raise_dispute(&id, &1, &s.client);
    assert_eq!(
        s.escrow.try_cancel_escrow(&id, &s.freelancer),
        Err(Ok(Error::InvalidMilestoneState))
    );
    assert_eq!(s.escrow.get_escrow(&id).status, EscrowStatus::Funded);
}

#[test]
fn cancelled_escrow_is_final() {
    let s = setup();
    let id = create_500(&s);
    s.escrow.cancel_escrow(&id, &s.client); // before funding
    assert_eq!(
        s.escrow.try_fund_escrow(&id),
        Err(Ok(Error::InvalidEscrowState))
    );
    assert_eq!(
        s.escrow.try_cancel_escrow(&id, &s.client),
        Err(Ok(Error::InvalidEscrowState))
    );
    assert_eq!(
        s.escrow.try_submit_milestone(&id, &0, &hash(&s.env, 1)),
        Err(Ok(Error::InvalidEscrowState))
    );
}

#[test]
fn completed_escrow_is_final() {
    let s = setup();
    let id = create_500(&s);
    s.escrow.fund_escrow(&id);
    for i in 0..3 {
        s.escrow.submit_milestone(&id, &i, &hash(&s.env, 1));
        s.escrow.approve_milestone(&id, &i, &cur(&s, &id, &i));
    }
    assert_eq!(s.escrow.get_escrow(&id).status, EscrowStatus::Completed);
    assert!(s.escrow.try_cancel_escrow(&id, &s.freelancer).is_err());
    assert!(s
        .escrow
        .try_submit_milestone(&id, &0, &hash(&s.env, 2))
        .is_err());
    assert!(s
        .escrow
        .try_claim_auto_approval(&id, &0, &cur(&s, &id, &0))
        .is_err());
    assert_eq!(s.token.balance(&s.escrow.address), 0);
}

#[test]
fn admin_handover_moves_the_allowlist_power() {
    let s = setup();
    let new_admin = Address::generate(&s.env);
    s.escrow.propose_admin(&new_admin);
    // Nothing moves until the new admin accepts.
    assert_ne!(s.escrow.admin(), new_admin);
    assert_eq!(s.escrow.pending_admin(), Some(new_admin.clone()));
    s.escrow.accept_admin();
    assert_eq!(s.escrow.admin(), new_admin);
    assert_eq!(s.escrow.pending_admin(), None);
    let other = Address::generate(&s.env);
    s.escrow.set_token_allowed(&other, &true);
    assert!(s.escrow.is_token_allowed(&other));
    // Authorization is now required from the new admin.
    s.escrow.set_token_allowed(&other, &false);
    let auths = s.env.auths();
    assert_eq!(auths[auths.len() - 1].0, new_admin);
    assert!(!s.escrow.is_token_allowed(&other));
}

#[test]
fn review_deadline_overflow_is_an_error_not_a_wrap() {
    let s = setup();
    let id = funded_with_review(&s, MAX_REVIEW_PERIOD);
    at(&s, u64::MAX - 10);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    assert_eq!(
        s.escrow.try_claim_auto_approval(&id, &0, &cur(&s, &id, &0)),
        Err(Ok(Error::InvalidReviewPeriod))
    );
    assert_eq!(s.token.balance(&s.freelancer), 0);
}

#[test]
fn contract_balance_matches_remaining_across_escrows() {
    let s = setup();
    let a = create_500(&s);
    let b = create_500(&s);
    s.escrow.fund_escrow(&a);
    s.escrow.fund_escrow(&b);
    s.escrow.submit_milestone(&a, &0, &hash(&s.env, 1));
    s.escrow.approve_milestone(&a, &0, &cur(&s, &a, &0));
    s.escrow.cancel_escrow(&b, &s.freelancer);

    let held = s.escrow.get_escrow(&a).remaining() + s.escrow.get_escrow(&b).remaining();
    assert_eq!(s.token.balance(&s.escrow.address), held);
    assert_eq!(held, 400);
}

#[test]
fn approval_requires_the_clients_authorization() {
    let s = setup();
    let id = create_500(&s);
    s.escrow.fund_escrow(&id);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    s.escrow.approve_milestone(&id, &0, &cur(&s, &id, &0));
    // approve_milestone requires the client, and only the client.
    let auths = s.env.auths();
    assert_eq!(auths[0].0, s.client);
    assert_ne!(auths[0].0, s.freelancer);
}

/// A token that keeps part of every transfer, to prove the escrow refuses
/// tokens that don't deliver the full amount.
mod fee_token {
    use soroban_sdk::{contract, contractimpl, contracttype, Address, Env};

    #[contracttype]
    enum Key {
        Fee,
        Balance(Address),
    }

    #[contract]
    pub struct FeeToken;

    #[contractimpl]
    impl FeeToken {
        /// `fee_bps`: share of each transfer that vanishes, in basis points.
        pub fn __constructor(env: Env, fee_bps: u32) {
            env.storage().instance().set(&Key::Fee, &fee_bps);
        }

        pub fn mint(env: Env, to: Address, amount: i128) {
            let b = Self::balance(env.clone(), to.clone());
            env.storage()
                .persistent()
                .set(&Key::Balance(to), &(b + amount));
        }

        pub fn balance(env: Env, id: Address) -> i128 {
            env.storage()
                .persistent()
                .get(&Key::Balance(id))
                .unwrap_or(0)
        }

        pub fn transfer(env: Env, from: Address, to: Address, amount: i128) {
            from.require_auth();
            let fee_bps: u32 = env.storage().instance().get(&Key::Fee).unwrap_or(0);
            let received = amount - amount * fee_bps as i128 / 10_000;
            let from_balance = Self::balance(env.clone(), from.clone());
            env.storage()
                .persistent()
                .set(&Key::Balance(from), &(from_balance - amount));
            let to_balance = Self::balance(env.clone(), to.clone());
            env.storage()
                .persistent()
                .set(&Key::Balance(to), &(to_balance + received));
        }
    }
}

/// An escrow denominated in a token that charges `fee_bps` on every transfer.
fn escrow_with_fee_token(s: &Setup, fee_bps: u32) -> (u64, Address) {
    let e = &s.env;
    let token = e.register(fee_token::FeeToken, (fee_bps,));
    s.escrow.set_token_allowed(&token, &true);
    fee_token::FeeTokenClient::new(e, &token).mint(&s.client, &1_000);
    let id = s.escrow.create_escrow(
        &s.client,
        &s.freelancer,
        &token,
        &None,
        &hash(e, 0),
        &0u64,
        &vec![e, ms(e, "work", 100, 0)],
    );
    (id, token)
}

#[test]
fn fee_on_transfer_tokens_are_rejected_at_funding() {
    let s = setup();
    let (id, token) = escrow_with_fee_token(&s, 100); // 1% fee
    let tok = fee_token::FeeTokenClient::new(&s.env, &token);

    assert_eq!(
        s.escrow.try_fund_escrow(&id),
        Err(Ok(Error::TransferMismatch))
    );
    // The failed call is rolled back: nothing moved and the escrow is still unfunded.
    assert_eq!(tok.balance(&s.client), 1_000);
    assert_eq!(tok.balance(&s.escrow.address), 0);
    assert_eq!(s.escrow.get_escrow(&id).status, EscrowStatus::Created);
    assert_eq!(s.escrow.get_escrow(&id).funded_amount, 0);
}

#[test]
fn a_token_that_moves_nothing_is_rejected() {
    let s = setup();
    let (id, token) = escrow_with_fee_token(&s, 10_000); // keeps everything
    assert_eq!(
        s.escrow.try_fund_escrow(&id),
        Err(Ok(Error::TransferMismatch))
    );
    assert_eq!(
        fee_token::FeeTokenClient::new(&s.env, &token).balance(&s.escrow.address),
        0
    );
}

#[test]
fn a_well_behaved_custom_token_works_end_to_end() {
    let s = setup();
    let (id, token) = escrow_with_fee_token(&s, 0); // control: no fee
    let tok = fee_token::FeeTokenClient::new(&s.env, &token);
    s.escrow.fund_escrow(&id);
    assert_eq!(tok.balance(&s.escrow.address), 100);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    s.escrow.approve_milestone(&id, &0, &cur(&s, &id, &0));
    assert_eq!(tok.balance(&s.freelancer), 100);
    assert_eq!(s.escrow.get_escrow(&id).status, EscrowStatus::Completed);
}

#[test]
fn tokens_must_be_allowlisted_even_if_they_behave() {
    let s = setup();
    let e = &s.env;
    let token = e.register(fee_token::FeeToken, (0u32,));
    // Not on the allowlist yet.
    assert_eq!(
        s.escrow.try_create_escrow(
            &s.client,
            &s.freelancer,
            &token,
            &None,
            &hash(e, 0),
            &0u64,
            &vec![e, ms(e, "work", 100, 0)],
        ),
        Err(Ok(Error::TokenNotAllowed))
    );
    s.escrow.set_token_allowed(&token, &true);
    s.escrow.set_token_allowed(&token, &false);
    assert!(!s.escrow.is_token_allowed(&token));
}

#[test]
fn removing_a_token_from_the_allowlist_does_not_trap_existing_escrows() {
    let s = setup();
    let id = create_500(&s);
    s.escrow.fund_escrow(&id);
    s.escrow.set_token_allowed(&s.token.address, &false);

    // New escrows in that token are refused...
    let e = &s.env;
    assert_eq!(
        s.escrow.try_create_escrow(
            &s.client,
            &s.freelancer,
            &s.token.address,
            &None,
            &hash(e, 0),
            &0u64,
            &vec![e, ms(e, "x", 10, 0)],
        ),
        Err(Ok(Error::TokenNotAllowed))
    );
    // ...but the funded one can still be paid out, refunded and finished.
    s.escrow.submit_milestone(&id, &0, &hash(e, 1));
    s.escrow.approve_milestone(&id, &0, &cur(&s, &id, &0));
    s.escrow.cancel_escrow(&id, &s.freelancer);
    assert_eq!(s.token.balance(&s.freelancer), 100);
    assert_eq!(s.token.balance(&s.client), 9_900);
    assert_eq!(s.token.balance(&s.escrow.address), 0);
}

#[test]
fn admin_handover_needs_a_pending_proposal_and_the_proposed_signature() {
    let s = setup();
    assert_eq!(s.escrow.try_accept_admin(), Err(Ok(Error::NoPendingAdmin)));

    let typo = Address::generate(&s.env);
    s.escrow.propose_admin(&typo);
    // A wrong proposal changes nothing, and the old admin can replace it.
    let old = s.escrow.admin();
    let right = Address::generate(&s.env);
    s.escrow.propose_admin(&right);
    assert_eq!(s.escrow.admin(), old);
    assert_eq!(s.escrow.pending_admin(), Some(right.clone()));
    s.escrow.accept_admin();
    let auths = s.env.auths();
    assert_eq!(auths[auths.len() - 1].0, right);
    assert_eq!(s.escrow.admin(), right);
}

#[test]
fn approval_must_name_the_submission_that_was_reviewed() {
    let s = setup();
    let id = create_500(&s);
    s.escrow.fund_escrow(&id);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1)); // what the client reviewed
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 2)); // replaced before the approval lands
    assert_eq!(
        s.escrow.try_approve_milestone(&id, &0, &hash(&s.env, 1)),
        Err(Ok(Error::SubmissionMismatch))
    );
    assert_eq!(
        s.escrow.get_milestone(&id, &0).status,
        MilestoneStatus::Submitted
    );
    assert_eq!(s.token.balance(&s.freelancer), 0);
    // Naming the current one works.
    s.escrow.approve_milestone(&id, &0, &hash(&s.env, 2));
    assert_eq!(
        s.escrow.get_milestone(&id, &0).status,
        MilestoneStatus::Released
    );
    assert_invariant(&s, id);
}

#[test]
fn auto_approval_must_name_the_current_submission_too() {
    let s = setup();
    let id = funded_with_review(&s, 1_000);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 2));
    at(&s, s.env.ledger().timestamp() + 1_000);
    assert_eq!(
        s.escrow.try_claim_auto_approval(&id, &0, &hash(&s.env, 1)),
        Err(Ok(Error::SubmissionMismatch))
    );
    s.escrow.claim_auto_approval(&id, &0, &hash(&s.env, 2));
    assert_eq!(
        s.escrow.get_milestone(&id, &0).status,
        MilestoneStatus::Released
    );
}

#[test]
fn approving_something_not_submitted_is_a_state_error_not_a_mismatch() {
    let s = setup();
    let id = create_500(&s);
    s.escrow.fund_escrow(&id);
    assert_eq!(
        s.escrow.try_approve_milestone(&id, &0, &hash(&s.env, 1)),
        Err(Ok(Error::InvalidMilestoneState))
    );
}

#[test]
fn rejection_clears_the_submission_so_the_deadline_refund_works() {
    let s = setup();
    let id = create_500(&s);
    s.escrow.fund_escrow(&id);
    s.env.ledger().with_mut(|l| l.timestamp = 4_000);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    s.escrow.reject_submission(&id, &0);
    let m = s.escrow.get_milestone(&id, &0);
    assert_eq!(
        (m.status, m.submission, m.submitted_at),
        (MilestoneStatus::Pending, None, 0)
    );
    // The freelancer never delivered anything acceptable: after the deadline the client can reclaim it.
    s.env.ledger().with_mut(|l| l.timestamp = 6_000);
    s.escrow.claim_refund(&id, &0);
    assert_eq!(
        s.escrow.get_milestone(&id, &0).status,
        MilestoneStatus::Refunded
    );
    assert_invariant(&s, id);
}

#[test]
fn milestone_titles_must_be_present_and_short() {
    let s = setup();
    let e = &s.env;
    let try_title = |title: &str| {
        s.escrow.try_create_escrow(
            &s.client,
            &s.freelancer,
            &s.token.address,
            &None,
            &hash(e, 9),
            &0,
            &vec![e, ms(e, title, 10, 0)],
        )
    };
    assert_eq!(try_title(""), Err(Ok(Error::InvalidMilestoneTitle)));
    assert_eq!(
        try_title(&"x".repeat(MAX_TITLE_BYTES as usize + 1)),
        Err(Ok(Error::InvalidMilestoneTitle))
    );
    assert!(try_title(&"x".repeat(MAX_TITLE_BYTES as usize)).is_ok());
}

/// With `mock_all_auths` a missing `require_auth` goes unnoticed, so check, call by
/// call, that exactly one signature is demanded and that it is the right one.
#[test]
fn every_state_changing_call_demands_exactly_the_right_signer() {
    let s = setup();
    let e = &s.env;
    let only = |who: &Address, call: &str| {
        let auths = e.auths();
        assert_eq!(auths.len(), 1, "{call}: expected a single signer");
        assert_eq!(&auths[0].0, who, "{call}: wrong signer");
    };

    let id = create_500(&s);
    only(&s.client, "create_escrow");
    s.escrow.fund_escrow(&id);
    only(&s.client, "fund_escrow");

    s.escrow.submit_milestone(&id, &0, &hash(e, 1));
    only(&s.freelancer, "submit_milestone");
    s.escrow.reject_submission(&id, &0);
    only(&s.client, "reject_submission");

    s.escrow.raise_dispute(&id, &0, &s.freelancer);
    only(&s.freelancer, "raise_dispute by the freelancer");
    s.escrow.resolve_dispute(&id, &0, &s.arbiter, &40);
    only(&s.arbiter, "resolve_dispute");

    s.escrow.raise_dispute(&id, &1, &s.client);
    only(&s.client, "raise_dispute by the client");
    s.escrow.resolve_dispute(&id, &1, &s.client, &200);
    only(&s.client, "resolve_dispute by the client");

    // Refund path: milestone 2 has no deadline, so use a fresh escrow with one.
    let late = s.escrow.create_escrow(
        &s.client,
        &s.freelancer,
        &s.token.address,
        &None,
        &hash(e, 3),
        &0u64,
        &vec![e, ms(e, "late", 50, 2_000)],
    );
    s.escrow.fund_escrow(&late);
    at(&s, 2_001);
    s.escrow.claim_refund(&late, &0);
    only(&s.client, "claim_refund");

    // Cancel: the freelancer after funding, either party before.
    s.escrow.cancel_escrow(&id, &s.freelancer);
    only(&s.freelancer, "cancel_escrow after funding");
    let unfunded = create_500(&s);
    s.escrow.cancel_escrow(&unfunded, &s.client);
    only(&s.client, "cancel_escrow before funding");
}

#[test]
fn a_call_signed_by_the_wrong_account_is_rejected_by_the_host() {
    use soroban_sdk::testutils::{MockAuth, MockAuthInvoke};
    use soroban_sdk::IntoVal;

    let s = setup();
    let id = create_500(&s);
    s.escrow.fund_escrow(&id);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));

    // Only the freelancer signs, but approving takes the client.
    let sub = hash(&s.env, 1);
    s.env.set_auths(&[]);
    let args = (id, 0u32, sub.clone()).into_val(&s.env);
    let result = s
        .escrow
        .mock_auths(&[MockAuth {
            address: &s.freelancer,
            invoke: &MockAuthInvoke {
                contract: &s.escrow.address,
                fn_name: "approve_milestone",
                args,
                sub_invokes: &[],
            },
        }])
        .try_approve_milestone(&id, &0, &sub);
    assert!(
        result.is_err(),
        "the freelancer's signature must not approve"
    );
    assert_eq!(
        s.escrow.get_milestone(&id, &0).status,
        MilestoneStatus::Submitted
    );
}

#[test]
fn the_milestone_limit_is_inclusive() {
    let s = setup();
    let e = &s.env;
    let mut exactly = vec![e];
    for _ in 0..MAX_MILESTONES {
        exactly.push_back(ms(e, "x", 1, 0));
    }
    let id = s.escrow.create_escrow(
        &s.client,
        &s.freelancer,
        &s.token.address,
        &None,
        &hash(e, 0),
        &0u64,
        &exactly,
    );
    let esc = s.escrow.get_escrow(&id);
    assert_eq!(esc.milestones.len(), MAX_MILESTONES);
    assert_eq!(esc.total_amount, MAX_MILESTONES as i128);

    // And every one of them can be funded and paid.
    s.escrow.fund_escrow(&id);
    for i in 0..MAX_MILESTONES {
        s.escrow.submit_milestone(&id, &i, &hash(e, 1));
        s.escrow.approve_milestone(&id, &i, &cur(&s, &id, &i));
    }
    assert_eq!(s.escrow.get_escrow(&id).status, EscrowStatus::Completed);
    assert_invariant(&s, id);
}

#[test]
fn settled_milestones_cannot_be_disputed() {
    let s = setup();
    let e = &s.env;
    let id = s.escrow.create_escrow(
        &s.client,
        &s.freelancer,
        &s.token.address,
        &Some(s.arbiter.clone()),
        &hash(e, 0),
        &0u64,
        &vec![
            e,
            ms(e, "paid", 10, 0),
            ms(e, "refunded", 10, 2_000),
            ms(e, "resolved", 10, 0),
            ms(e, "open", 10, 0),
        ],
    );
    s.escrow.fund_escrow(&id);
    s.escrow.submit_milestone(&id, &0, &hash(e, 1));
    s.escrow.approve_milestone(&id, &0, &cur(&s, &id, &0));
    at(&s, 2_001);
    s.escrow.claim_refund(&id, &1);
    s.escrow.raise_dispute(&id, &2, &s.client);
    s.escrow.resolve_dispute(&id, &2, &s.arbiter, &5);

    for (i, who) in [(0u32, &s.client), (1, &s.freelancer), (2, &s.client)] {
        assert_eq!(
            s.escrow.try_raise_dispute(&id, &i, who),
            Err(Ok(Error::InvalidMilestoneState)),
            "milestone {i}"
        );
    }
    // A milestone can only be disputed once.
    s.escrow.raise_dispute(&id, &3, &s.client);
    assert_eq!(
        s.escrow.try_raise_dispute(&id, &3, &s.freelancer),
        Err(Ok(Error::InvalidMilestoneState))
    );
    // The arbiter rules on disputes but cannot start one.
    assert_eq!(
        s.escrow.try_raise_dispute(&id, &3, &s.arbiter),
        Err(Ok(Error::Unauthorized))
    );
}

#[test]
fn resolutions_outside_the_milestone_amount_are_rejected_for_everyone() {
    let s = setup();
    let id = create_500(&s);
    s.escrow.fund_escrow(&id);
    s.escrow.raise_dispute(&id, &0, &s.client);
    for caller in [&s.client, &s.freelancer, &s.arbiter] {
        for bad in [-1i128, i128::MIN, 101, i128::MAX] {
            assert_eq!(
                s.escrow.try_resolve_dispute(&id, &0, caller, &bad),
                Err(Ok(Error::InvalidResolution)),
                "{bad}"
            );
        }
    }
    // Nothing moved, and the dispute is still open.
    assert_eq!(
        s.escrow.get_milestone(&id, &0).status,
        MilestoneStatus::Disputed
    );
    assert_eq!(s.escrow.get_escrow(&id).released_amount, 0);
    // The arbiter's extremes are both allowed.
    s.escrow.resolve_dispute(&id, &0, &s.arbiter, &0);
    assert_eq!(s.token.balance(&s.freelancer), 0);
}

#[test]
fn storage_rent_is_extended_whenever_an_escrow_is_touched() {
    use crate::storage::{BUMP_AMOUNT, BUMP_THRESHOLD};
    use soroban_sdk::testutils::storage::Persistent as _;
    let s = setup();
    let id = create_500(&s);
    let ttl = |key: DataKey| {
        s.env.as_contract(&s.escrow.address, || {
            s.env.storage().persistent().get_ttl(&key)
        })
    };

    assert_eq!(ttl(DataKey::Escrow(id)), BUMP_AMOUNT);

    // Let it age past the point where the next touch must extend it.
    let aged = BUMP_AMOUNT - BUMP_THRESHOLD + 1;
    s.env.ledger().with_mut(|l| l.sequence_number += aged);
    assert!(ttl(DataKey::Escrow(id)) < BUMP_THRESHOLD);

    // A plain read renews it, and so does a state change.
    s.escrow.get_escrow(&id);
    assert_eq!(ttl(DataKey::Escrow(id)), BUMP_AMOUNT);
    s.env.ledger().with_mut(|l| l.sequence_number += aged);
    s.escrow.fund_escrow(&id);
    assert_eq!(ttl(DataKey::Escrow(id)), BUMP_AMOUNT);

    // The allowlist entry is renewed whenever a create checks it.
    let token_key = DataKey::AllowedToken(s.token.address.clone());
    s.env.ledger().with_mut(|l| l.sequence_number += aged);
    assert!(ttl(token_key.clone()) < BUMP_THRESHOLD);
    create_500(&s);
    assert_eq!(ttl(token_key), BUMP_AMOUNT);
}

#[test]
fn using_an_escrow_also_renews_the_contract_instance() {
    use crate::storage::{BUMP_AMOUNT, BUMP_THRESHOLD};
    use soroban_sdk::testutils::storage::Instance as _;
    let s = setup();
    let id = create_500(&s);
    let ttl = || {
        s.env
            .as_contract(&s.escrow.address, || s.env.storage().instance().get_ttl())
    };
    assert_eq!(ttl(), BUMP_AMOUNT);

    // No new escrows and no admin calls for most of a lifetime: only escrow activity.
    let aged = BUMP_AMOUNT - BUMP_THRESHOLD + 1;
    s.env.ledger().with_mut(|l| l.sequence_number += aged);
    assert!(ttl() < BUMP_THRESHOLD);
    s.escrow.fund_escrow(&id);
    assert_eq!(ttl(), BUMP_AMOUNT, "a state change renews the instance");

    s.env.ledger().with_mut(|l| l.sequence_number += aged);
    s.escrow.get_escrow(&id);
    assert_eq!(ttl(), BUMP_AMOUNT, "so does a read");
}

#[test]
fn escrow_created_carries_the_arbiter_review_period_and_terms_hash() {
    use crate::events::EscrowCreated;
    use soroban_sdk::{testutils::Events as _, Event as _};

    let s = setup();
    let e = &s.env;
    let id = s.escrow.create_escrow(
        &s.client,
        &s.freelancer,
        &s.token.address,
        &Some(s.arbiter.clone()),
        &hash(e, 7),
        &DAY,
        &vec![e, ms(e, "a", 60, 0), ms(e, "b", 40, 0)],
    );
    // Read right away: a later call would replace these events.
    let ours = e.events().all().filter_by_contract(&s.escrow.address);
    let ev = ours.events();
    assert_eq!(
        ev[ev.len() - 1],
        EscrowCreated {
            escrow_id: id,
            client: s.client.clone(),
            freelancer: s.freelancer.clone(),
            token: s.token.address.clone(),
            total_amount: 100,
            arbiter: Some(s.arbiter.clone()),
            review_period: DAY,
            terms_hash: hash(e, 7),
        }
        .to_xdr(e, &s.escrow.address)
    );
}

#[test]
fn escrow_created_says_so_when_there_is_no_arbiter_and_no_review_period() {
    use crate::events::EscrowCreated;
    use soroban_sdk::{testutils::Events as _, Event as _};

    let s = setup();
    let e = &s.env;
    let id = s.escrow.create_escrow(
        &s.client,
        &s.freelancer,
        &s.token.address,
        &None,
        &hash(e, 1),
        &0u64,
        &vec![e, ms(e, "a", 10, 0)],
    );
    let ours = e.events().all().filter_by_contract(&s.escrow.address);
    let ev = ours.events();
    assert_eq!(
        ev[ev.len() - 1],
        EscrowCreated {
            escrow_id: id,
            client: s.client.clone(),
            freelancer: s.freelancer.clone(),
            token: s.token.address.clone(),
            total_amount: 10,
            arbiter: None,
            review_period: 0,
            terms_hash: hash(e, 1),
        }
        .to_xdr(e, &s.escrow.address)
    );
}

#[test]
fn admin_handover_emits_an_event_at_each_step() {
    use crate::events::{AdminChanged, AdminProposed};
    use soroban_sdk::{testutils::Events as _, Event as _};

    let s = setup();
    let new_admin = Address::generate(&s.env);

    s.escrow.propose_admin(&new_admin);
    let ours = s.env.events().all().filter_by_contract(&s.escrow.address);
    let ev = ours.events();
    assert_eq!(
        ev[ev.len() - 1],
        AdminProposed {
            new_admin: new_admin.clone(),
            admin: s.admin.clone(),
        }
        .to_xdr(&s.env, &s.escrow.address)
    );

    s.escrow.accept_admin();
    let ours = s.env.events().all().filter_by_contract(&s.escrow.address);
    let ev = ours.events();
    assert_eq!(
        ev[ev.len() - 1],
        AdminChanged {
            new_admin,
            old_admin: s.admin.clone(),
        }
        .to_xdr(&s.env, &s.escrow.address)
    );
}

#[test]
fn anyone_can_extend_ttl_without_signing_and_state_is_unchanged() {
    use soroban_sdk::testutils::storage::Persistent as _;
    let s = setup();
    let e = &s.env;
    let id = s.escrow.create_escrow(
        &s.client,
        &s.freelancer,
        &s.token.address,
        &None,
        &hash(e, 0),
        &0u64,
        &vec![e, ms(e, "only", 100, 0)],
    );
    let before = s.escrow.get_escrow(&id);
    s.escrow.extend_ttl(&id);
    // No signature was needed for that call.
    assert!(e.auths().is_empty());
    assert_eq!(s.escrow.get_escrow(&id), before);
    let ttl = e.as_contract(&s.escrow.address, || {
        e.storage()
            .persistent()
            .get_ttl(&crate::storage::DataKey::Escrow(id))
    });
    assert!(ttl >= crate::storage::BUMP_AMOUNT - 1);
    assert_eq!(
        s.escrow.try_extend_ttl(&999),
        Err(Ok(Error::EscrowNotFound))
    );
}

#[test]
fn extend_token_keeps_listed_tokens_and_never_lists_new_ones() {
    let s = setup();
    let other = Address::generate(&s.env);
    assert!(s.escrow.extend_token(&s.token.address));
    assert!(!s.escrow.extend_token(&other));
    assert!(!s.escrow.is_token_allowed(&other));
    assert!(s.env.auths().is_empty());
}

// ----------------------------------------------------------------------
// B-08: the client's exit from a silent freelancer, and the dispute timeout
// ----------------------------------------------------------------------

/// Funded, no deadlines, no arbiter, milestones of the given amounts. Created at t = 1_000.
fn funded_plain(s: &Setup, amounts: &[i128]) -> u64 {
    let e = &s.env;
    let mut list = vec![e];
    for (i, a) in amounts.iter().enumerate() {
        list.push_back(ms(e, if i == 0 { "a" } else { "b" }, *a, 0));
    }
    let id = s.escrow.create_escrow(
        &s.client,
        &s.freelancer,
        &s.token.address,
        &None,
        &hash(e, 0),
        &0u64,
        &list,
    );
    s.escrow.fund_escrow(&id);
    id
}

const THIRTY_DAYS: u64 = 30 * DAY;
const FOURTEEN_DAYS: u64 = 14 * DAY;

#[test]
fn client_can_take_back_an_undelivered_milestone_after_30_days_of_silence() {
    let s = setup(); // funded at t = 1_000
    let id = funded_plain(&s, &[100, 50]);

    at(&s, 1_000 + THIRTY_DAYS - 1);
    assert_eq!(
        s.escrow.try_claim_inactive_refund(&id, &0),
        Err(Ok(Error::InactivityPeriodNotElapsed))
    );

    at(&s, 1_000 + THIRTY_DAYS);
    s.escrow.claim_inactive_refund(&id, &0);
    assert_eq!(s.token.balance(&s.client), 10_000 - 150 + 100);
    assert_eq!(
        s.escrow.get_milestone(&id, &0).status,
        MilestoneStatus::Refunded
    );
    assert_eq!(s.escrow.get_escrow(&id).status, EscrowStatus::Funded);

    // The last milestone completes the escrow.
    s.escrow.claim_inactive_refund(&id, &1);
    assert_eq!(s.escrow.get_escrow(&id).status, EscrowStatus::Completed);
    assert_eq!(s.token.balance(&s.escrow.address), 0);
    assert_eq!(s.token.balance(&s.client), 10_000);
}

#[test]
fn the_inactivity_exit_needs_the_client_and_a_funded_escrow() {
    let s = setup();
    let e = &s.env;
    let id = s.escrow.create_escrow(
        &s.client,
        &s.freelancer,
        &s.token.address,
        &None,
        &hash(e, 0),
        &0u64,
        &vec![e, ms(e, "a", 100, 0)],
    );
    at(&s, 1_000 + THIRTY_DAYS);
    // Not funded yet.
    assert_eq!(
        s.escrow.try_claim_inactive_refund(&id, &0),
        Err(Ok(Error::InvalidEscrowState))
    );
    s.escrow.fund_escrow(&id);
    // Funding itself counts as activity, so the clock restarts at funding.
    assert_eq!(
        s.escrow.try_claim_inactive_refund(&id, &0),
        Err(Ok(Error::InactivityPeriodNotElapsed))
    );
    at(&s, 1_000 + 2 * THIRTY_DAYS);
    s.escrow.claim_inactive_refund(&id, &0);
    // It is the client who must sign.
    assert_eq!(s.env.auths()[0].0, s.client);
    assert_eq!(
        s.escrow.try_claim_inactive_refund(&99, &0),
        Err(Ok(Error::EscrowNotFound))
    );
}

#[test]
fn a_submitted_milestone_is_never_taken_back_this_way() {
    let s = setup();
    let id = funded_plain(&s, &[100, 100]);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 5));
    at(&s, 1_000 + 2 * THIRTY_DAYS);
    assert_eq!(
        s.escrow.try_claim_inactive_refund(&id, &0),
        Err(Ok(Error::InvalidMilestoneState))
    );
    // The untouched one can be taken back, the delivered one still awaits its review.
    s.escrow.claim_inactive_refund(&id, &1);
    s.escrow.approve_milestone(&id, &0, &hash(&s.env, 5));
    assert_eq!(s.escrow.get_escrow(&id).status, EscrowStatus::Completed);
}

#[test]
fn a_disputed_milestone_is_never_taken_back_this_way() {
    let s = setup();
    let id = funded_plain(&s, &[100]);
    s.escrow.raise_dispute(&id, &0, &s.client);
    at(&s, 1_000 + 2 * THIRTY_DAYS);
    assert_eq!(
        s.escrow.try_claim_inactive_refund(&id, &0),
        Err(Ok(Error::InvalidMilestoneState))
    );
}

#[test]
fn freelancer_activity_and_a_rejection_restart_the_30_day_clock() {
    let s = setup();
    let id = funded_plain(&s, &[100, 100]);

    // Day 20: the freelancer submits milestone 0, so the clock restarts for milestone 1.
    at(&s, 1_000 + 20 * DAY);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 5));
    at(&s, 1_000 + 31 * DAY);
    assert_eq!(
        s.escrow.try_claim_inactive_refund(&id, &1),
        Err(Ok(Error::InactivityPeriodNotElapsed))
    );

    // Day 40: the client rejects, which restarts it again.
    at(&s, 1_000 + 40 * DAY);
    s.escrow.reject_submission(&id, &0);
    at(&s, 1_000 + 69 * DAY);
    assert_eq!(
        s.escrow.try_claim_inactive_refund(&id, &0),
        Err(Ok(Error::InactivityPeriodNotElapsed))
    );
    at(&s, 1_000 + 70 * DAY);
    s.escrow.claim_inactive_refund(&id, &0);
    s.escrow.claim_inactive_refund(&id, &1);
    assert_eq!(s.token.balance(&s.client), 10_000);
}

#[test]
fn an_unresolved_dispute_is_split_evenly_after_14_days() {
    let s = setup();
    let id = funded_plain(&s, &[101]);
    s.escrow.raise_dispute(&id, &0, &s.freelancer); // at t = 1_000

    at(&s, 1_000 + FOURTEEN_DAYS - 1);
    assert_eq!(
        s.escrow.try_resolve_expired_dispute(&id, &0, &s.client),
        Err(Ok(Error::DisputeTimeoutNotElapsed))
    );

    at(&s, 1_000 + FOURTEEN_DAYS);
    s.escrow.resolve_expired_dispute(&id, &0, &s.client);
    // 101 splits 50 to the freelancer and 51 to the client: the odd unit goes to the client.
    assert_eq!(s.token.balance(&s.freelancer), 50);
    assert_eq!(s.token.balance(&s.client), 10_000 - 101 + 51);
    assert_eq!(s.token.balance(&s.escrow.address), 0);
    assert_eq!(
        s.escrow.get_milestone(&id, &0).status,
        MilestoneStatus::Resolved
    );
    assert_eq!(s.escrow.get_escrow(&id).status, EscrowStatus::Completed);
}

#[test]
fn the_dispute_timeout_can_be_used_by_each_party_and_the_arbiter_but_not_a_stranger() {
    let s = setup();
    let e = &s.env;
    let id = s.escrow.create_escrow(
        &s.client,
        &s.freelancer,
        &s.token.address,
        &Some(s.arbiter.clone()),
        &hash(e, 0),
        &0u64,
        &vec![
            e,
            ms(e, "a", 100, 0),
            ms(e, "b", 100, 0),
            ms(e, "c", 100, 0),
        ],
    );
    s.escrow.fund_escrow(&id);
    for i in 0..3u32 {
        s.escrow.raise_dispute(&id, &i, &s.client);
    }
    at(&s, 1_000 + FOURTEEN_DAYS);
    let stranger = Address::generate(e);
    assert_eq!(
        s.escrow.try_resolve_expired_dispute(&id, &0, &stranger),
        Err(Ok(Error::Unauthorized))
    );
    s.escrow.resolve_expired_dispute(&id, &0, &s.client);
    s.escrow.resolve_expired_dispute(&id, &1, &s.freelancer);
    s.escrow.resolve_expired_dispute(&id, &2, &s.arbiter);
    assert_eq!(s.token.balance(&s.freelancer), 150);
    assert_eq!(s.escrow.get_escrow(&id).status, EscrowStatus::Completed);
}

#[test]
fn the_dispute_timeout_needs_a_dispute_and_cannot_run_twice() {
    let s = setup();
    let id = funded_plain(&s, &[100, 100]);
    at(&s, 1_000 + 2 * FOURTEEN_DAYS);
    // Not disputed.
    assert_eq!(
        s.escrow.try_resolve_expired_dispute(&id, &0, &s.client),
        Err(Ok(Error::InvalidMilestoneState))
    );
    s.escrow.raise_dispute(&id, &0, &s.client);
    // The clock starts when the dispute is raised, not when the escrow was funded.
    assert_eq!(
        s.escrow.try_resolve_expired_dispute(&id, &0, &s.client),
        Err(Ok(Error::DisputeTimeoutNotElapsed))
    );
    at(&s, 1_000 + 2 * FOURTEEN_DAYS + FOURTEEN_DAYS);
    s.escrow.resolve_expired_dispute(&id, &0, &s.client);
    assert_eq!(
        s.escrow.try_resolve_expired_dispute(&id, &0, &s.client),
        Err(Ok(Error::InvalidMilestoneState))
    );
}

#[test]
fn an_arbiter_can_still_decide_after_the_timeout_until_someone_splits_it() {
    let s = setup();
    let e = &s.env;
    let id = s.escrow.create_escrow(
        &s.client,
        &s.freelancer,
        &s.token.address,
        &Some(s.arbiter.clone()),
        &hash(e, 0),
        &0u64,
        &vec![e, ms(e, "a", 100, 0)],
    );
    s.escrow.fund_escrow(&id);
    s.escrow.raise_dispute(&id, &0, &s.freelancer);
    at(&s, 1_000 + FOURTEEN_DAYS + DAY);
    s.escrow.resolve_dispute(&id, &0, &s.arbiter, &90);
    assert_eq!(s.token.balance(&s.freelancer), 90);
}

#[test]
fn the_freelancer_can_still_cancel_a_funded_escrow_and_refund_everything() {
    let s = setup();
    let id = funded_plain(&s, &[100]);
    s.escrow.cancel_escrow(&id, &s.freelancer);
    assert_eq!(s.token.balance(&s.client), 10_000);
}

// ----------------------------------------------------------------------
// Multi-party approvals
// ----------------------------------------------------------------------

fn two_approvers(s: &Setup) -> (Address, Address) {
    (Address::generate(&s.env), Address::generate(&s.env))
}

#[test]
fn a_new_escrow_needs_only_the_client() {
    let s = setup();
    let id = create_500(&s);
    let esc = s.escrow.get_escrow(&id);
    assert_eq!(esc.approvers.len(), 0);
    assert_eq!(esc.approval_threshold, 1);
}

#[test]
fn approvers_are_recorded_before_funding() {
    let s = setup();
    let id = create_500(&s);
    let (a, b) = two_approvers(&s);
    s.escrow
        .set_approvers(&id, &vec![&s.env, a.clone(), b.clone()], &2);
    let esc = s.escrow.get_escrow(&id);
    assert_eq!(esc.approvers, vec![&s.env, a, b]);
    assert_eq!(esc.approval_threshold, 2);
    // The client can change its mind until it funds.
    s.escrow.set_approvers(&id, &vec![&s.env], &1);
    assert_eq!(s.escrow.get_escrow(&id).approvers.len(), 0);
}

#[test]
fn approvers_cannot_change_after_funding() {
    let s = setup();
    let id = create_500(&s);
    s.escrow.fund_escrow(&id);
    let (a, _) = two_approvers(&s);
    assert_eq!(
        s.escrow.try_set_approvers(&id, &vec![&s.env, a], &2),
        Err(Ok(Error::InvalidEscrowState))
    );
}

#[test]
fn only_the_client_sets_approvers() {
    let s = setup();
    let id = create_500(&s);
    let (a, _) = two_approvers(&s);
    s.env.mock_auths(&[]);
    assert!(s
        .escrow
        .try_set_approvers(&id, &vec![&s.env, a], &2)
        .is_err());
}

#[test]
fn approver_lists_are_validated() {
    let s = setup();
    let id = create_500(&s);
    let e = &s.env;
    let (a, b) = two_approvers(&s);
    let bad = Err(Ok(Error::InvalidApprovers));
    // The other parties cannot be approvers.
    assert_eq!(
        s.escrow
            .try_set_approvers(&id, &vec![e, s.client.clone()], &1),
        bad
    );
    assert_eq!(
        s.escrow
            .try_set_approvers(&id, &vec![e, s.freelancer.clone()], &1),
        bad
    );
    assert_eq!(
        s.escrow
            .try_set_approvers(&id, &vec![e, s.arbiter.clone()], &1),
        bad
    );
    // No repeats.
    assert_eq!(
        s.escrow
            .try_set_approvers(&id, &vec![e, a.clone(), a.clone()], &1),
        bad
    );
    // The threshold must be reachable and at least one.
    assert_eq!(
        s.escrow.try_set_approvers(&id, &vec![e, a.clone()], &3),
        bad
    );
    assert_eq!(
        s.escrow.try_set_approvers(&id, &vec![e, a.clone(), b], &0),
        bad
    );
    assert_eq!(s.escrow.try_set_approvers(&id, &vec![e], &2), bad);
    // At most MAX_APPROVERS.
    let mut many = vec![e];
    for _ in 0..=MAX_APPROVERS {
        many.push_back(Address::generate(e));
    }
    assert_eq!(s.escrow.try_set_approvers(&id, &many, &1), bad);
    // The largest allowed list works, including needing every one of them.
    let mut max = vec![e];
    for _ in 0..MAX_APPROVERS {
        max.push_back(Address::generate(e));
    }
    s.escrow.set_approvers(&id, &max, &(MAX_APPROVERS + 1));
}

#[test]
fn two_approvals_pay_and_one_does_not() {
    let s = setup();
    let id = create_500(&s);
    let (a, _) = two_approvers(&s);
    s.escrow.set_approvers(&id, &vec![&s.env, a.clone()], &2);
    s.escrow.fund_escrow(&id);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));

    s.escrow.approve_milestone(&id, &0, &cur(&s, &id, &0));
    let m = s.escrow.get_milestone(&id, &0);
    assert_eq!(m.status, MilestoneStatus::Submitted);
    assert_eq!(m.approvals, vec![&s.env, s.client.clone()]);
    assert_eq!(s.token.balance(&s.freelancer), 0);

    s.escrow
        .co_approve_milestone(&id, &0, &a, &cur(&s, &id, &0));
    assert_eq!(
        s.escrow.get_milestone(&id, &0).status,
        MilestoneStatus::Released
    );
    assert_eq!(s.token.balance(&s.freelancer), 100);
    assert_invariant(&s, id);
}

#[test]
fn the_approvers_can_go_first() {
    let s = setup();
    let id = create_500(&s);
    let (a, b) = two_approvers(&s);
    s.escrow
        .set_approvers(&id, &vec![&s.env, a.clone(), b.clone()], &2);
    s.escrow.fund_escrow(&id);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    s.escrow
        .co_approve_milestone(&id, &0, &a, &cur(&s, &id, &0));
    assert_eq!(s.token.balance(&s.freelancer), 0);
    // A second approver is enough without the client when the threshold is two.
    s.escrow
        .co_approve_milestone(&id, &0, &b, &cur(&s, &id, &0));
    assert_eq!(s.token.balance(&s.freelancer), 100);
}

#[test]
fn threshold_one_lets_any_single_approver_pay() {
    let s = setup();
    let id = create_500(&s);
    let (a, _) = two_approvers(&s);
    s.escrow.set_approvers(&id, &vec![&s.env, a.clone()], &1);
    s.escrow.fund_escrow(&id);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    s.escrow
        .co_approve_milestone(&id, &0, &a, &cur(&s, &id, &0));
    assert_eq!(s.token.balance(&s.freelancer), 100);
}

#[test]
fn nobody_approves_twice() {
    let s = setup();
    let id = create_500(&s);
    let (a, b) = two_approvers(&s);
    s.escrow.set_approvers(&id, &vec![&s.env, a.clone(), b], &3);
    s.escrow.fund_escrow(&id);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    let h = cur(&s, &id, &0);
    s.escrow.approve_milestone(&id, &0, &h);
    assert_eq!(
        s.escrow.try_approve_milestone(&id, &0, &h),
        Err(Ok(Error::AlreadyApproved))
    );
    s.escrow.co_approve_milestone(&id, &0, &a, &h);
    assert_eq!(
        s.escrow.try_co_approve_milestone(&id, &0, &a, &h),
        Err(Ok(Error::AlreadyApproved))
    );
    assert_eq!(s.token.balance(&s.freelancer), 0);
}

#[test]
fn only_a_named_approver_can_co_approve() {
    let s = setup();
    let id = create_500(&s);
    let (a, stranger) = two_approvers(&s);
    s.escrow.set_approvers(&id, &vec![&s.env, a], &2);
    s.escrow.fund_escrow(&id);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    let h = cur(&s, &id, &0);
    for who in [
        stranger,
        s.freelancer.clone(),
        s.arbiter.clone(),
        s.client.clone(),
    ] {
        assert_eq!(
            s.escrow.try_co_approve_milestone(&id, &0, &who, &h),
            Err(Ok(Error::Unauthorized))
        );
    }
}

#[test]
fn co_approval_needs_the_approvers_own_signature() {
    let s = setup();
    let id = create_500(&s);
    let (a, _) = two_approvers(&s);
    s.escrow.set_approvers(&id, &vec![&s.env, a.clone()], &2);
    s.escrow.fund_escrow(&id);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    let h = cur(&s, &id, &0);
    s.env.mock_auths(&[]);
    assert!(s.escrow.try_co_approve_milestone(&id, &0, &a, &h).is_err());
}

#[test]
fn a_new_submission_starts_the_approvals_again() {
    let s = setup();
    let id = create_500(&s);
    let (a, _) = two_approvers(&s);
    s.escrow.set_approvers(&id, &vec![&s.env, a.clone()], &2);
    s.escrow.fund_escrow(&id);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    s.escrow.approve_milestone(&id, &0, &cur(&s, &id, &0));
    // The freelancer swaps the delivery: the earlier approval was for work that is gone.
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 2));
    assert_eq!(s.escrow.get_milestone(&id, &0).approvals.len(), 0);
    assert_eq!(
        s.escrow
            .try_co_approve_milestone(&id, &0, &a, &hash(&s.env, 1)),
        Err(Ok(Error::SubmissionMismatch))
    );
    s.escrow.co_approve_milestone(&id, &0, &a, &hash(&s.env, 2));
    assert_eq!(s.token.balance(&s.freelancer), 0);
    s.escrow.approve_milestone(&id, &0, &hash(&s.env, 2));
    assert_eq!(s.token.balance(&s.freelancer), 100);
}

#[test]
fn rejecting_clears_the_approvals() {
    let s = setup();
    let id = create_500(&s);
    let (a, _) = two_approvers(&s);
    s.escrow.set_approvers(&id, &vec![&s.env, a.clone()], &2);
    s.escrow.fund_escrow(&id);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    s.escrow
        .co_approve_milestone(&id, &0, &a, &cur(&s, &id, &0));
    s.escrow.reject_submission(&id, &0);
    assert_eq!(s.escrow.get_milestone(&id, &0).approvals.len(), 0);
    // Nothing left to approve until there is a new submission.
    assert_eq!(
        s.escrow
            .try_co_approve_milestone(&id, &0, &a, &hash(&s.env, 1)),
        Err(Ok(Error::InvalidMilestoneState))
    );
}

#[test]
fn a_disputed_milestone_cannot_be_approved() {
    let s = setup();
    let id = create_500(&s);
    let (a, _) = two_approvers(&s);
    s.escrow.set_approvers(&id, &vec![&s.env, a.clone()], &1);
    s.escrow.fund_escrow(&id);
    s.escrow.submit_milestone(&id, &0, &hash(&s.env, 1));
    s.escrow.raise_dispute(&id, &0, &s.freelancer);
    assert_eq!(
        s.escrow
            .try_co_approve_milestone(&id, &0, &a, &hash(&s.env, 1)),
        Err(Ok(Error::InvalidMilestoneState))
    );
}

#[test]
fn auto_approval_still_works_when_the_approvers_say_nothing() {
    let s = setup();
    let e = &s.env;
    let (a, b) = two_approvers(&s);
    let id = s.escrow.create_escrow(
        &s.client,
        &s.freelancer,
        &s.token.address,
        &None,
        &hash(e, 0),
        &(3 * 24 * 60 * 60),
        &vec![e, ms(e, "Only", 100, 0)],
    );
    s.escrow.set_approvers(&id, &vec![e, a, b], &3);
    s.escrow.fund_escrow(&id);
    s.escrow.submit_milestone(&id, &0, &hash(e, 1));
    e.ledger().with_mut(|l| l.timestamp += 3 * 24 * 60 * 60);
    s.escrow.claim_auto_approval(&id, &0, &hash(e, 1));
    assert_eq!(s.token.balance(&s.freelancer), 100);
}

#[test]
fn the_freelancer_can_still_walk_away_before_funding() {
    let s = setup();
    let id = create_500(&s);
    let (a, _) = two_approvers(&s);
    s.escrow.set_approvers(&id, &vec![&s.env, a], &2);
    s.escrow.cancel_escrow(&id, &s.freelancer);
    assert_eq!(s.escrow.get_escrow(&id).status, EscrowStatus::Cancelled);
}
