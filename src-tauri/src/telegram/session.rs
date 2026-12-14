//! A grammers `Session` persisted in Guard's own SQLite database, so the
//! Telegram authorisation survives restarts without a second database engine.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use grammers_client::session::types::{DcOption, PeerId, PeerInfo, UpdateState, UpdatesState};
use grammers_client::session::{BoxFuture, Session, SessionData};
use serde::{Deserialize, Serialize};

use crate::db::Store;

#[derive(Debug)]
pub struct GuardSessionError(pub String);

impl std::fmt::Display for GuardSessionError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}
impl std::error::Error for GuardSessionError {}

#[derive(Serialize, Deserialize)]
struct PersistedState {
    home_dc: i32,
    dc_options: Vec<DcOption>,
    updates_state: UpdatesState,
}

pub struct GuardSession {
    store: Arc<Store>,
    data: Mutex<SessionData>,
    /// Identity of the account this session is signed in as, once known.
    /// grammers asks for it through the `PeerId::self_user()` sentinel.
    self_id: Mutex<Option<PeerId>>,
}

fn is_self_user(info: &PeerInfo) -> bool {
    matches!(info, PeerInfo::User { is_self: Some(true), .. })
}

impl GuardSession {
    pub fn load(store: Arc<Store>) -> Self {
        let mut data = SessionData::default();
        if let Ok(Some(json)) = store.tg_get("state") {
            if let Ok(p) = serde_json::from_str::<PersistedState>(&json) {
                data.home_dc = p.home_dc;
                for dc in p.dc_options {
                    data.dc_options.insert(dc.id, dc);
                }
                data.updates_state = p.updates_state;
            }
        }
        if let Ok(peers) = store.tg_peers_all() {
            let mut map: HashMap<PeerId, PeerInfo> = HashMap::new();
            for p in peers {
                if let Ok(info) = serde_json::from_str::<PeerInfo>(&p) {
                    map.insert(info.id(), info);
                }
            }
            data.peer_infos = map;
        }
        let self_id = data.peer_infos.values().find(|i| is_self_user(i)).map(|i| i.id());
        GuardSession { store, data: Mutex::new(data), self_id: Mutex::new(self_id) }
    }

    /// True when a completed login is stored: the signed-in account is cached
    /// and the home datacenter has an authorisation key. The key alone is not
    /// enough, because one is generated on the very first connection, before
    /// any login.
    pub fn signed_in(&self) -> bool {
        if self.self_id.lock().map(|g| g.is_none()).unwrap_or(true) {
            return false;
        }
        let d = self.data.lock().unwrap_or_else(|p| p.into_inner());
        d.dc_options.get(&d.home_dc).map(|o| o.auth_key.is_some()).unwrap_or(false)
    }

    fn persist_state(&self, d: &SessionData) -> Result<(), GuardSessionError> {
        let p = PersistedState {
            home_dc: d.home_dc,
            dc_options: d.dc_options.values().cloned().collect(),
            updates_state: d.updates_state.clone(),
        };
        let json = serde_json::to_string(&p).map_err(|e| GuardSessionError(e.to_string()))?;
        self.store.tg_set("state", &json).map_err(|e| GuardSessionError(e.to_string()))
    }

    fn lock(&self) -> Result<std::sync::MutexGuard<'_, SessionData>, GuardSessionError> {
        self.data.lock().map_err(|_| GuardSessionError("session lock poisoned".into()))
    }
}

impl Session for GuardSession {
    type Error = GuardSessionError;

    fn home_dc_id(&self) -> Result<i32, Self::Error> {
        Ok(self.lock()?.home_dc)
    }

    fn set_home_dc_id(&self, dc_id: i32) -> BoxFuture<'_, Result<(), Self::Error>> {
        Box::pin(async move {
            let mut d = self.lock()?;
            d.home_dc = dc_id;
            self.persist_state(&d)
        })
    }

    fn dc_option(&self, dc_id: i32) -> Result<Option<DcOption>, Self::Error> {
        Ok(self.lock()?.dc_options.get(&dc_id).cloned())
    }

    fn set_dc_option(&self, dc_option: &DcOption) -> BoxFuture<'_, Result<(), Self::Error>> {
        let dc_option = dc_option.clone();
        Box::pin(async move {
            let mut d = self.lock()?;
            d.dc_options.insert(dc_option.id, dc_option);
            self.persist_state(&d)
        })
    }

    fn peer(&self, peer: PeerId) -> BoxFuture<'_, Result<Option<PeerInfo>, Self::Error>> {
        Box::pin(async move {
            // `self_user()` is a sentinel, not a stored id: resolve it to the
            // account that signed in, or `None` when nobody has.
            let key = if peer == PeerId::self_user() {
                let known = *self.self_id.lock().map_err(|_| GuardSessionError("session lock poisoned".into()))?;
                match known {
                    Some(id) => id,
                    None => return Ok(None),
                }
            } else {
                peer
            };
            Ok(self.lock()?.peer_infos.get(&key).cloned())
        })
    }

    fn cache_peer(&self, peer: PeerInfo) -> BoxFuture<'_, Result<(), Self::Error>> {
        Box::pin(async move {
            let stored = {
                let mut d = self.lock()?;
                let entry = d.peer_infos.entry(peer.id()).or_insert_with(|| peer.clone());
                entry.extend_info(&peer);
                entry.clone()
            };
            if is_self_user(&stored) {
                *self.self_id.lock().map_err(|_| GuardSessionError("session lock poisoned".into()))? = Some(stored.id());
            }
            let key = serde_json::to_string(&stored.id()).map_err(|e| GuardSessionError(e.to_string()))?;
            let json = serde_json::to_string(&stored).map_err(|e| GuardSessionError(e.to_string()))?;
            self.store.tg_peer_set(&key, &json).map_err(|e| GuardSessionError(e.to_string()))
        })
    }

    fn updates_state(&self) -> BoxFuture<'_, Result<UpdatesState, Self::Error>> {
        Box::pin(async move { Ok(self.lock()?.updates_state.clone()) })
    }

    fn set_update_state(&self, update: UpdateState) -> BoxFuture<'_, Result<(), Self::Error>> {
        Box::pin(async move {
            let mut d = self.lock()?;
            match update {
                UpdateState::All(s) => d.updates_state = s,
                UpdateState::Primary { pts, date, seq } => {
                    d.updates_state.pts = pts;
                    d.updates_state.date = date;
                    d.updates_state.seq = seq;
                }
                UpdateState::Secondary { qts } => d.updates_state.qts = qts,
                UpdateState::Channel { id, pts } => {
                    match d.updates_state.channels.iter_mut().find(|c| c.id == id) {
                        Some(c) => c.pts = pts,
                        None => d.updates_state.channels.push(grammers_client::session::types::ChannelState { id, pts }),
                    }
                }
            }
            self.persist_state(&d)
        })
    }
}
