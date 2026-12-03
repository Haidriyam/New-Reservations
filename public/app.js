// ===================================================
// REVIEW ROBOT - FRONTEND APP ENGINE
// Exact reproduction of the flows seen in reference videos
// Production-ready Auth Gate & Interactive Dashboard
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
  publicConfig: {}
};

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

// Helper: API Fetch with Auth
async function api(endpoint, options = {}) {
  const headers = options.headers || {};
  if (state.token) {
    headers['Authorization'] = `Bearer ${state.token}`;
  }
  if (!headers['Content-Type'] && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }

  try {
    const res = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers
    });
    const data = await res.json();
    if (res.status === 401) {
      logoutUser();
    }
    return data;
  } catch (err) {
    console.error('API Error:', err);
    return { success: false, message: 'Network error. Please try again.' };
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

// Tab Switching inside Auth Gate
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
  btnText.textContent = 'Signing in...';

  const data = await api('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password })
  });

  btn.disabled = false;
  btnText.textContent = 'Sign In to Account';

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
    alert(data.message || 'Login failed. Please verify credentials.');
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
    alert('Password must be at least 6 characters long.');
    return;
  }

  if (password !== confirmPassword) {
    alert('Passwords do not match. Please re-enter.');
    return;
  }

  if (!invite_code) {
    alert('Invitation code is mandatory. Please enter a valid invitation code.');
    return;
  }

  if (!/^\d{6}$/.test(withdrawal_pin)) {
    alert('Withdrawal Security PIN must be exactly 6 digits.');
    return;
  }

  const btn = document.getElementById('gate-reg-btn');
  const btnText = document.getElementById('gate-reg-btn-text');
  btn.disabled = true;
  btnText.textContent = 'Creating account...';

  const data = await api('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username, password, invite_code, withdrawal_pin })
  });

  btn.disabled = false;
  btnText.textContent = 'Create Account & Claim Bonus';

  if (data.success) {
    state.token = data.token;
    state.user = data.user;
    localStorage.setItem('rr_token', data.token);
    alert('Account created successfully! Welcome to Review Robot.');
    showAppMain();
  } else {
    alert(data.message || 'Registration failed.');
  }
});

// Desktop Top Navigation Logout Button
document.getElementById('desktop-btn-logout')?.addEventListener('click', logoutUser);

// -------------------------------------------------------------
// TAB NAVIGATION (Mobile & Desktop)
// -------------------------------------------------------------
function switchTab(tabName) {
  if (state.currentTab && state.currentTab !== tabName && state.currentTab !== 'recharge' && state.currentTab !== 'withdraw') {
    state.previousTab = state.currentTab;
  }
  state.currentTab = tabName;

  // Update mobile tabs active state
  document.querySelectorAll('.nav-tab').forEach(tab => {
    if (tab.dataset.tab === tabName) {
      tab.classList.add('active');
    } else {
      tab.classList.remove('active');
    }
  });

  // Update desktop nav links active state
  document.querySelectorAll('.desktop-nav-item').forEach(item => {
    if (item.dataset.tab === tabName) {
      item.classList.add('active');
    } else {
      item.classList.remove('active');
    }
  });

  // Hide all views
  document.querySelectorAll('.app-view').forEach(view => {
    view.style.display = 'none';
  });

  // Show target view
  const targetView = document.getElementById(`view-${tabName}`);
  if (targetView) targetView.style.display = 'block';

  // Update Header Title
  const titles = {
    index: 'Review Robot',
    order: 'Orders',
    trade: 'Trade',
    team: 'Team',
    personal: 'My Account',
    recharge: 'Deposit USDT',
    withdraw: 'Withdrawal'
  };
  if (el.pageTitle) el.pageTitle.textContent = titles[tabName] || 'Review Robot';

  // Keep mobile header visible across all views so mobile matches web consistency
  const appHeader = document.querySelector('.app-header');
  if (appHeader) {
    appHeader.style.display = 'flex';
  }

  // Toggle Back button vs Brand icon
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

  // Scroll view back to top on tab switch
  const appContent = document.querySelector('.app-content');
  if (appContent) appContent.scrollTop = 0;

  // Load view-specific data
  if (tabName === 'index') loadIndexView();
  if (tabName === 'trade') loadTradeStatus();
  if (tabName === 'team') loadTeamData();
  if (tabName === 'order') loadOrders('all');
  if (tabName === 'recharge') loadRechargeInfo();
  if (tabName === 'personal') loadUserProfile();
  if (tabName === 'withdraw') loadWithdrawalView();
}

// -------------------------------------------------------------
// 0. INDEX / HOME VIEW LOGIC (Exact Match to Reference Video)
// -------------------------------------------------------------
let indexTickerInterval = null;
let hallOfFameInterval = null;

const tickerAnnouncements = [
  '312***158 Recharge 2670USDT',
  '07***250 Successful withdrawal 1494USDT',
  '815***265 Recharge 1720USDT',
  '139***811 Successful withdrawal 1523USDT',
  '019***479 Successful withdrawal 1124USDT',
  '456***542 Successful withdrawal 625USDT',
  '356***453 Successful withdrawal 1849USDT',
  '921***402 Recharge 3200USDT'
];

let tickerIndex = 0;
function startIndexTicker() {
  if (indexTickerInterval) return;
  const tickerEl = document.getElementById('index-news-ticker-text');
  if (!tickerEl) return;

  indexTickerInterval = setInterval(() => {
    tickerIndex = (tickerIndex + 1) % tickerAnnouncements.length;
    tickerEl.style.opacity = '0';
    tickerEl.style.transform = 'translateY(-6px)';
    setTimeout(() => {
      tickerEl.textContent = tickerAnnouncements[tickerIndex];
      tickerEl.style.opacity = '1';
      tickerEl.style.transform = 'translateY(0)';
    }, 250);
  }, 2800);
}

const hallOfFameRecords = [
  { user: '815***265', action: 'Recharge', amount: '1720USDT' },
  { user: '139***811', action: 'Successful withdrawal', amount: '1523USDT' },
  { user: '017***056', action: 'Successful withdrawal', amount: '951USDT' },
  { user: '456***542', action: 'Successful withdrawal', amount: '625USDT' },
  { user: '301***326', action: 'Recharge', amount: '525USDT' },
  { user: '312***158', action: 'Recharge', amount: '2670USDT' },
  { user: '019***479', action: 'Successful withdrawal', amount: '1124USDT' },
  { user: '356***453', action: 'Successful withdrawal', amount: '1849USDT' },
  { user: '921***402', action: 'Recharge', amount: '3200USDT' },
  { user: '084***771', action: 'Successful withdrawal', amount: '2150USDT' },
  { user: '553***109', action: 'Recharge', amount: '800USDT' },
  { user: '612***899', action: 'Successful withdrawal', amount: '1494USDT' }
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
        <span class="fame-action">${item.action}</span>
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
  // Update cumulative income
  const cumEl = document.getElementById('index-cumulative-income');
  if (cumEl) {
    const bal = state.user && state.user.balance !== undefined ? parseFloat(state.user.balance) : 0;
    cumEl.textContent = (isNaN(bal) ? 0 : bal).toFixed(2);
  }

  startIndexTicker();
  startHallOfFame();
}

// -------------------------------------------------------------
// 1. TRADE LOGIC (Order Matching Engine from Videos)
// -------------------------------------------------------------
async function loadTradeStatus() {
  const data = await api('/trade/status');
  if (data.success) {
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
    if (pbTasksText) pbTasksText.textContent = `${data.completed_tasks} / ${data.total_task} Tasks Done`;

    const pbLuckyEl = document.getElementById('pb-lucky-profit');
    if (pbLuckyEl) pbLuckyEl.textContent = `${parseFloat(data.lucky_profit || 0).toFixed(2)} USDT`;

    const pbLuckyText = document.getElementById('pb-lucky-count-text');
    if (pbLuckyText) pbLuckyText.textContent = `${data.lucky_count || 0} Special Allocations`;

    const pbTeamEl = document.getElementById('pb-team-profit');
    if (pbTeamEl) pbTeamEl.textContent = `${parseFloat(data.team_profit || 0).toFixed(2)} USDT`;

    const pbMaxText = document.getElementById('pb-max-profit-text');
    if (pbMaxText) pbMaxText.textContent = `Cycle Cap: $${parseFloat(data.max_profit || 10).toFixed(2)}`;

    const pct = Math.min(100, Math.round((parseInt(data.completed_tasks || 0) / parseInt(data.total_task || 60)) * 100));
    const pbPct = document.getElementById('pb-progress-pct');
    if (pbPct) pbPct.textContent = `${pct}%`;
    const pbFill = document.getElementById('pb-progress-fill');
    if (pbFill) pbFill.style.width = `${pct}%`;

    const pbBadge = document.getElementById('pb-cycle-badge');
    if (pbBadge) {
      if (parseInt(data.completed_tasks) >= parseInt(data.total_task)) {
        pbBadge.textContent = 'Cycle Completed ✓';
        pbBadge.style.background = '#dcfce7';
        pbBadge.style.color = '#15803d';
      } else {
        pbBadge.textContent = 'Active Cycle';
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
              <span class="pb-log-prod">${o.is_lucky_order ? '<span style="color:#ea580c; font-weight:700;">★ [Lucky Order]</span> ' : ''}${o.product_name}</span>
              <span class="pb-log-time">${o.created_at || 'Completed'} • <code style="color:#64748b;">${o.order_no}</code></span>
            </div>
            <div class="pb-log-right">
              <div class="pb-log-profit">+${parseFloat(o.commission).toFixed(2)} USDT</div>
              <div style="font-size:10px; color:#64748b;">${parseFloat(o.amount).toFixed(2)} USDT</div>
            </div>
          </div>
        `).join('');
      } else {
        pbLogList.innerHTML = `<div class="pb-empty-log">No task profits recorded yet. Click 'Start matching' to begin!</div>`;
      }
    }

    const deskBal = document.getElementById('desktop-header-balance');
    if (deskBal) deskBal.textContent = parseFloat(data.balance).toFixed(2);
    const deskUser = document.getElementById('desktop-header-username');
    if (deskUser && state.user) deskUser.textContent = state.user.username;

    const vipLvl = parseInt(data.vip_level || state.user?.vip_level || 1, 10);
    const ratePct = (parseFloat(data.vip_commission_rate || 0.006) * 100).toFixed(2) + '%';
    const tradeVipBadge = document.getElementById('trade-vip-badge');
    if (tradeVipBadge) tradeVipBadge.textContent = `👑 VIP ${vipLvl}`;
    const tradeRateEl = document.getElementById('trade-expected-rate');
    if (tradeRateEl) tradeRateEl.textContent = ratePct;
    const pbRateEl = document.getElementById('pb-rate-label');
    if (pbRateEl) pbRateEl.textContent = `Task Reviews (${ratePct})`;
  }
}

// Toggle Profit Details Breakdown Box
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

  // Set button to Matching ... with spinner
  el.btnStartMatching.disabled = true;
  el.matchingBtnText.innerHTML = '<span class="spinner"></span> Matching ...';

  setTimeout(async () => {
    const data = await api('/trade/start-matching', { method: 'POST' });

    // Reset button
    el.btnStartMatching.disabled = false;
    el.matchingBtnText.textContent = 'Start matching';

    // 1. Task Paused / Not Allowed by Admin
    if (!data.success && data.code === 'TASKS_NOT_ALLOWED') {
      alert(data.message || 'Task matching is currently paused for your account. Please await administrator approval.');
      return;
    }

    // 2. Unfinished Order Prompt
    if (!data.success && data.code === 'UNFINISHED_ORDER') {
      state.unpreparedOrder = data.order;
      el.modalUnfinishedOrder.classList.add('active');
      return;
    }

    // 3. Task Quota Reached or other error
    if (!data.success) {
      alert(data.message || 'Matching failed');
      return;
    }

    // 4. Lucky Order Triggered (Insufficient Balance Prompt)
    if (data.is_lucky_order && data.insufficient_balance) {
      state.activeLuckyOrder = data;
      el.luckyDiffVal.textContent = data.difference;
      el.luckyReturnVal.textContent = data.order.expected_return;
      el.luckyAmountVal.textContent = data.order.amount;
      el.luckyHourVal.textContent = data.order.transaction_hour;
      el.modalLuckyOrder.classList.add('active');
      return;
    }

    // 5. Normal Matched Order (or Lucky Order with fulfilled balance)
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

  // Change button text to "in transaction..." with spinner (matches reference video)
  el.btnStartTrading.disabled = true;
  el.btnStartTrading.innerHTML = '<span class="spinner"></span> in transaction...';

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

    // Close matched dialog
    el.modalMatchedOrder.classList.remove('active');
    el.btnStartTrading.disabled = false;
    el.btnStartTrading.textContent = 'Start trading';

    if (data.success) {
      showSuccessToast(() => {
        el.userBalanceVal.textContent = parseFloat(data.new_balance).toFixed(2);
        el.completedTasksVal.textContent = data.completed_tasks;
        loadTradeStatus();
      });
    } else {
      alert(data.message || 'Transaction could not be completed.');
    }
  }, 1400);
});

// Cancel Trading
el.btnCancelTrading.addEventListener('click', () => {
  el.modalMatchedOrder.classList.remove('active');
});

// Lucky Order Confirm -> Jump to Recharge Page
el.btnLuckyConfirm.addEventListener('click', () => {
  el.modalLuckyOrder.classList.remove('active');
  switchTab('recharge');
});

el.btnLuckyCancel.addEventListener('click', () => {
  el.modalLuckyOrder.classList.remove('active');
});

// Unfinished Order Prompt Handlers
el.btnUnfinishedConfirm.addEventListener('click', () => {
  el.modalUnfinishedOrder.classList.remove('active');
  switchTab('order');
  loadOrders('unprepared');
});

el.btnUnfinishedCancel.addEventListener('click', () => {
  el.modalUnfinishedOrder.classList.remove('active');
});

// -------------------------------------------------------------
// 2. TEAM LOGIC (Video 1)
// -------------------------------------------------------------
async function loadTeamData() {
  const data = await api('/team/info');
  if (data.success) {
    el.teamBalanceVal.textContent = `$${parseFloat(data.balance).toFixed(2)}`;
    el.teamCommissionVal.textContent = `$${parseFloat(data.commission).toFixed(2)}`;
    el.totalPeopleVal.textContent = data.total_people;
    el.myInviteCodeDisplay.textContent = data.invite_code;

    // Update Partner Team UI
    const badgeEl = document.getElementById('partner-status-badge');
    const boxEl = document.getElementById('partner-active-box');
    const formEl = document.getElementById('partner-bind-form');
    const nameEl = document.getElementById('partner-username-display');
    const profLabel = document.getElementById('profile-partner-label');
    const unbindBtn = document.getElementById('btn-unbind-partner');
    const lockNoteEl = document.getElementById('partner-lock-note');

    if (data.is_bound && data.bound_partner) {
      if (badgeEl) {
        badgeEl.textContent = data.can_unbind ? '✓ Linked Team' : '🔒 Locked Team';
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
          lockNoteEl.textContent = `⏳ Unlink is only available for ${hrs}h ${mins}m after binding (locks after 24 hours).`;
        }
      } else {
        if (unbindBtn) unbindBtn.style.display = 'none';
        if (lockNoteEl) {
          lockNoteEl.classList.add('is-locked');
          lockNoteEl.textContent = '🔒 Partner link is locked (24-hour unlink window has expired). Contact administrator to modify.';
        }
      }
    } else {
      if (badgeEl) {
        badgeEl.textContent = 'Not Bound';
        badgeEl.style.background = '#f1f5f9';
        badgeEl.style.color = '#64748b';
      }
      if (boxEl) boxEl.style.display = 'none';
      if (formEl) formEl.style.display = 'flex';
      if (profLabel) profLabel.textContent = 'Not Bound ›';
      if (unbindBtn) unbindBtn.style.display = 'none';
    }

    // Render team member table
    if (data.team && data.team.length > 0) {
      el.teamTableBody.innerHTML = data.team.map(m => `
        <tr>
          <td style="font-weight: 500;">${m.username}</td>
          <td>${parseFloat(m.contributions || 0).toFixed(2)}</td>
          <td class="state-col">${m.state}</td>
        </tr>
      `).join('');
    } else {
      el.teamTableBody.innerHTML = `<tr><td colspan="3" style="color: #9ca3af; padding: 24px;">No team members yet</td></tr>`;
    }
  }
}

// Bind Partner Team Button
document.getElementById('btn-bind-partner')?.addEventListener('click', async () => {
  const inputEl = document.getElementById('input-bind-partner');
  const target = inputEl ? inputEl.value.trim() : '';
  if (!target) {
    alert('Please enter a partner username or invite code.');
    return;
  }
  const data = await api('/user/bind-partner', {
    method: 'POST',
    body: JSON.stringify({ partner_username: target })
  });
  if (data.success) {
    alert(data.message);
    if (inputEl) inputEl.value = '';
    loadTeamData();
  } else {
    alert(data.message || 'Failed to bind partner account.');
  }
});

// Unbind Partner Team Button
document.getElementById('btn-unbind-partner')?.addEventListener('click', async () => {
  if (!confirm('Are you sure you want to unlink your partner team?')) return;
  const data = await api('/user/unbind-partner', { method: 'POST' });
  if (data.success) {
    alert(data.message);
    loadTeamData();
  } else {
    alert(data.message || 'Failed to unbind partner.');
  }
});

// Menu item click to navigate to partner team
document.getElementById('menu-btn-bind-partner')?.addEventListener('click', () => {
  switchTab('team');
  const inp = document.getElementById('input-bind-partner');
  if (inp) inp.focus();
});

// "Receive" Commission Button
el.btnReceiveCommission.addEventListener('click', async () => {
  const data = await api('/team/claim-commission', { method: 'POST' });
  if (data.success) {
    showSuccessToast(() => {
      el.teamBalanceVal.textContent = `$${parseFloat(data.new_balance).toFixed(2)}`;
      el.teamCommissionVal.textContent = `$0.00`;
    });
  } else {
    alert(data.message || 'No commission to receive.');
  }
});

// Copy Invite Code
el.btnCopyInvite.addEventListener('click', () => {
  const code = el.myInviteCodeDisplay.textContent;
  if (code && code !== '-') {
    navigator.clipboard.writeText(code);
    alert(`Invitation code ${code} copied to clipboard!`);
  }
});

// -------------------------------------------------------------
// 3. RECHARGE LOGIC (Video 2)
// -------------------------------------------------------------
function escapeHtml(str) {
  return String(str || '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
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
  if (data && data.success) {
    el.rechargeAddressText.textContent = data.deposit_address;
    if (data.qr_code) {
      el.rechargeQrImg.src = data.qr_code;
    }
    const minDep = state.publicConfig?.min_deposit || 20;
    const maxDep = state.publicConfig?.max_deposit || 100000;
    const instrEl = document.getElementById('recharge-instruction-text');
    if (instrEl) {
      instrEl.textContent = `The deposit address only supports TRC20-USDT. Range: ${minDep} - ${maxDep} USDT`;
    }
  }

  const listEl = document.getElementById('recharge-history-list');
  if (listEl && recData && recData.success) {
    const records = recData.records || [];
    if (records.length === 0) {
      listEl.innerHTML = '<div class="tx-history-empty">No deposit records yet.</div>';
    } else {
      listEl.innerHTML = records.map(r => {
        const st = (r.status || 'pending').toLowerCase();
        const stCls = st === 'approved' ? 'st-approved' : (st === 'rejected' ? 'st-rejected' : 'st-pending');
        return `
          <div class="tx-history-item">
            <div class="tx-history-top">
              <span class="tx-history-amount">+${parseFloat(r.amount || 0).toFixed(2)} USDT</span>
              <span class="tx-history-status ${stCls}">${escapeHtml(st)}</span>
            </div>
            <div class="tx-history-meta">
              <div><strong>TXID:</strong> ${escapeHtml(r.txid || 'Not provided')}</div>
              <div><strong>Submitted:</strong> ${escapeHtml((r.created_at || '').slice(0, 16))}</div>
              ${r.processed_at ? `<div><strong>Processed:</strong> ${escapeHtml(r.processed_at.slice(0, 16))}</div>` : ''}
              ${r.proof_image ? `<div><strong>Receipt:</strong> <a class="tx-history-proof-link" href="${escapeHtml(r.proof_image)}" target="_blank" rel="noopener">View uploaded receipt ↗</a></div>` : ''}
            </div>
            ${r.admin_notes ? `<div class="tx-history-notes"><strong>Notes:</strong> ${escapeHtml(r.admin_notes)}</div>` : ''}
          </div>
        `;
      }).join('');
    }
  }
}

// Quick Select Amount Chips
window.setRechargeAmount = function(val) {
  el.depositAmountInput.value = val;
};

// Copy Deposit Address
el.btnCopyAddress.addEventListener('click', () => {
  const addr = el.rechargeAddressText.textContent.trim();
  navigator.clipboard.writeText(addr);
  el.btnCopyAddress.textContent = 'Copied!';
  setTimeout(() => {
    el.btnCopyAddress.textContent = 'Copy';
  }, 1500);
});

// Submit Recharge Voucher
el.btnIRecharged.addEventListener('click', async () => {
  const amount = el.depositAmountInput.value;
  const txid = el.depositTxidInput.value;
  const file = el.depositProofFile.files[0];

  const minDep = state.publicConfig?.min_deposit || 20;
  const maxDep = state.publicConfig?.max_deposit || 100000;
  const amtNum = parseFloat(amount);
  if (!amount || isNaN(amtNum) || amtNum < minDep || (maxDep > 0 && amtNum > maxDep)) {
    alert(`Please enter a valid deposit amount between ${minDep} and ${maxDep} USDT.`);
    return;
  }

  const formData = new FormData();
  formData.append('amount', amount);
  formData.append('txid', txid);
  if (file) formData.append('proof', file);

  const res = await fetch(`${API_BASE}/recharge/submit`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${state.token}` },
    body: formData
  });
  const data = await res.json();

  if (data.success) {
    showSuccessToast(() => {
      alert('Deposit submitted! Your deposit details are saved below and awaiting approval.');
      el.depositAmountInput.value = '';
      el.depositTxidInput.value = '';
      if (el.depositProofFile) el.depositProofFile.value = '';
      loadRechargeInfo();
    });
  } else {
    alert(data.message || 'Failed to submit deposit.');
  }
});

// -------------------------------------------------------------
// 4. ORDER HISTORY & UNPREPARED ORDERS
// -------------------------------------------------------------
async function loadOrders(status = 'all') {
  document.querySelectorAll('.order-subtab').forEach(b => {
    if (b.dataset.sub === status) b.classList.add('active');
    else b.classList.remove('active');
  });

  const data = await api(`/orders?status=${status}`);
  if (data.success) {
    if (!data.orders || data.orders.length === 0) {
      el.ordersListContainer.innerHTML = `
        <div style="text-align: center; padding: 40px 16px; color: #94a3b8; font-size: 14px;">
          No orders found in this category.
        </div>
      `;
      return;
    }

    el.ordersListContainer.innerHTML = data.orders.map(o => {
      const statusClass = o.status === 'completed' ? 'status-completed' : (o.status === 'unprepared' ? 'status-unprepared' : 'status-default');
      return `
      <div class="order-card">
        <div class="order-card-head">
          <span class="order-card-no">Order #${o.order_no}</span>
          <span class="order-card-status ${statusClass}">${o.status.toUpperCase()}</span>
        </div>
        <div class="order-card-body">
          <img class="order-card-img" src="${o.product_image || 'https://images.unsplash.com/photo-1546435770-a3e426bf472b?w=100'}" alt="${o.product_name || 'Product'}">
          <div class="order-card-info">
            <div class="order-card-title">${o.product_name}</div>
            <div class="order-card-amount">USDT ${parseFloat(o.amount).toFixed(2)}</div>
          </div>
        </div>
        <div class="order-card-footer">
          <span>Expected Return: <strong style="color: #ea580c;">+${parseFloat(o.commission).toFixed(2)} USDT</strong></span>
          <span>${(o.created_at || '').slice(0, 16)}</span>
        </div>
        ${o.status === 'unprepared' ? `
          <button type="button" class="order-card-btn" onclick="completeUnpreparedOrder(${o.id})">
            Pay &amp; Complete Order
          </button>
        ` : ''}
      </div>
      `;
    }).join('');
  }
}

// Complete Unprepared Order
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
      alert(data.message);
      switchTab('recharge');
    } else {
      alert(data.message || 'Failed to complete order.');
    }
  }
};

document.querySelectorAll('.order-subtab').forEach(b => {
  b.addEventListener('click', () => loadOrders(b.dataset.sub));
});

// -------------------------------------------------------------
// 5. PERSONAL / PROFILE & WITHDRAWAL
// -------------------------------------------------------------
async function loadUserProfile() {
  const data = await api('/user/profile');
  if (data.success && data.user) {
    state.user = data.user;
    el.profileUsername.textContent = data.user.username;
    el.profileInviteCode.textContent = data.user.invite_code;
    el.profileBalance.textContent = parseFloat(data.user.balance).toFixed(2);
    el.profileFrozen.textContent = parseFloat(data.user.frozen_balance).toFixed(2);

    const personalBen = document.getElementById('personal-today-benefits');
    if (personalBen) {
      personalBen.textContent = parseFloat(data.user.cycle_profit || 0).toFixed(2);
    }

    const deskBal = document.getElementById('desktop-header-balance');
    if (deskBal) deskBal.textContent = parseFloat(data.user.balance).toFixed(2);
    const deskUser = document.getElementById('desktop-header-username');
    if (deskUser) deskUser.textContent = data.user.username;

    const vipLvl = parseInt(data.user.vip_level || 1, 10);
    const vipBadge = document.getElementById('profile-vip-badge');
    if (vipBadge) vipBadge.textContent = `VIP ${vipLvl}`;
    const vipMenuLabel = document.getElementById('profile-vip-label');
    if (vipMenuLabel) {
      vipMenuLabel.textContent = vipLvl >= 2 ? `VIP ${vipLvl} Active ›` : `VIP ${vipLvl} · Upgrade ›`;
    }

    const partnerLabel = document.getElementById('profile-partner-label');
    if (partnerLabel) {
      partnerLabel.textContent = data.user.bound_partner_username ? `${data.user.bound_partner_username} ›` : 'Not Bound ›';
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
        taskStatusEl.innerHTML = `⚠️ Daily Task Progress: <strong>${completed} / ${max}</strong> (Must complete all tasks to unlock withdrawal)`;
      } else {
        taskStatusEl.style.background = '#f0fdf4';
        taskStatusEl.style.borderColor = '#bbf7d0';
        taskStatusEl.style.color = '#16a34a';
        taskStatusEl.innerHTML = `✓ Daily Tasks Completed: <strong>${completed} / ${max}</strong> (Withdrawal Unlocked)`;
      }
    }
  }

  const listEl = document.getElementById('withdraw-history-list');
  if (listEl && recData && recData.success) {
    const records = recData.records || [];
    if (records.length === 0) {
      listEl.innerHTML = '<div class="tx-history-empty">No withdrawal records yet.</div>';
    } else {
      listEl.innerHTML = records.map(w => {
        const st = (w.status || 'pending').toLowerCase();
        const stCls = st === 'approved' ? 'st-approved' : (st === 'rejected' ? 'st-rejected' : 'st-pending');
        return `
          <div class="tx-history-item">
            <div class="tx-history-top">
              <span class="tx-history-amount">${parseFloat(w.amount || 0).toFixed(2)} USDT</span>
              <span class="tx-history-status ${stCls}">${escapeHtml(st)}</span>
            </div>
            <div class="tx-history-meta">
              <div><strong>TRC-20 Address:</strong> ${escapeHtml(w.trc20_address || '-')}</div>
              <div><strong>Requested:</strong> ${escapeHtml((w.created_at || '').slice(0, 16))}</div>
              ${w.processed_at ? `<div><strong>Processed:</strong> ${escapeHtml(w.processed_at.slice(0, 16))}</div>` : ''}
            </div>
            ${w.admin_notes ? `<div class="tx-history-notes"><strong>Notes:</strong> ${escapeHtml(w.admin_notes)}</div>` : ''}
          </div>
        `;
      }).join('');
    }
  }
}

el.btnSubmitWithdraw.addEventListener('click', async () => {
  // Check client task completion requirement
  if (state.user && state.user.completed_tasks < state.user.max_daily_tasks) {
    alert(`You must complete all daily tasks (${state.user.completed_tasks}/${state.user.max_daily_tasks} completed) before submitting a withdrawal.`);
    return;
  }

  const amount = el.withdrawAmountInput.value;
  const address = el.withdrawAddressInput.value;
  const pin = el.withdrawPinInput.value;

  const minWith = state.publicConfig?.min_withdraw || 30;
  const maxWith = state.publicConfig?.max_withdraw || 50000;
  const amtNum = parseFloat(amount);
  if (!amount || isNaN(amtNum) || amtNum < minWith || (maxWith > 0 && amtNum > maxWith)) {
    alert(`Please enter a valid withdrawal amount between ${minWith} and ${maxWith} USDT.`);
    return;
  }
  if (!address) {
    alert('Please enter your TRC-20 destination address.');
    return;
  }

  const data = await api('/withdraw/submit', {
    method: 'POST',
    body: JSON.stringify({
      amount: parseFloat(amount),
      trc20_address: address,
      withdrawal_pin: pin
    })
  });

  if (data.success) {
    showSuccessToast(() => {
      alert(data.message);
      el.withdrawAmountInput.value = '';
      el.withdrawPinInput.value = '';
      loadWithdrawalView();
    });
  } else {
    alert(data.message || 'Withdrawal failed.');
  }
});

// VIP Membership & VIP 2 Upgrade Modal Logic
const modalVipUpgrade = document.getElementById('modal-vip-upgrade');

window.openVipModal = async function() {
  if (!modalVipUpgrade) return;
  modalVipUpgrade.classList.add('active');
  await loadVipStatusModal();
};

async function loadVipStatusModal() {
  const data = await api('/vip/status');
  if (!data || !data.success) return;

  const curr = data.current_tier || { name: `VIP ${data.current_vip}`, daily_tasks: 60, commission_rate: 0.006 };
  const vip2 = data.vip2_tier || { name: 'VIP 2', daily_tasks: 70, commission_rate: 0.008 };
  const c = data.criteria || {};
  const p = data.progress || {};

  const currNameEl = document.getElementById('vip-curr-name');
  const currSpecsEl = document.getElementById('vip-curr-specs');
  const nextNameEl = document.getElementById('vip-next-name');
  const nextSpecsEl = document.getElementById('vip-next-specs');
  if (currNameEl) currNameEl.textContent = curr.name;
  if (currSpecsEl) currSpecsEl.textContent = `${curr.daily_tasks} Tasks · ${(curr.commission_rate * 100).toFixed(2)}% Rate · Cap $${parseFloat(curr.max_profit || 10).toFixed(2)}`;
  if (nextNameEl) nextNameEl.textContent = vip2.name;
  if (nextSpecsEl) nextSpecsEl.textContent = `${vip2.daily_tasks} Tasks · ${(vip2.commission_rate * 100).toFixed(2)}% Rate · Cap $${parseFloat(vip2.max_profit || 20).toFixed(2)}`;

  const critList = document.getElementById('vip-criteria-list');
  if (critList) {
    const rows = [
      {
        label: `Minimum Balance: ${parseFloat(c.min_balance || 0).toFixed(2)} USDT`,
        val: `${parseFloat(p.balance || 0).toFixed(2)} / ${parseFloat(c.min_balance || 0).toFixed(2)}`,
        met: !!p.balance_met
      },
      {
        label: `Completed Orders: ${c.min_orders || 0}`,
        val: `${p.completed_orders || 0} / ${c.min_orders || 0}`,
        met: !!p.orders_met
      }
    ];
    if ((c.min_referrals || 0) > 0) {
      rows.push({
        label: `Active Referrals: ${c.min_referrals}`,
        val: `${p.referrals || 0} / ${c.min_referrals}`,
        met: !!p.referrals_met
      });
    }
    critList.innerHTML = rows.map(r => `
      <div class="vip-crit-row ${r.met ? 'met' : ''}">
        <div>
          <div style="font-weight:600; color:#0f172a;">${r.label}</div>
          <div style="font-size:11px; color:#64748b;">Current: ${r.val}</div>
        </div>
        <span class="vip-crit-badge ${r.met ? 'met' : 'unmet'}">${r.met ? '✓ Met' : 'Pending'}</span>
      </div>
    `).join('');
  }

  const policyEl = document.getElementById('vip-approval-policy');
  if (policyEl) {
    policyEl.textContent = c.require_approval
      ? '🛡️ Admin Verification Policy: Once all criteria are met, submit an upgrade application for administrator approval.'
      : '⚡ Instant Upgrade Policy: VIP 2 unlocks automatically once all criteria above are met.';
  }

  const btnReq = document.getElementById('btn-request-vip2');
  if (btnReq) {
    if (data.current_vip >= 2) {
      btnReq.disabled = true;
      btnReq.textContent = `✓ VIP ${data.current_vip} Active`;
    } else if (data.pending_request) {
      btnReq.disabled = true;
      btnReq.textContent = '⏳ VIP 2 Request Pending Admin Approval';
    } else if (data.eligible) {
      btnReq.disabled = false;
      btnReq.textContent = 'Apply for VIP 2 Upgrade';
    } else {
      btnReq.disabled = true;
      btnReq.textContent = 'Meet Criteria Above to Apply for VIP 2';
    }
  }

  const histEl = document.getElementById('vip-requests-history-list');
  if (histEl) {
    const reqs = data.requests || [];
    if (reqs.length === 0) {
      histEl.innerHTML = '<div class="tx-history-empty">No VIP upgrade requests yet.</div>';
    } else {
      histEl.innerHTML = reqs.map(r => {
        const st = (r.status || 'pending').toLowerCase();
        const stCls = st === 'approved' ? 'st-approved' : (st === 'rejected' ? 'st-rejected' : 'st-pending');
        return `
          <div class="tx-history-item">
            <div class="tx-history-top">
              <span class="tx-history-amount">VIP ${r.current_vip} → VIP ${r.requested_vip}</span>
              <span class="tx-history-status ${stCls}">${escapeHtml(st)}</span>
            </div>
            <div class="tx-history-meta">
              <div><strong>Snapshot:</strong> Bal ${parseFloat(r.user_balance || 0).toFixed(2)} USDT · ${r.user_completed_orders || 0} Orders · ${r.user_referrals || 0} Refs</div>
              <div><strong>Requested:</strong> ${escapeHtml((r.created_at || '').slice(0, 16))}</div>
              ${r.processed_at ? `<div><strong>Reviewed:</strong> ${escapeHtml(r.processed_at.slice(0, 16))}</div>` : ''}
            </div>
            ${r.admin_notes ? `<div class="tx-history-notes"><strong>Admin Notes:</strong> ${escapeHtml(r.admin_notes)}</div>` : ''}
          </div>
        `;
      }).join('');
    }
  }
}

document.getElementById('menu-btn-vip')?.addEventListener('click', window.openVipModal);
document.getElementById('btn-close-vip')?.addEventListener('click', () => modalVipUpgrade?.classList.remove('active'));
document.getElementById('btn-cancel-vip')?.addEventListener('click', () => modalVipUpgrade?.classList.remove('active'));
modalVipUpgrade?.addEventListener('click', (e) => {
  if (e.target === modalVipUpgrade) modalVipUpgrade.classList.remove('active');
});

document.getElementById('btn-request-vip2')?.addEventListener('click', async () => {
  const btn = document.getElementById('btn-request-vip2');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Submitting...';
  }
  const data = await api('/vip/request-upgrade', { method: 'POST' });
  if (data.success) {
    showSuccessToast(() => {
      alert(data.message);
      loadVipStatusModal();
      loadUserProfile();
      loadTradeStatus();
    });
  } else {
    alert(data.message || 'Unable to submit VIP 2 upgrade request.');
    loadVipStatusModal();
  }
});

// Profile Menu Action Buttons
document.getElementById('menu-btn-recharge').addEventListener('click', () => switchTab('recharge'));
document.getElementById('menu-btn-withdraw').addEventListener('click', () => switchTab('withdraw'));
document.getElementById('menu-btn-trc20').addEventListener('click', async () => {
  const newAddr = prompt('Enter your TRC-20 USDT Receiving Wallet Address:', state.user?.trc20_address || '');
  if (newAddr && newAddr.trim()) {
    const data = await api('/user/update-trc20', {
      method: 'POST',
      body: JSON.stringify({ trc20_address: newAddr.trim() })
    });
    if (data.success) {
      alert('TRC-20 address successfully bound to account!');
      loadUserProfile();
    } else {
      alert(data.message || 'Failed to update TRC-20 address.');
    }
  }
});
document.getElementById('menu-btn-support').addEventListener('click', () => {
  window.open(state.publicConfig.customer_service_url || 'https://t.me/review_robot_support', '_blank');
});
document.getElementById('menu-btn-logout').addEventListener('click', logoutUser);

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
  const title = card.getAttribute('data-cert-title') || 'Official Certificate';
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
  // Check URL query for referral code e.g. ?ref=CODE
  const urlParams = new URLSearchParams(window.location.search);
  const refParam = urlParams.get('ref') || urlParams.get('code');
  if (refParam) {
    const inviteIn = document.getElementById('gate-reg-invite-code');
    if (inviteIn) inviteIn.value = refParam.toUpperCase();
    setAuthMode('register');
  }

  // Load public settings
  const config = await api('/system/public-config');
  if (config && config.success) {
    state.publicConfig = config;
  }

  // Verify stored token if present
  if (state.token) {
    const res = await api('/user/profile');
    if (res && res.success && res.user) {
      state.user = res.user;
      showAppMain();
      return;
    } else {
      // Stale or invalid token
      logoutUser();
      return;
    }
  }

  // If no token exists: Show Sign In / Sign Up Gate directly!
  showAuthGate();
}

// Start application
init();
