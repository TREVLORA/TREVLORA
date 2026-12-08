use soroban_sdk::{contracttype, Address, Env};

use crate::{errors::Error, types::Escrow};

// ~30 days at 5s ledgers; entries are bumped to ~120 days on every touch.
pub(crate) const DAY_IN_LEDGERS: u32 = 17_280;
pub(crate) const BUMP_THRESHOLD: u32 = 30 * DAY_IN_LEDGERS;
pub(crate) const BUMP_AMOUNT: u32 = 120 * DAY_IN_LEDGERS;

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    PendingAdmin,
    NextId,
    AllowedToken(Address),
    Escrow(u64),
}

pub fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(BUMP_THRESHOLD, BUMP_AMOUNT);
}

pub fn get_admin(env: &Env) -> Address {
    env.storage().instance().get(&DataKey::Admin).unwrap()
}

pub fn set_admin(env: &Env, admin: &Address) {
    env.storage().instance().set(&DataKey::Admin, admin);
}

pub fn next_id(env: &Env) -> u64 {
    let id: u64 = env.storage().instance().get(&DataKey::NextId).unwrap_or(1);
    env.storage().instance().set(&DataKey::NextId, &(id + 1));
    id
}

pub fn is_token_allowed(env: &Env, token: &Address) -> bool {
    let key = DataKey::AllowedToken(token.clone());
    let allowed = env.storage().persistent().get(&key).unwrap_or(false);
    if allowed {
        env.storage()
            .persistent()
            .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);
    }
    allowed
}

pub fn set_token_allowed(env: &Env, token: &Address, allowed: bool) {
    let key = DataKey::AllowedToken(token.clone());
    if allowed {
        env.storage().persistent().set(&key, &true);
        env.storage()
            .persistent()
            .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);
    } else {
        env.storage().persistent().remove(&key);
    }
}

pub fn load_escrow(env: &Env, id: u64) -> Result<Escrow, Error> {
    // Any use of the contract keeps the instance (admin, id counter) alive too.
    bump_instance(env);
    let key = DataKey::Escrow(id);
    let escrow = env
        .storage()
        .persistent()
        .get(&key)
        .ok_or(Error::EscrowNotFound)?;
    env.storage()
        .persistent()
        .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);
    Ok(escrow)
}

pub fn save_escrow(env: &Env, escrow: &Escrow) {
    let key = DataKey::Escrow(escrow.id);
    env.storage().persistent().set(&key, escrow);
    env.storage()
        .persistent()
        .extend_ttl(&key, BUMP_THRESHOLD, BUMP_AMOUNT);
}

pub fn get_pending_admin(env: &Env) -> Option<Address> {
    env.storage().instance().get(&DataKey::PendingAdmin)
}

pub fn set_pending_admin(env: &Env, admin: &Address) {
    env.storage().instance().set(&DataKey::PendingAdmin, admin);
}

pub fn clear_pending_admin(env: &Env) {
    env.storage().instance().remove(&DataKey::PendingAdmin);
}
