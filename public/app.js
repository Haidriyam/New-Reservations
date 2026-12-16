// ===================================================
// REVIEW ROBOT - FRONTEND APP ENGINE
// Production-ready Auth Gate, Multi-Language & VIP Engine
// ===================================================

const API_BASE = '/api';

const state = {
  token: localStorage.getItem('rr_token') || '',
  user: null,
  currentTab: 'index',
  previousTab: 'index',
  matchedProduct: null,
  activeLuckyOrder: null,
  unpreparedOrder: null,
  publicConfig: {},
  lastTradeData: null,
  lastTeamData: null,
  lastRechargeInfo: null,
  lastRechargeRecords: null,
  lastOrdersStatus: 'all',
  lastOrdersData: null,
  lastWithdrawRecords: null,
  lastVipData: null
};

function t(key, vars) {
  if (window.I18N && typeof window.I18N.t === 'function') {
    return window.I18N.t(key, vars);
  }
  return key;
}

function tMsg(msg) {
  if (window.I18N && typeof window.I18N.translateServerMessage === 'function') {
    return window.I18N.translateServerMessage(msg);
  }
  return msg;
}

// DOM Selectors
const el = {
  authGateView: document.getElementById('auth-gate-view'),
  appMainView: document.getElementById('app-main-view'),

  pageTitle: document.getElementById('page-title'),
  headerBackBtn: document.getElementById('header-back-btn'),
  userBalanceVal: document.getElementById('user-balance-val'),
  completedTasksVal: document.getElementById('completed-tasks-val'),
  totalTasksVal: document.getElementById('total-tasks-val'),
  btnStartMatching: document.getElementById('btn-start-matching'),
  matchingBtnText: document.getElementById('matching-btn-text'),

  // Modals
  modalMatchedOrder: document.getElementById('modal-matched-order'),
  matchedProductTitle: document.getElementById('matched-product-title'),
  matchedProductImg: document.getElementById('matched-product-img'),
  matchedPriceVal: document.getElementById('matched-price-val'),
  matchedReturnVal: document.getElementById('matched-return-val'),
  matchedAmountVal: document.getElementById('matched-amount-val'),
  matchedHourVal: document.getElementById('matched-hour-val'),
  btnStartTrading: document.getElementById('btn-start-trading'),
  btnCancelTrading: document.getElementById('btn-cancel-trading'),

  modalLuckyOrder: document.getElementById('modal-lucky-order'),
  luckyPromptText: document.getElementById('lucky-prompt-text'),
  luckyDiffVal: document.getElementById('lucky-diff-val'),
  luckyReturnVal: document.getElementById('lucky-return-val'),
  luckyAmountVal: document.getElementById('lucky-amount-val'),
  luckyHourVal: document.getElementById('lucky-hour-val'),
  btnLuckyCancel: document.getElementById('btn-lucky-cancel'),
  btnLuckyConfirm: document.getElementById('btn-lucky-confirm'),

  modalUnfinishedOrder: document.getElementById('modal-unfinished-order'),
  btnUnfinishedCancel: document.getElementById('btn-unfinished-cancel'),
  btnUnfinishedConfirm: document.getElementById('btn-unfinished-confirm'),

  toastSuccess: document.getElementById('toast-success'),

  // Team
  teamBalanceVal: document.getElementById('team-balance-val'),
  teamCommissionVal: document.getElementById('team-commission-val'),
  btnReceiveCommission: document.getElementById('btn-receive-commission'),
  totalPeopleVal: document.getElementById('total-people-val'),
  teamTableBody: document.getElementById('team-table-body'),
  myInviteCodeDisplay: document.getElementById('my-invite-code-display'),
  btnCopyInvite: document.getElementById('btn-copy-invite'),

  // Recharge
  rechargeAddressText: document.getElementById('recharge-address-text'),
  rechargeQrImg: document.getElementById('recharge-qr-img'),
  btnCopyAddress: document.getElementById('btn-copy-address'),
  depositAmountInput: document.getElementById('deposit-amount-input'),
  depositTxidInput: document.getElementById('deposit-txid-input'),
  depositProofFile: document.getElementById('deposit-proof-file'),
  btnIRecharged: document.getElementById('btn-i-recharged'),

  // Orders
  ordersListContainer: document.getElementById('orders-list-container'),

  // Profile
  profileUsername: document.getElementById('profile-username'),
  profileInviteCode: document.getElementById('profile-invite-code'),
  profileBalance: document.getElementById('profile-balance'),
  profileFrozen: document.getElementById('profile-frozen'),
  withdrawAvailableBal: document.getElementById('withdraw-available-bal'),
  withdrawAmountInput: document.getElementById('withdraw-amount-input'),
  withdrawAddressInput: document.getElementById('withdraw-address-input'),
  withdrawPinInput: document.getElementById('withdraw-pin-input'),
  btnSubmitWithdraw: document.getElementById('btn-submit-withdraw')
};

function escapeHtml(str) {
  return String(str || '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

async function safeCopyText(text) {
  const val = String(text || '');
  if (!val) return false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(val);
      return true;
    }
  } catch (_) {}
  try {
    const ta = document.createElement('textarea');
    ta.value = val;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch (_) {
    return false;
  }
}

// Helper: API Fetch with Auth (VPN-resilient headers, no-store cache, timeout)
async function api(endpoint, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (state.token) {
    headers['Authorization'] = `Bearer ${state.token}`;
    headers['X-Auth-Token'] = state.token;
  }
  if (!headers['Accept']) {
    headers['Accept'] = 'application/json';
  }
  if (!headers['Content-Type'] && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 25000) : null;

  try {
    const res = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers,
      cache: 'no-store',
      credentials: 'same-origin',
      ...(controller ? { signal: controller.signal } : {})
    });
    if (timeoutId) clearTimeout(timeoutId);
    let data;
    try {
      data = await res.json();
    } catch (_) {
      data = { success: false, message: t('err_network') };
    }
    if (res.status === 401) {
      logoutUser();
    }
    return data;
  } catch (err) {
    if (timeoutId) clearTimeout(timeoutId);
    console.error('API Error:', err);
    return { success: false, message: t('err_network') };
  }
}

// Show "Successful operation" Toast
function showSuccessToast(callback) {
  if (!el.toastSuccess) {
    if (callback) callback();
    return;
  }
  el.toastSuccess.classList.add('active');
  setTimeout(() => {
    el.toastSuccess.classList.remove('active');
    if (callback) callback();
  }, 1200);
}

// -------------------------------------------------------------
// AUTHENTICATION VIEW GATEWAY (Sign In / Sign Up)
// -------------------------------------------------------------
function showAuthGate() {
  if (el.authGateView) el.authGateView.style.display = 'flex';
  if (el.appMainView) el.appMainView.style.display = 'none';
}

function showAppMain() {
  if (el.authGateView) el.authGateView.style.display = 'none';
  if (el.appMainView) el.appMainView.style.display = 'flex';

  if (state.user) {
    const deskUser = document.getElementById('desktop-header-username');
    if (deskUser) deskUser.textContent = state.user.username;
    const deskBal = document.getElementById('desktop-header-balance');
    if (deskBal) deskBal.textContent = parseFloat(state.user.balance || 0).toFixed(2);
  }

  switchTab('index');
}

function logoutUser() {
  localStorage.removeItem('rr_token');
  state.token = '';
  state.user = null;
  const passIn = document.getElementById('gate-login-password');
  if (passIn) passIn.value = '';
  showAuthGate();
}

const btnGateTabLogin = document.getElementById('btn-gate-tab-login');
const btnGateTabRegister = document.getElementById('btn-gate-tab-register');
const formGateLogin = document.getElementById('gate-form-login');
const formGateRegister = document.getElementById('gate-form-register');

function setAuthMode(mode) {
  if (mode === 'login') {
    btnGateTabLogin.classList.add('active');
    btnGateTabRegister.classList.remove('active');
    formGateLogin.style.display = 'block';
    formGateRegister.style.display = 'none';
  } else {
    btnGateTabRegister.classList.add('active');
    btnGateTabLogin.classList.remove('active');
    formGateLogin.style.display = 'none';
    formGateRegister.style.display = 'block';
  }
}

btnGateTabLogin.addEventListener('click', () => setAuthMode('login'));
btnGateTabRegister.addEventListener('click', () => setAuthMode('register'));
document.getElementById('link-to-register').addEventListener('click', (e) => {
  e.preventDefault();
  setAuthMode('register');
});
document.getElementById('link-to-login').addEventListener('click', (e) => {
  e.preventDefault();
  setAuthMode('login');
});

// Sign In Form Submit
formGateLogin.addEventListener('submit', async (e) => {
  e.preventDefault();
  const username = document.getElementById('gate-login-username').value.trim();
  const password = document.getElementById('gate-login-password').value;

  const btn = document.getElementById('gate-login-btn');
  const btnText = document.getElementById('gate-login-btn-text');
  btn.disabled = true;
  btnText.textContent = t('btn_signing_in');

  const data = await api('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password })
  });

  btn.disabled = false;
  btnText.textContent = t('btn_sign_in');

  if (data.success) {
    if (data.is_admin && data.redirect) {
      localStorage.setItem('rr_admin_token', data.token);
      localStorage.setItem('rr_admin_user', JSON.stringify(data.admin));
      window.location.href = data.redirect;
      return;
    }
    state.token = data.token;
    state.user = data.user;
    localStorage.setItem('rr_token', data.token);
    showAppMain();
  } else {
    alert(tMsg(data.message) || t('err_login'));
  }
});

// Sign Up / Register Form Submit
formGateRegister.addEventListener('submit', async (e) => {
  e.preventDefault();
  const username = document.getElementById('gate-reg-username').value.trim();
  const password = document.getElementById('gate-reg-password').value;
  const confirmPassword = document.getElementById('gate-reg-confirm-password').value;
  const invite_code = document.getElementById('gate-reg-invite-code').value.trim();
  const withdrawal_pin = document.getElementById('gate-reg-pin').value.trim();

  if (password.length < 6) {
    alert(t('err_pass_len'));
    return;
  }

  if (password !== confirmPassword) {
    alert(t('err_pass_match'));
    return;
  }

  if (!invite_code) {
    alert(t('err_invite_req'));
    return;
  }

  if (!/^\d{6}$/.test(withdrawal_pin)) {
    alert(t('err_pin_6'));
    return;
  }

  const btn = document.getElementById('gate-reg-btn');
  const btnText = document.getElementById('gate-reg-btn-text');
  btn.disabled = true;
  btnText.textContent = t('btn_creating_account');

  const data = await api('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username, password, invite_code, withdrawal_pin })
  });

  btn.disabled = false;
  btnText.textContent = t('btn_create_account');

  if (data.success) {
    state.token = data.token;
    state.user = data.user;
    localStorage.setItem('rr_token', data.token);
    alert(t('msg_reg_ok'));
    showAppMain();
  } else {
    alert(tMsg(data.message) || t('err_reg'));
  }
});

document.getElementById('desktop-btn-logout')?.addEventListener('click', logoutUser);

// -------------------------------------------------------------
// TAB NAVIGATION (Mobile & Desktop)
// -------------------------------------------------------------
function updateHeaderTitle(tabName) {
  const titles = {
    index: t('app_title'),
    order: t('nav_orders'),
    trade: t('nav_trade'),
    team: t('nav_team'),
    personal: t('nav_account_long'),
    recharge: t('deposit_usdt'),
    withdraw: t('page_withdrawal')
  };
  if (el.pageTitle) el.pageTitle.textContent = titles[tabName] || t('app_title');
}

function switchTab(tabName) {
  if (state.currentTab && state.currentTab !== tabName && state.currentTab !== 'recharge' && state.currentTab !== 'withdraw') {
    state.previousTab = state.currentTab;
  }
  state.currentTab = tabName;

  document.querySelectorAll('.nav-tab').forEach(tab => {
    if (tab.dataset.tab === tabName) tab.classList.add('active');
    else tab.classList.remove('active');
  });

  document.querySelectorAll('.desktop-nav-item').forEach(item => {
    if (item.dataset.tab === tabName) item.classList.add('active');
    else item.classList.remove('active');
  });

  document.querySelectorAll('.app-view').forEach(view => {
    view.style.display = 'none';
  });

  const targetView = document.getElementById(`view-${tabName}`);
  if (targetView) targetView.style.display = 'block';

  updateHeaderTitle(tabName);

  const appHeader = document.querySelector('.app-header');
  if (appHeader) appHeader.style.display = 'flex';

  const mobileBrand = document.getElementById('mobile-header-brand');
  if (tabName === 'recharge' || tabName === 'withdraw') {
    if (el.headerBackBtn) {
      el.headerBackBtn.style.display = 'flex';
      el.headerBackBtn.style.visibility = 'visible';
    }
    if (mobileBrand) mobileBrand.style.display = 'none';
  } else {
    if (el.headerBackBtn) el.headerBackBtn.style.display = 'none';
    if (mobileBrand) mobileBrand.style.display = 'flex';
  }

  const appContent = document.querySelector('.app-content');
  if (appContent) appContent.scrollTop = 0;

  if (tabName === 'index') loadIndexView();
  if (tabName === 'trade') loadTradeStatus();
  if (tabName === 'team') loadTeamData();
  if (tabName === 'order') loadOrders('all');
  if (tabName === 'recharge') loadRechargeInfo();
  if (tabName === 'personal') loadUserProfile();
  if (tabName === 'withdraw') loadWithdrawalView();
}

// -------------------------------------------------------------
// 0. INDEX / HOME VIEW LOGIC
// -------------------------------------------------------------
let indexTickerInterval = null;
let hallOfFameInterval = null;

const tickerRecords = [
  { user: '312***158', actionKey: 'action_recharge', amount: '2670USDT' },
  { user: '07***250', actionKey: 'action_withdraw_success', amount: '1494USDT' },
  { user: '815***265', actionKey: 'action_recharge', amount: '1720USDT' },
  { user: '139***811', actionKey: 'action_withdraw_success', amount: '1523USDT' },
  { user: '019***479', actionKey: 'action_withdraw_success', amount: '1124USDT' },
  { user: '456***542', actionKey: 'action_withdraw_success', amount: '625USDT' },
  { user: '356***453', actionKey: 'action_withdraw_success', amount: '1849USDT' },
  { user: '921***402', actionKey: 'action_recharge', amount: '3200USDT' }
];

let tickerIndex = 0;
function renderCurrentTickerText() {
  const tickerEl = document.getElementById('index-news-ticker-text');
  if (!tickerEl) return;
  const item = tickerRecords[tickerIndex % tickerRecords.length];
  tickerEl.textContent = `${item.user} ${t(item.actionKey)} ${item.amount}`;
}

function startIndexTicker() {
  renderCurrentTickerText();
  if (indexTickerInterval) return;
  const tickerEl = document.getElementById('index-news-ticker-text');
  if (!tickerEl) return;

  indexTickerInterval = setInterval(() => {
    tickerIndex = (tickerIndex + 1) % tickerRecords.length;
    tickerEl.style.opacity = '0';
    tickerEl.style.transform = 'translateY(-6px)';
    setTimeout(() => {
      renderCurrentTickerText();
      tickerEl.style.opacity = '1';
      tickerEl.style.transform = 'translateY(0)';
    }, 250);
  }, 2800);
}

const hallOfFameRecords = [
  { user: '815***265', actionKey: 'action_recharge', amount: '1720USDT' },
  { user: '139***811', actionKey: 'action_withdraw_success', amount: '1523USDT' },
  { user: '017***056', actionKey: 'action_withdraw_success', amount: '951USDT' },
  { user: '456***542', actionKey: 'action_withdraw_success', amount: '625USDT' },
  { user: '301***326', actionKey: 'action_recharge', amount: '525USDT' },
  { user: '312***158', actionKey: 'action_recharge', amount: '2670USDT' },
  { user: '019***479', actionKey: 'action_withdraw_success', amount: '1124USDT' },
  { user: '356***453', actionKey: 'action_withdraw_success', amount: '1849USDT' },
  { user: '921***402', actionKey: 'action_recharge', amount: '3200USDT' },
  { user: '084***771', actionKey: 'action_withdraw_success', amount: '2150USDT' },
  { user: '553***109', actionKey: 'action_recharge', amount: '800USDT' },
  { user: '612***899', actionKey: 'action_withdraw_success', amount: '1494USDT' }
];

let fameCurrentIndex = 0;
function renderHallOfFame() {
  const container = document.getElementById('hall-of-fame-list');
  if (!container) return;

  const items = [];
  for (let i = 0; i < 5; i++) {
    const item = hallOfFameRecords[(fameCurrentIndex + i) % hallOfFameRecords.length];
    items.push(`
      <div class="fame-row">
        <span class="fame-user">${item.user}</span>
        <span class="fame-action">${escapeHtml(t(item.actionKey))}</span>
        <span class="fame-amount">${item.amount}</span>
      </div>
    `);
  }
  container.innerHTML = items.join('');
}

function startHallOfFame() {
  renderHallOfFame();
  if (hallOfFameInterval) return;
  hallOfFameInterval = setInterval(() => {
    fameCurrentIndex = (fameCurrentIndex + 1) % hallOfFameRecords.length;
    renderHallOfFame();
  }, 2400);
}

function loadIndexView() {
  const cumEl = document.getElementById('index-cumulative-income');
  if (cumEl) {
    const bal = state.user && state.user.balance !== undefined ? parseFloat(state.user.balance) : 0;
    cumEl.textContent = (isNaN(bal) ? 0 : bal).toFixed(2);
  }

  startIndexTicker();
  startHallOfFame();
}

function renderHelpVipTable() {
  const tbody = document.getElementById('help-vip-table-body');
  if (!tbody) return;
  const rows = [
    { vip: 1, tasks: 60, rate: '0.60%', plus: false },
    { vip: 2, tasks: 70, rate: '0.80%', plus: false },
    { vip: 3, tasks: 80, rate: '1.00%', plus: false },
    { vip: 4, tasks: 90, rate: '1.20%', plus: false },
    { vip: 5, tasks: 100, rate: '1.50%', plus: false },
    { vip: '6+', tasks: 110, rate: '1.80%+', plus: true }
  ];
  tbody.innerHTML = rows.map(r => `
    <tr>
      <td>${escapeHtml(t('vip_n', { n: r.vip }))}</td>
      <td>${escapeHtml(r.plus ? t('help_tasks_plus', { n: r.tasks }) : t('help_tasks_unit', { n: r.tasks }))}</td>
      <td>${r.rate}</td>
    </tr>
  `).join('');
}

// -------------------------------------------------------------
// 1. TRADE LOGIC
// -------------------------------------------------------------
function renderTradeData(data) {
  if (!data || !data.success) return;
  el.userBalanceVal.textContent = parseFloat(data.balance).toFixed(2);
  el.completedTasksVal.textContent = data.completed_tasks;
  el.totalTasksVal.textContent = data.total_task;

  const todayBen = parseFloat(data.today_benefits !== undefined ? data.today_benefits : (data.cycle_profit || 0)).toFixed(2);
  const todayBenEl = document.getElementById('today-benefits-val');
  if (todayBenEl) todayBenEl.textContent = `${todayBen} USDT`;

  const personalBenEl = document.getElementById('personal-today-benefits');
  if (personalBenEl) personalBenEl.textContent = todayBen;

  const pbTotalEl = document.getElementById('pb-total-benefits');
  if (pbTotalEl) pbTotalEl.textContent = `${todayBen} USDT`;

  const pbMatchingEl = document.getElementById('pb-matching-profit');
  if (pbMatchingEl) pbMatchingEl.textContent = `${parseFloat(data.matching_profit || 0).toFixed(2)} USDT`;

  const pbTasksText = document.getElementById('pb-tasks-completed-text');
  if (pbTasksText) pbTasksText.textContent = t('pb_tasks_done', { done: data.completed_tasks, total: data.total_task });

  const pbLuckyEl = document.getElementById('pb-lucky-profit');
  if (pbLuckyEl) pbLuckyEl.textContent = `${parseFloat(data.lucky_profit || 0).toFixed(2)} USDT`;

  const pbLuckyText = document.getElementById('pb-lucky-count-text');
  if (pbLuckyText) pbLuckyText.textContent = t('pb_special_alloc', { n: data.lucky_count || 0 });

  const pbTeamEl = document.getElementById('pb-team-profit');
  if (pbTeamEl) pbTeamEl.textContent = `${parseFloat(data.team_profit || 0).toFixed(2)} USDT`;

  const pbMaxText = document.getElementById('pb-max-profit-text');
  if (pbMaxText) pbMaxText.textContent = t('pb_cycle_cap', { amount: parseFloat(data.max_profit || 10).toFixed(2) });

  const pct = Math.min(100, Math.round((parseInt(data.completed_tasks || 0) / parseInt(data.total_task || 60)) * 100));
  const pbPct = document.getElementById('pb-progress-pct');
  if (pbPct) pbPct.textContent = `${pct}%`;
  const pbFill = document.getElementById('pb-progress-fill');
  if (pbFill) pbFill.style.width = `${pct}%`;

  const pbBadge = document.getElementById('pb-cycle-badge');
  if (pbBadge) {
    if (parseInt(data.completed_tasks) >= parseInt(data.total_task)) {
      pbBadge.textContent = t('pb_completed_cycle');
      pbBadge.style.background = '#dcfce7';
      pbBadge.style.color = '#15803d';
    } else {
      pbBadge.textContent = t('pb_active_cycle');
      pbBadge.style.background = '#ffedd5';
      pbBadge.style.color = '#ea580c';
    }
  }

  const pbLogList = document.getElementById('pb-log-list');
  if (pbLogList) {
    if (data.recent_profits && data.recent_profits.length > 0) {
      pbLogList.innerHTML = data.recent_profits.map(o => `
        <div class="pb-log-item">
          <div class="pb-log-left">
            <span class="pb-log-prod">${o.is_lucky_order ? `<span style="color:#ea580c; font-weight:700;">${escapeHtml(t('pb_lucky_tag'))}</span> ` : ''}${escapeHtml(o.product_name)}</span>
            <span class="pb-log-time">${escapeHtml(o.created_at || t('completed'))} • <code style="color:#64748b;">${escapeHtml(o.order_no)}</code></span>
          </div>
          <div class="pb-log-right">
            <div class="pb-log-profit">+${parseFloat(o.commission).toFixed(2)} USDT</div>
            <div style="font-size:10px; color:#64748b;">${parseFloat(o.amount).toFixed(2)} USDT</div>
          </div>
        </div>
      `).join('');
    } else {
      pbLogList.innerHTML = `<div class="pb-empty-log">${escapeHtml(t('pb_empty_log'))}</div>`;
    }
  }

  const deskBal = document.getElementById('desktop-header-balance');
  if (deskBal) deskBal.textContent = parseFloat(data.balance).toFixed(2);
  const deskUser = document.getElementById('desktop-header-username');
  if (deskUser && state.user) deskUser.textContent = state.user.username;

  const vipLvl = parseInt(data.vip_level || state.user?.vip_level || 1, 10);
  const ratePct = (parseFloat(data.vip_commission_rate || 0.006) * 100).toFixed(2) + '%';
  const tradeVipBadge = document.getElementById('trade-vip-badge');
  if (tradeVipBadge) tradeVipBadge.textContent = `👑 ${t('vip_n', { n: vipLvl })}`;
  const tradeRateEl = document.getElementById('trade-expected-rate');
  if (tradeRateEl) tradeRateEl.textContent = ratePct;
  const pbRateEl = document.getElementById('pb-rate-label');
  if (pbRateEl) pbRateEl.textContent = t('pb_task_reviews', { rate: ratePct });
}

async function loadTradeStatus() {
  const data = await api('/trade/status');
  if (data.success) {
    state.lastTradeData = data;
    renderTradeData(data);
  }
}

document.getElementById('btn-toggle-profit-breakdown')?.addEventListener('click', () => {
  const card = document.getElementById('profit-breakdown-card');
  const chevron = document.getElementById('profit-chevron');
  if (card) {
    const isHidden = card.style.display === 'none';
    card.style.display = isHidden ? 'block' : 'none';
    if (chevron) {
      chevron.style.transform = isHidden ? 'rotate(180deg)' : 'rotate(0deg)';
    }
  }
});

// "Start Matching" Handler
el.btnStartMatching.addEventListener('click', async () => {
  if (!state.token) {
    showAuthGate();
    return;
  }

  el.btnStartMatching.disabled = true;
  el.matchingBtnText.innerHTML = `<span class="spinner"></span> ${escapeHtml(t('matching_dots'))}`;

  setTimeout(async () => {
    const data = await api('/trade/start-matching', { method: 'POST' });

    el.btnStartMatching.disabled = false;
    el.matchingBtnText.textContent = t('start_matching');

    if (!data.success && data.code === 'TASKS_NOT_ALLOWED') {
      alert(tMsg(data.message) || t('err_tasks_paused'));
      return;
    }

    if (!data.success && data.code === 'UNFINISHED_ORDER') {
      state.unpreparedOrder = data.order;
      el.modalUnfinishedOrder.classList.add('active');
      return;
    }

    if (!data.success) {
      alert(tMsg(data.message) || t('err_matching_failed'));
      return;
    }

    if (data.is_lucky_order && data.insufficient_balance) {
      state.activeLuckyOrder = data;
      if (el.luckyPromptText) {
        el.luckyPromptText.innerHTML = t('lucky_prompt_html', { diff: escapeHtml(data.difference) });
      }
      el.luckyReturnVal.textContent = data.order.expected_return;
      el.luckyAmountVal.textContent = data.order.amount;
      el.luckyHourVal.textContent = data.order.transaction_hour;
      el.modalLuckyOrder.classList.add('active');
      return;
    }

    if (data.product) {
      state.matchedProduct = data.product;
      el.matchedProductTitle.textContent = data.product.name;
      el.matchedProductImg.src = data.product.image_url;
      el.matchedPriceVal.textContent = data.product.price;
      el.matchedReturnVal.textContent = data.product.expected_return;
      el.matchedAmountVal.textContent = data.product.price;
      el.matchedHourVal.textContent = data.product.transaction_hour;
      el.modalMatchedOrder.classList.add('active');
    }
  }, 1200);
});

// "Start Trading" in Normal Order Dialog
el.btnStartTrading.addEventListener('click', async () => {
  if (!state.matchedProduct) return;

  el.btnStartTrading.disabled = true;
  el.btnStartTrading.innerHTML = `<span class="spinner"></span> ${escapeHtml(t('in_transaction'))}`;

  setTimeout(async () => {
    const data = await api('/trade/submit-order', {
      method: 'POST',
      body: JSON.stringify({
        product_id: state.matchedProduct.id,
        product_name: state.matchedProduct.name,
        product_image: state.matchedProduct.image_url,
        amount: state.matchedProduct.price,
        expected_return: state.matchedProduct.expected_return,
        trigger_id: state.matchedProduct.trigger_id || undefined
      })
    });

    el.modalMatchedOrder.classList.remove('active');
    el.btnStartTrading.disabled = false;
    el.btnStartTrading.textContent = t('start_trading');

    if (data.success) {
      showSuccessToast(() => {
        el.userBalanceVal.textContent = parseFloat(data.new_balance).toFixed(2);
        el.completedTasksVal.textContent = data.completed_tasks;
        loadTradeStatus();
      });
    } else {
      alert(tMsg(data.message) || t('err_tx_failed'));
    }
  }, 1400);
});

el.btnCancelTrading.addEventListener('click', () => {
  el.modalMatchedOrder.classList.remove('active');
});

el.btnLuckyConfirm.addEventListener('click', () => {
  el.modalLuckyOrder.classList.remove('active');
  switchTab('recharge');
});

el.btnLuckyCancel.addEventListener('click', () => {
  el.modalLuckyOrder.classList.remove('active');
});

el.btnUnfinishedConfirm.addEventListener('click', () => {
  el.modalUnfinishedOrder.classList.remove('active');
  switchTab('order');
  loadOrders('unprepared');
});

el.btnUnfinishedCancel.addEventListener('click', () => {
  el.modalUnfinishedOrder.classList.remove('active');
});

// -------------------------------------------------------------
// 2. TEAM LOGIC
// -------------------------------------------------------------
function renderTeamData(data) {
  if (!data || !data.success) return;
  el.teamBalanceVal.textContent = `$${parseFloat(data.balance).toFixed(2)}`;
  el.teamCommissionVal.textContent = `$${parseFloat(data.commission).toFixed(2)}`;
  el.totalPeopleVal.textContent = data.total_people;
  el.myInviteCodeDisplay.textContent = data.invite_code;

  const badgeEl = document.getElementById('partner-status-badge');
  const boxEl = document.getElementById('partner-active-box');
  const formEl = document.getElementById('partner-bind-form');
  const nameEl = document.getElementById('partner-username-display');
  const descEl = document.getElementById('partner-active-desc');
  const profLabel = document.getElementById('profile-partner-label');
  const unbindBtn = document.getElementById('btn-unbind-partner');
  const lockNoteEl = document.getElementById('partner-lock-note');

  if (descEl) {
    descEl.textContent = t('partner_desc', { tasks: data.partner_daily_tasks || state.user?.max_daily_tasks || 60 });
  }

  if (data.is_bound && data.bound_partner) {
    if (badgeEl) {
      badgeEl.textContent = data.can_unbind ? t('linked_team') : t('locked_team');
      badgeEl.style.background = '#dcfce7';
      badgeEl.style.color = '#15803d';
    }
    if (nameEl) nameEl.textContent = data.bound_partner;
    if (boxEl) boxEl.style.display = 'block';
    if (formEl) formEl.style.display = 'none';
    if (profLabel) profLabel.textContent = `${data.bound_partner} ›`;

    if (data.can_unbind) {
      const secs = Math.max(0, parseInt(data.unbind_remaining_seconds || 0, 10));
      const hrs = Math.floor(secs / 3600);
      const mins = Math.floor((secs % 3600) / 60);
      if (unbindBtn) unbindBtn.style.display = 'inline-block';
      if (lockNoteEl) {
        lockNoteEl.classList.remove('is-locked');
        lockNoteEl.textContent = t('partner_unlock_note', { h: hrs, m: mins });
      }
    } else {
      if (unbindBtn) unbindBtn.style.display = 'none';
      if (lockNoteEl) {
        lockNoteEl.classList.add('is-locked');
        lockNoteEl.textContent = t('partner_locked_note');
      }
    }
  } else {
    if (badgeEl) {
      badgeEl.textContent = t('not_bound');
      badgeEl.style.background = '#f1f5f9';
      badgeEl.style.color = '#64748b';
    }
    if (boxEl) boxEl.style.display = 'none';
    if (formEl) formEl.style.display = 'flex';
    if (profLabel) profLabel.textContent = `${t('not_bound')} ›`;
    if (unbindBtn) unbindBtn.style.display = 'none';
  }

  if (data.team && data.team.length > 0) {
    el.teamTableBody.innerHTML = data.team.map(m => {
      const stateLabel = String(m.state || '').toLowerCase() === 'frozen' ? t('state_frozen') : t('state_open');
      return `
        <tr>
          <td style="font-weight: 500;">${escapeHtml(m.username)}</td>
          <td>${parseFloat(m.contributions || 0).toFixed(2)}</td>
          <td class="state-col">${escapeHtml(stateLabel)}</td>
        </tr>
      `;
    }).join('');
  } else {
    el.teamTableBody.innerHTML = `<tr><td colspan="3" style="color: #9ca3af; padding: 24px;">${escapeHtml(t('no_team_members'))}</td></tr>`;
  }
}

async function loadTeamData() {
  const data = await api('/team/info');
  if (data.success) {
    state.lastTeamData = data;
    renderTeamData(data);
  }
}

document.getElementById('btn-bind-partner')?.addEventListener('click', async () => {
  const inputEl = document.getElementById('input-bind-partner');
  const target = inputEl ? inputEl.value.trim() : '';
  if (!target) {
    alert(t('err_enter_partner'));
    return;
  }
  const data = await api('/user/bind-partner', {
    method: 'POST',
    body: JSON.stringify({ partner_username: target })
  });
  if (data.success) {
    alert(tMsg(data.message));
    if (inputEl) inputEl.value = '';
    loadTeamData();
  } else {
    alert(tMsg(data.message) || t('err_bind_partner'));
  }
});

document.getElementById('btn-unbind-partner')?.addEventListener('click', async () => {
  if (!confirm(t('confirm_unbind'))) return;
  const data = await api('/user/unbind-partner', { method: 'POST' });
  if (data.success) {
    alert(tMsg(data.message));
    loadTeamData();
  } else {
    alert(tMsg(data.message) || t('err_unbind_partner'));
  }
});

document.getElementById('menu-btn-bind-partner')?.addEventListener('click', () => {
  switchTab('team');
  const inp = document.getElementById('input-bind-partner');
  if (inp) inp.focus();
});

el.btnReceiveCommission.addEventListener('click', async () => {
  if (el.btnReceiveCommission.disabled) return;
  el.btnReceiveCommission.disabled = true;
  const data = await api('/team/claim-commission', { method: 'POST' });
  el.btnReceiveCommission.disabled = false;
  if (data.success) {
    showSuccessToast(() => {
      el.teamBalanceVal.textContent = `$${parseFloat(data.new_balance).toFixed(2)}`;
      el.teamCommissionVal.textContent = `$0.00`;
    });
  } else {
    alert(tMsg(data.message) || t('err_no_comm'));
  }
});

el.btnCopyInvite.addEventListener('click', async () => {
  const code = el.myInviteCodeDisplay.textContent;
  if (code && code !== '-') {
    await safeCopyText(code);
    alert(t('msg_invite_copied', { code }));
  }
});

// -------------------------------------------------------------
// 3. RECHARGE LOGIC
// -------------------------------------------------------------
function renderRechargeView() {
  const minDep = state.publicConfig?.min_deposit || 20;
  const maxDep = state.publicConfig?.max_deposit || 100000;
  if (el.depositAmountInput) {
    el.depositAmountInput.placeholder = t('ph_min_dep', { min: minDep });
  }
  const instrEl = document.getElementById('recharge-instruction-text');
  if (instrEl) {
    instrEl.textContent = t('recharge_instr', { min: minDep, max: maxDep });
  }

  const data = state.lastRechargeInfo;
  if (data && data.success) {
    el.rechargeAddressText.textContent = data.deposit_address;
    if (data.qr_code && el.rechargeQrImg) {
      el.rechargeQrImg.onerror = () => {
        el.rechargeQrImg.style.display = 'none';
      };
      el.rechargeQrImg.style.display = '';
      el.rechargeQrImg.src = data.qr_code;
    }
  }

  if (el.btnCopyAddress) {
    el.btnCopyAddress.textContent = t('copy');
  }

  const listEl = document.getElementById('recharge-history-list');
  const recData = state.lastRechargeRecords;
  if (listEl && recData && recData.success) {
    const records = recData.records || [];
    if (records.length === 0) {
      listEl.innerHTML = `<div class="tx-history-empty">${escapeHtml(t('no_dep_records'))}</div>`;
    } else {
      listEl.innerHTML = records.map(r => {
        const st = (r.status || 'pending').toLowerCase();
        const stCls = st === 'approved' ? 'st-approved' : (st === 'rejected' ? 'st-rejected' : 'st-pending');
        const stLabel = t(`st_${st}`) !== `st_${st}` ? t(`st_${st}`) : st;
        return `
          <div class="tx-history-item">
            <div class="tx-history-top">
              <span class="tx-history-amount">+${parseFloat(r.amount || 0).toFixed(2)} USDT</span>
              <span class="tx-history-status ${stCls}">${escapeHtml(stLabel)}</span>
            </div>
            <div class="tx-history-meta">
              <div><strong>${escapeHtml(t('txid_short'))}</strong> ${escapeHtml(r.txid || t('not_provided'))}</div>
              <div><strong>${escapeHtml(t('submitted_lbl'))}</strong> ${escapeHtml((r.created_at || '').slice(0, 16))}</div>
              ${r.processed_at ? `<div><strong>${escapeHtml(t('processed_lbl'))}</strong> ${escapeHtml(r.processed_at.slice(0, 16))}</div>` : ''}
              ${r.proof_image ? `<div><strong>${escapeHtml(t('receipt_lbl'))}</strong> <a class="tx-history-proof-link" href="${escapeHtml(r.proof_image)}" target="_blank" rel="noopener">${escapeHtml(t('view_receipt'))}</a></div>` : ''}
            </div>
            ${r.admin_notes ? `<div class="tx-history-notes"><strong>${escapeHtml(t('notes_lbl'))}</strong> ${escapeHtml(r.admin_notes)}</div>` : ''}
          </div>
        `;
      }).join('');
    }
  }
}

async function loadRechargeInfo() {
  const [data, config, recData] = await Promise.all([
    api('/recharge/info'),
    api('/system/public-config'),
    api('/recharge/records')
  ]);
  if (config && config.success) {
    state.publicConfig = config;
  }
  if (data) state.lastRechargeInfo = data;
  if (recData) state.lastRechargeRecords = recData;
  renderRechargeView();
}

window.setRechargeAmount = function(val) {
  el.depositAmountInput.value = val;
};

el.btnCopyAddress.addEventListener('click', async () => {
  const addr = el.rechargeAddressText.textContent.trim();
  await safeCopyText(addr);
  el.btnCopyAddress.textContent = t('copied');
  setTimeout(() => {
    el.btnCopyAddress.textContent = t('copy');
  }, 1500);
});

el.btnIRecharged.addEventListener('click', async () => {
  if (el.btnIRecharged.disabled) return;
  const amount = el.depositAmountInput.value;
  const txid = el.depositTxidInput.value;
  const file = el.depositProofFile.files[0];

  const minDep = state.publicConfig?.min_deposit || 20;
  const maxDep = state.publicConfig?.max_deposit || 100000;
  const amtNum = parseFloat(amount);
  if (!amount || isNaN(amtNum) || amtNum < minDep || (maxDep > 0 && amtNum > maxDep)) {
    alert(t('err_dep_range', { min: minDep, max: maxDep }));
    return;
  }

  const formData = new FormData();
  formData.append('amount', amount);
  formData.append('txid', txid);
  if (file) formData.append('proof', file);

  el.btnIRecharged.disabled = true;
  const data = await api('/recharge/submit', {
    method: 'POST',
    body: formData
  });
  el.btnIRecharged.disabled = false;

  if (data.success) {
    showSuccessToast(() => {
      alert(t('msg_dep_submitted'));
      el.depositAmountInput.value = '';
      el.depositTxidInput.value = '';
      if (el.depositProofFile) el.depositProofFile.value = '';
      loadRechargeInfo();
    });
  } else {
    alert(tMsg(data.message) || t('err_dep_failed'));
  }
});

// -------------------------------------------------------------
// 4. ORDER HISTORY & UNPREPARED ORDERS
// -------------------------------------------------------------
function renderOrdersData(data) {
  if (!data || !data.success) return;
  if (!data.orders || data.orders.length === 0) {
    el.ordersListContainer.innerHTML = `
      <div style="text-align: center; padding: 40px 16px; color: #94a3b8; font-size: 14px;">
        ${escapeHtml(t('no_orders_found'))}
      </div>
    `;
    return;
  }

  el.ordersListContainer.innerHTML = data.orders.map(o => {
    const statusClass = o.status === 'completed' ? 'status-completed' : (o.status === 'unprepared' ? 'status-unprepared' : 'status-default');
    const statusLabel = o.status === 'completed'
      ? t('st_completed')
      : (o.status === 'unprepared' ? t('st_unprepared') : String(o.status || '').toUpperCase());
    return `
    <div class="order-card">
      <div class="order-card-head">
        <span class="order-card-no">${escapeHtml(t('order_no', { no: o.order_no }))}</span>
        <span class="order-card-status ${statusClass}">${escapeHtml(statusLabel)}</span>
      </div>
      <div class="order-card-body">
        <img class="order-card-img" src="${escapeHtml(o.product_image || 'https://images.unsplash.com/photo-1546435770-a3e426bf472b?w=100')}" alt="${escapeHtml(o.product_name || 'Product')}">
        <div class="order-card-info">
          <div class="order-card-title">${escapeHtml(o.product_name)}</div>
          <div class="order-card-amount">USDT ${parseFloat(o.amount).toFixed(2)}</div>
        </div>
      </div>
      <div class="order-card-footer">
        <span>${escapeHtml(t('expected_return_lbl'))} <strong style="color: #ea580c;">+${parseFloat(o.commission).toFixed(2)} USDT</strong></span>
        <span>${escapeHtml((o.created_at || '').slice(0, 16))}</span>
      </div>
      ${o.status === 'unprepared' ? `
        <button type="button" class="order-card-btn" onclick="completeUnpreparedOrder(${o.id})">
          ${escapeHtml(t('pay_complete_order'))}
        </button>
      ` : ''}
    </div>
    `;
  }).join('');
}

async function loadOrders(status = 'all') {
  state.lastOrdersStatus = status;
  document.querySelectorAll('.order-subtab').forEach(b => {
    if (b.dataset.sub === status) b.classList.add('active');
    else b.classList.remove('active');
  });

  const data = await api(`/orders?status=${status}`);
  if (data.success) {
    state.lastOrdersData = data;
    renderOrdersData(data);
  }
}

window.completeUnpreparedOrder = async function(orderId) {
  const data = await api('/trade/complete-unprepared-order', {
    method: 'POST',
    body: JSON.stringify({ order_id: orderId })
  });

  if (data.success) {
    showSuccessToast(() => {
      loadOrders('unprepared');
      loadTradeStatus();
    });
  } else {
    if (data.code === 'INSUFFICIENT_BALANCE') {
      alert(tMsg(data.message));
      switchTab('recharge');
    } else {
      alert(tMsg(data.message) || t('err_order_complete'));
    }
  }
};

document.querySelectorAll('.order-subtab').forEach(b => {
  b.addEventListener('click', () => loadOrders(b.dataset.sub));
});

// -------------------------------------------------------------
// 5. PERSONAL / PROFILE & WITHDRAWAL
// -------------------------------------------------------------
function renderUserProfile(user) {
  if (!user) return;
  el.profileUsername.textContent = user.username;
  el.profileInviteCode.textContent = user.invite_code;
  el.profileBalance.textContent = parseFloat(user.balance).toFixed(2);
  el.profileFrozen.textContent = parseFloat(user.frozen_balance).toFixed(2);

  const personalBen = document.getElementById('personal-today-benefits');
  if (personalBen) {
    personalBen.textContent = parseFloat(user.cycle_profit || 0).toFixed(2);
  }

  const deskBal = document.getElementById('desktop-header-balance');
  if (deskBal) deskBal.textContent = parseFloat(user.balance).toFixed(2);
  const deskUser = document.getElementById('desktop-header-username');
  if (deskUser) deskUser.textContent = user.username;

  const vipLvl = parseInt(user.vip_level || 1, 10);
  const vipBadge = document.getElementById('profile-vip-badge');
  if (vipBadge) vipBadge.textContent = t('vip_n', { n: vipLvl });
  const vipMenuLabel = document.getElementById('profile-vip-label');
  if (vipMenuLabel) {
    vipMenuLabel.textContent = vipLvl >= 2
      ? t('vip_active_lbl', { vip: vipLvl })
      : t('vip_upgrade_lbl', { vip: vipLvl });
  }

  const partnerLabel = document.getElementById('profile-partner-label');
  if (partnerLabel) {
    partnerLabel.textContent = user.bound_partner_username
      ? `${user.bound_partner_username} ›`
      : `${t('not_bound')} ›`;
  }
}

async function loadUserProfile() {
  const data = await api('/user/profile');
  if (data.success && data.user) {
    state.user = data.user;
    renderUserProfile(data.user);
  }
}

function renderWithdrawalView() {
  const minWith = state.publicConfig?.min_withdraw || 30;
  if (el.withdrawAmountInput) {
    el.withdrawAmountInput.placeholder = t('ph_min_withdraw', { min: minWith });
  }

  if (state.user) {
    el.withdrawAvailableBal.textContent = `${parseFloat(state.user.balance).toFixed(2)} USDT`;
    if (state.user.trc20_address && !el.withdrawAddressInput.value.trim()) {
      el.withdrawAddressInput.value = state.user.trc20_address;
    }
    const taskStatusEl = document.getElementById('withdraw-task-status');
    if (taskStatusEl) {
      const completed = state.user.completed_tasks || 0;
      const max = state.user.max_daily_tasks || 60;
      if (completed < max) {
        taskStatusEl.style.background = '#fff7ed';
        taskStatusEl.style.borderColor = '#fed7aa';
        taskStatusEl.style.color = '#ea580c';
        taskStatusEl.innerHTML = t('withdraw_progress_locked', { completed, max });
      } else {
        taskStatusEl.style.background = '#f0fdf4';
        taskStatusEl.style.borderColor = '#bbf7d0';
        taskStatusEl.style.color = '#16a34a';
        taskStatusEl.innerHTML = t('withdraw_progress_unlocked', { completed, max });
      }
    }
  }

  const listEl = document.getElementById('withdraw-history-list');
  const recData = state.lastWithdrawRecords;
  if (listEl && recData && recData.success) {
    const records = recData.records || [];
    if (records.length === 0) {
      listEl.innerHTML = `<div class="tx-history-empty">${escapeHtml(t('no_withdraw_records'))}</div>`;
    } else {
      listEl.innerHTML = records.map(w => {
        const st = (w.status || 'pending').toLowerCase();
        const stCls = st === 'approved' ? 'st-approved' : (st === 'rejected' ? 'st-rejected' : 'st-pending');
        const stLabel = t(`st_${st}`) !== `st_${st}` ? t(`st_${st}`) : st;
        return `
          <div class="tx-history-item">
            <div class="tx-history-top">
              <span class="tx-history-amount">${parseFloat(w.amount || 0).toFixed(2)} USDT</span>
              <span class="tx-history-status ${stCls}">${escapeHtml(stLabel)}</span>
            </div>
            <div class="tx-history-meta">
              <div><strong>${escapeHtml(t('trc20_addr_short'))}</strong> ${escapeHtml(w.trc20_address || '-')}</div>
              <div><strong>${escapeHtml(t('requested_lbl'))}</strong> ${escapeHtml((w.created_at || '').slice(0, 16))}</div>
              ${w.processed_at ? `<div><strong>${escapeHtml(t('processed_lbl'))}</strong> ${escapeHtml(w.processed_at.slice(0, 16))}</div>` : ''}
            </div>
            ${w.admin_notes ? `<div class="tx-history-notes"><strong>${escapeHtml(t('notes_lbl'))}</strong> ${escapeHtml(w.admin_notes)}</div>` : ''}
          </div>
        `;
      }).join('');
    }
  }
}

async function loadWithdrawalView() {
  const [profile, recData] = await Promise.all([
    api('/user/profile'),
    api('/withdraw/records')
  ]);
  if (profile && profile.success && profile.user) {
    state.user = profile.user;
  }
  if (recData) state.lastWithdrawRecords = recData;
  renderWithdrawalView();
}

el.btnSubmitWithdraw.addEventListener('click', async () => {
  if (el.btnSubmitWithdraw.disabled) return;
  if (state.user && state.user.completed_tasks < state.user.max_daily_tasks) {
    alert(t('err_withdraw_tasks', { done: state.user.completed_tasks, max: state.user.max_daily_tasks }));
    return;
  }

  const amount = el.withdrawAmountInput.value;
  const address = el.withdrawAddressInput.value;
  const pin = el.withdrawPinInput.value;

  const minWith = state.publicConfig?.min_withdraw || 30;
  const maxWith = state.publicConfig?.max_withdraw || 50000;
  const amtNum = parseFloat(amount);
  if (!amount || isNaN(amtNum) || amtNum < minWith || (maxWith > 0 && amtNum > maxWith)) {
    alert(t('err_withdraw_range', { min: minWith, max: maxWith }));
    return;
  }
  if (!address) {
    alert(t('err_withdraw_addr'));
    return;
  }

  el.btnSubmitWithdraw.disabled = true;
  const data = await api('/withdraw/submit', {
    method: 'POST',
    body: JSON.stringify({
      amount: parseFloat(amount),
      trc20_address: address,
      withdrawal_pin: pin
    })
  });
  el.btnSubmitWithdraw.disabled = false;

  if (data.success) {
    showSuccessToast(() => {
      alert(tMsg(data.message));
      el.withdrawAmountInput.value = '';
      el.withdrawPinInput.value = '';
      loadWithdrawalView();
    });
  } else {
    alert(tMsg(data.message) || t('err_withdraw_failed'));
  }
});

// VIP Membership & Progressive Tier Upgrade Modal Logic (VIP 1 -> 2 -> 3 -> 4 -> 5 -> 6+)
const modalVipUpgrade = document.getElementById('modal-vip-upgrade');

window.openVipModal = async function() {
  if (!modalVipUpgrade) return;
  modalVipUpgrade.classList.add('active');
  await loadVipStatusModal();
};

function renderVipStatusModal(data) {
  if (!data || !data.success) return;

  const currVip = parseInt(data.current_vip || 1, 10);
  const nextVip = parseInt(data.next_vip || (currVip + 1), 10);
  const curr = data.current_tier || { name: t('vip_n', { n: currVip }), daily_tasks: 60, commission_rate: 0.006, max_profit: 10 };
  const nextTier = data.next_tier || data.vip2_tier || { name: t('vip_n', { n: nextVip }), daily_tasks: 70, commission_rate: 0.008, max_profit: 20 };
  const c = data.criteria || {};
  const p = data.progress || {};

  const currNameEl = document.getElementById('vip-curr-name');
  const currSpecsEl = document.getElementById('vip-curr-specs');
  const nextNameEl = document.getElementById('vip-next-name');
  const nextSpecsEl = document.getElementById('vip-next-specs');
  const critTitleEl = document.getElementById('vip-criteria-title');

  if (currNameEl) currNameEl.textContent = t('vip_n', { n: currVip });
  if (currSpecsEl) {
    currSpecsEl.textContent = t('vip_specs', {
      tasks: curr.daily_tasks,
      rate: (parseFloat(curr.commission_rate || 0.006) * 100).toFixed(2),
      cap: parseFloat(curr.max_profit || 10).toFixed(2)
    });
  }
  if (nextNameEl) nextNameEl.textContent = t('vip_n', { n: nextVip });
  if (nextSpecsEl) {
    nextSpecsEl.textContent = t('vip_specs', {
      tasks: nextTier.daily_tasks,
      rate: (parseFloat(nextTier.commission_rate || 0.008) * 100).toFixed(2),
      cap: parseFloat(nextTier.max_profit || 20).toFixed(2)
    });
  }
  if (critTitleEl) critTitleEl.textContent = t('vip_criteria_title', { vip: nextVip });

  const critList = document.getElementById('vip-criteria-list');
  if (critList) {
    const rows = [
      {
        label: t('vip_min_bal', { val: parseFloat(c.min_balance || 0).toFixed(2) }),
        val: `${parseFloat(p.balance || 0).toFixed(2)} / ${parseFloat(c.min_balance || 0).toFixed(2)}`,
        met: !!p.balance_met
      },
      {
        label: t('vip_min_orders', { val: c.min_orders || 0 }),
        val: `${p.completed_orders || 0} / ${c.min_orders || 0}`,
        met: !!p.orders_met
      }
    ];
    if ((c.min_referrals || 0) > 0) {
      rows.push({
        label: t('vip_min_refs', { val: c.min_referrals }),
        val: `${p.referrals || 0} / ${c.min_referrals}`,
        met: !!p.referrals_met
      });
    }
    critList.innerHTML = rows.map(r => `
      <div class="vip-crit-row ${r.met ? 'met' : ''}">
        <div>
          <div style="font-weight:600; color:#0f172a;">${escapeHtml(r.label)}</div>
          <div style="font-size:11px; color:#64748b;">${escapeHtml(t('vip_current_val', { val: r.val }))}</div>
        </div>
        <span class="vip-crit-badge ${r.met ? 'met' : 'unmet'}">${escapeHtml(r.met ? t('vip_met') : t('vip_pending'))}</span>
      </div>
    `).join('');
  }

  const policyEl = document.getElementById('vip-approval-policy');
  if (policyEl) {
    policyEl.textContent = c.require_approval
      ? t('vip_policy_admin')
      : t('vip_policy_instant', { vip: nextVip });
  }

  const btnReq = document.getElementById('btn-request-vip2');
  if (btnReq) {
    if (data.pending_request) {
      btnReq.disabled = true;
      btnReq.textContent = t('vip_btn_pending', { vip: data.pending_request.requested_vip || nextVip });
    } else if (data.eligible) {
      btnReq.disabled = false;
      btnReq.textContent = t('vip_btn_apply', { vip: nextVip });
    } else {
      btnReq.disabled = true;
      btnReq.textContent = t('vip_btn_meet', { vip: nextVip });
    }
  }

  const histEl = document.getElementById('vip-requests-history-list');
  if (histEl) {
    const reqs = data.requests || [];
    if (reqs.length === 0) {
      histEl.innerHTML = `<div class="tx-history-empty">${escapeHtml(t('vip_no_requests'))}</div>`;
    } else {
      histEl.innerHTML = reqs.map(r => {
        const st = (r.status || 'pending').toLowerCase();
        const stCls = st === 'approved' ? 'st-approved' : (st === 'rejected' ? 'st-rejected' : 'st-pending');
        const stLabel = t(`st_${st}`) !== `st_${st}` ? t(`st_${st}`) : st;
        return `
          <div class="tx-history-item">
            <div class="tx-history-top">
              <span class="tx-history-amount">${escapeHtml(t('vip_n', { n: r.current_vip }))} → ${escapeHtml(t('vip_n', { n: r.requested_vip }))}</span>
              <span class="tx-history-status ${stCls}">${escapeHtml(stLabel)}</span>
            </div>
            <div class="tx-history-meta">
              <div><strong>${escapeHtml(t('vip_snapshot'))}</strong> ${escapeHtml(t('balance'))} ${parseFloat(r.user_balance || 0).toFixed(2)} USDT · ${escapeHtml(t('vip_orders_count', { n: r.user_completed_orders || 0 }))} · ${escapeHtml(t('vip_refs_count', { n: r.user_referrals || 0 }))}</div>
              <div><strong>${escapeHtml(t('requested_lbl'))}</strong> ${escapeHtml((r.created_at || '').slice(0, 16))}</div>
              ${r.processed_at ? `<div><strong>${escapeHtml(t('vip_reviewed'))}</strong> ${escapeHtml(r.processed_at.slice(0, 16))}</div>` : ''}
            </div>
            ${r.admin_notes ? `<div class="tx-history-notes"><strong>${escapeHtml(t('vip_admin_notes'))}</strong> ${escapeHtml(r.admin_notes)}</div>` : ''}
          </div>
        `;
      }).join('');
    }
  }
}

async function loadVipStatusModal() {
  const data = await api('/vip/status');
  if (!data || !data.success) return;
  state.lastVipData = data;
  renderVipStatusModal(data);
}

document.getElementById('menu-btn-vip')?.addEventListener('click', window.openVipModal);
document.getElementById('btn-close-vip')?.addEventListener('click', () => modalVipUpgrade?.classList.remove('active'));
document.getElementById('btn-cancel-vip')?.addEventListener('click', () => modalVipUpgrade?.classList.remove('active'));
modalVipUpgrade?.addEventListener('click', (e) => {
  if (e.target === modalVipUpgrade) modalVipUpgrade.classList.remove('active');
});

document.getElementById('btn-request-vip2')?.addEventListener('click', async () => {
  const btn = document.getElementById('btn-request-vip2');
  const nextVip = state.lastVipData?.next_vip || ((state.lastVipData?.current_vip || 1) + 1);
  if (btn) {
    btn.disabled = true;
    btn.textContent = t('vip_btn_submitting');
  }
  const data = await api('/vip/request-upgrade', {
    method: 'POST',
    body: JSON.stringify({ target_vip: nextVip })
  });
  if (data.success) {
    showSuccessToast(() => {
      alert(tMsg(data.message));
      loadVipStatusModal();
      loadUserProfile();
      loadTradeStatus();
    });
  } else {
    alert(tMsg(data.message) || t('err_vip_req', { vip: nextVip }));
    loadVipStatusModal();
  }
});

// Profile Menu Action Buttons
document.getElementById('menu-btn-recharge').addEventListener('click', () => switchTab('recharge'));
document.getElementById('menu-btn-withdraw').addEventListener('click', () => switchTab('withdraw'));
document.getElementById('menu-btn-trc20').addEventListener('click', async () => {
  const newAddr = prompt(t('prompt_trc20'), state.user?.trc20_address || '');
  if (newAddr && newAddr.trim()) {
    const data = await api('/user/update-trc20', {
      method: 'POST',
      body: JSON.stringify({ trc20_address: newAddr.trim() })
    });
    if (data.success) {
      alert(t('msg_trc20_saved'));
      loadUserProfile();
    } else {
      alert(tMsg(data.message) || t('err_trc20_failed'));
    }
  }
});
document.getElementById('menu-btn-support').addEventListener('click', () => {
  window.open(state.publicConfig.customer_service_url || 'https://t.me/review_robot_support', '_blank');
});
document.getElementById('menu-btn-logout').addEventListener('click', logoutUser);

// Language Picker Modal
const modalLangPicker = document.getElementById('modal-language-picker');
function openLanguagePickerModal() {
  if (!modalLangPicker) return;
  if (window.I18N) window.I18N.populateLanguageSelectors();
  modalLangPicker.classList.add('active');
}
function closeLanguagePickerModal() {
  modalLangPicker?.classList.remove('active');
}
document.getElementById('btn-mobile-lang-picker')?.addEventListener('click', openLanguagePickerModal);
document.getElementById('menu-btn-language')?.addEventListener('click', openLanguagePickerModal);
document.getElementById('btn-close-lang-picker')?.addEventListener('click', closeLanguagePickerModal);
document.getElementById('btn-cancel-lang-picker')?.addEventListener('click', closeLanguagePickerModal);
modalLangPicker?.addEventListener('click', (e) => {
  if (e.target === modalLangPicker) closeLanguagePickerModal();
});

// Global language refresh hook invoked by i18n.js whenever language changes
window.onLanguageChanged = function() {
  updateHeaderTitle(state.currentTab);
  renderCurrentTickerText();
  renderHallOfFame();
  renderHelpVipTable();
  if (state.lastTradeData) renderTradeData(state.lastTradeData);
  if (state.lastTeamData) renderTeamData(state.lastTeamData);
  renderRechargeView();
  if (state.lastOrdersData) renderOrdersData(state.lastOrdersData);
  if (state.user) renderUserProfile(state.user);
  renderWithdrawalView();
  if (state.lastVipData) renderVipStatusModal(state.lastVipData);
  closeLanguagePickerModal();
};

// Header Back Button
el.headerBackBtn?.addEventListener('click', () => {
  switchTab(state.previousTab || 'index');
});

// Mobile Header Menu Dots -> Navigate to Personal
document.querySelector('.menu-dots')?.addEventListener('click', () => {
  switchTab('personal');
});

// Bottom Navigation Listeners (Mobile)
document.querySelectorAll('.nav-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    switchTab(tab.dataset.tab);
  });
});

// Top Navigation Listeners (Desktop)
document.querySelectorAll('.desktop-nav-item').forEach(item => {
  item.addEventListener('click', () => {
    switchTab(item.dataset.tab);
  });
});

// Index Page Action Listeners (Serve, About Us, Help, Partner Carousel)
document.getElementById('btn-service-serve')?.addEventListener('click', () => {
  window.open(state.publicConfig.customer_service_url || 'https://t.me/review_robot_support', '_blank');
});

const modalAbout = document.getElementById('modal-about-us');
document.getElementById('btn-service-about')?.addEventListener('click', () => {
  modalAbout?.classList.add('active');
});
document.getElementById('btn-close-about')?.addEventListener('click', () => {
  modalAbout?.classList.remove('active');
});
document.getElementById('btn-confirm-about')?.addEventListener('click', () => {
  modalAbout?.classList.remove('active');
});

const modalHelp = document.getElementById('modal-help-guide');
document.getElementById('btn-service-help')?.addEventListener('click', () => {
  renderHelpVipTable();
  modalHelp?.classList.add('active');
});
document.getElementById('btn-close-help')?.addEventListener('click', () => {
  modalHelp?.classList.remove('active');
});
document.getElementById('btn-confirm-help')?.addEventListener('click', () => {
  modalHelp?.classList.remove('active');
});

// Certificate Lightbox Viewer
const modalCertPreview = document.getElementById('modal-certificate-preview');
const certPreviewImg = document.getElementById('cert-preview-img');
const certPreviewTitle = document.getElementById('cert-preview-title');
const certPreviewMeta = document.getElementById('cert-preview-meta');

function openCertificateModal(card) {
  const src = card.getAttribute('data-cert-src');
  const titleKey = card.getAttribute('data-cert-title-key');
  const title = (titleKey && t(titleKey) !== titleKey)
    ? t(titleKey)
    : (card.getAttribute('data-cert-title') || t('cert_official'));
  const meta = card.getAttribute('data-cert-meta') || '';
  if (!src || !modalCertPreview) return;
  if (certPreviewImg) {
    certPreviewImg.src = src;
    certPreviewImg.alt = title;
  }
  if (certPreviewTitle) certPreviewTitle.textContent = title;
  if (certPreviewMeta) certPreviewMeta.textContent = meta;
  modalCertPreview.classList.add('active');
}

function closeCertificateModal() {
  modalCertPreview?.classList.remove('active');
}

document.querySelectorAll('[data-cert-src]').forEach(card => {
  card.addEventListener('click', () => openCertificateModal(card));
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openCertificateModal(card);
    }
  });
});

document.getElementById('btn-close-cert-preview')?.addEventListener('click', closeCertificateModal);
document.getElementById('btn-confirm-cert-preview')?.addEventListener('click', closeCertificateModal);

[modalAbout, modalHelp, modalCertPreview].forEach(modal => {
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) modal.classList.remove('active');
  });
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeCertificateModal();
    closeLanguagePickerModal();
    modalAbout?.classList.remove('active');
    modalHelp?.classList.remove('active');
  }
});

// Partner Carousel Scroll
const partnerViewport = document.getElementById('partner-viewport');
document.getElementById('partner-prev-btn')?.addEventListener('click', () => {
  partnerViewport?.scrollBy({ left: -190, behavior: 'smooth' });
});
document.getElementById('partner-next-btn')?.addEventListener('click', () => {
  partnerViewport?.scrollBy({ left: 190, behavior: 'smooth' });
});

// -------------------------------------------------------------
// APP INITIALIZATION
// -------------------------------------------------------------
async function init() {
  if (window.I18N) {
    window.I18N.populateLanguageSelectors();
    window.I18N.applyTranslations();
  }
  renderHelpVipTable();

  const urlParams = new URLSearchParams(window.location.search);
  const refParam = urlParams.get('ref') || urlParams.get('code');
  if (refParam) {
    const inviteIn = document.getElementById('gate-reg-invite-code');
    if (inviteIn) inviteIn.value = refParam.toUpperCase();
    setAuthMode('register');
  }

  const config = await api('/system/public-config');
  if (config && config.success) {
    state.publicConfig = config;
  }

  if (state.token) {
    const res = await api('/user/profile');
    if (res && res.success && res.user) {
      state.user = res.user;
      showAppMain();
      return;
    } else {
      logoutUser();
      return;
    }
  }

  showAuthGate();
}

init();
