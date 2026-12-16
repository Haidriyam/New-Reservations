// ===================================================
// ADMIN PORTAL CONTROL JAVASCRIPT
// Full control over users, balance, tasks, lucky orders,
// invite codes, RBAC team roles & catalog
// ===================================================

const ADMIN_API = '/api/admin';

const adminState = {
  token: localStorage.getItem('rr_admin_token') || '',
  admin: JSON.parse(localStorage.getItem('rr_admin_user') || 'null'),
  currentSection: 'overview',
  activeUserId: null,
  usersList: [],
  usersSearchQuery: ''
};

function escapeHtml(str) {
  return String(str || '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

// API Fetch with Admin Auth (VPN-resilient headers, no-store cache, timeout)
async function adminApi(endpoint, options = {}) {
  const headers = { ...(options.headers || {}) };
  // Never pass previous token to login endpoint
  if (adminState.token && endpoint !== '/login') {
    headers['Authorization'] = `Bearer ${adminState.token}`;
    headers['X-Auth-Token'] = adminState.token;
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
    const res = await fetch(`${ADMIN_API}${endpoint}`, {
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
      data = { success: false, message: 'Unexpected server response.' };
    }
    if (res.status === 401 && endpoint !== '/login') {
      adminState.token = '';
      adminState.admin = null;
      localStorage.removeItem('rr_admin_token');
      localStorage.removeItem('rr_admin_user');
      showAdminLogin();
    }
    return data;
  } catch (err) {
    if (timeoutId) clearTimeout(timeoutId);
    console.error('Admin API Error:', err);
    const isAbort = err && err.name === 'AbortError';
    return { success: false, message: isAbort ? 'Request timed out. Please retry.' : 'Server connection error.' };
  }
}

function applyRoleVisibility(role) {
  const adminNav = document.getElementById('nav-item-admins');
  const settingsNav = document.getElementById('nav-item-settings');
  if (role !== 'superadmin') {
    if (adminNav) adminNav.style.display = 'none';
    if (settingsNav) settingsNav.style.display = 'none';
  } else {
    if (adminNav) adminNav.style.display = 'flex';
    if (settingsNav) settingsNav.style.display = 'flex';
  }
}

function showAdminLogin() {
  const loginView = document.getElementById('admin-login-view');
  const dashView = document.getElementById('admin-dashboard-view');
  if (loginView) loginView.style.display = 'flex';
  if (dashView) dashView.style.display = 'none';
}

function showAdminDashboard() {
  try {
    const loginView = document.getElementById('admin-login-view');
    const dashView = document.getElementById('admin-dashboard-view');
    if (loginView) loginView.style.display = 'none';
    if (dashView) dashView.style.display = 'flex';

    if (adminState.admin) {
      const uName = document.getElementById('admin-user-name');
      const rLabel = document.getElementById('admin-user-role-label');
      const sideBadge = document.getElementById('admin-sidebar-role-badge');
      if (uName) uName.textContent = adminState.admin.username;
      if (rLabel) rLabel.textContent = adminState.admin.role || 'superadmin';
      if (sideBadge) sideBadge.textContent = (adminState.admin.role || 'superadmin').toUpperCase();
      applyRoleVisibility(adminState.admin.role);
    }
    switchAdminSection('overview');
    loadDashboardStats();
  } catch (err) {
    console.error('showAdminDashboard error:', err);
  }
}

// Admin Login Form
document.getElementById('form-admin-login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const username = document.getElementById('admin-username-input').value.trim();
  const password = document.getElementById('admin-password-input').value;
  const submitBtn = e.target.querySelector('button[type="submit"]');
  const errorBox = document.getElementById('admin-login-error');
  if (errorBox) errorBox.style.display = 'none';

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Authenticating...';
  }

  const data = await adminApi('/login', {
    method: 'POST',
    body: JSON.stringify({ username, password })
  });

  if (submitBtn) {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Authenticate & Sign In';
  }

  if (data.success) {
    adminState.token = data.token;
    adminState.admin = data.admin;
    localStorage.setItem('rr_admin_token', data.token);
    localStorage.setItem('rr_admin_user', JSON.stringify(data.admin));
    showAdminDashboard();
  } else {
    if (errorBox) {
      errorBox.textContent = data.message || 'Login failed. Please check your username and password.';
      errorBox.style.display = 'block';
    } else {
      alert(data.message || 'Login failed.');
    }
  }
});

// Admin Logout
document.getElementById('btn-admin-logout').addEventListener('click', () => {
  localStorage.removeItem('rr_admin_token');
  localStorage.removeItem('rr_admin_user');
  adminState.token = '';
  adminState.admin = null;
  showAdminLogin();
});

// Section Navigation
function switchAdminSection(secName) {
  adminState.currentSection = secName;

  document.querySelectorAll('.sidebar-nav .nav-link').forEach(link => {
    if (link.dataset.section === secName) link.classList.add('active');
    else link.classList.remove('active');
  });

  document.querySelectorAll('.admin-section').forEach(sec => {
    sec.style.display = 'none';
  });

  const target = document.getElementById(`sec-${secName}`);
  if (target) target.style.display = 'block';

  const titles = {
    overview: 'Dashboard Overview',
    users: 'Users Management & Task Controls',
    'vip-control': 'VIP & Tier Control',
    'invite-codes': 'Code & Token Generator',
    'lucky-orders': 'Lucky Orders Injector',
    recharges: 'Recharge Approvals',
    withdrawals: 'Withdrawal Requests',
    products: 'Products Catalog Pool',
    admins: 'Admin Team & RBAC Management',
    settings: 'Global Platform Settings'
  };
  document.getElementById('admin-page-title').textContent = titles[secName] || 'HQ Control';

  if (secName === 'overview') loadDashboardStats();
  if (secName === 'users') loadUsersTable();
  if (secName === 'vip-control') loadVipControlSection();
  if (secName === 'invite-codes') loadInviteCodesTable();
  if (secName === 'lucky-orders') loadLuckyOrdersSection();
  if (secName === 'recharges') loadRechargesTable();
  if (secName === 'withdrawals') loadWithdrawalsTable();
  if (secName === 'products') loadProductsTable();
  if (secName === 'admins') loadAdminsTable();
  if (secName === 'settings') loadSettingsForm();
}

document.querySelectorAll('.sidebar-nav .nav-link').forEach(link => {
  link.addEventListener('click', () => switchAdminSection(link.dataset.section));
});

// -------------------------------------------------------------
// 1. DASHBOARD OVERVIEW
// -------------------------------------------------------------
async function loadDashboardStats() {
  const data = await adminApi('/dashboard-stats');
  if (data.success && data.stats) {
    document.getElementById('stat-total-users').textContent = data.stats.total_users;
    document.getElementById('stat-total-balance').textContent = data.stats.total_user_balance;
    document.getElementById('stat-pending-recharges').textContent = data.stats.pending_recharges;
    document.getElementById('stat-pending-withdrawals').textContent = data.stats.pending_withdrawals;
    document.getElementById('stat-completed-orders').textContent = data.stats.completed_orders;
    document.getElementById('stat-active-lucky').textContent = data.stats.active_lucky_triggers;
    const elTokens = document.getElementById('stat-active-tokens');
    if (elTokens) elTokens.textContent = data.stats.active_tokens || 0;
    const elVip = document.getElementById('stat-pending-vip');
    if (elVip) elVip.textContent = data.stats.pending_vip_requests || 0;
  }
}

// -------------------------------------------------------------
// 2. USERS MANAGEMENT (Create, Delete, Freeze, Adjust, Start/Stop Tasks)
// -------------------------------------------------------------
function filterUsersList(users, rawQuery) {
  const q = String(rawQuery || '').trim().toLowerCase();
  if (!q) return users;
  const cleanIdQuery = q.startsWith('#') ? q.slice(1) : q;
  return users.filter(u => {
    const idStr = String(u.id || '');
    const username = String(u.username || '').toLowerCase();
    const inviteCode = String(u.invite_code || '').toLowerCase();
    const invitedBy = String(u.invited_by || '').toLowerCase();
    const partner = String(u.bound_partner_username || '').toLowerCase();
    const agent = String(u.assigned_admin_username || u.created_by_admin || '').toLowerCase();
    const status = String(u.status || '').toLowerCase();
    const vipStr = `vip ${u.vip_level || 1}`;
    const vipCompact = `vip${u.vip_level || 1}`;
    return (
      idStr === cleanIdQuery ||
      idStr.includes(cleanIdQuery) ||
      username.includes(q) ||
      inviteCode.includes(q) ||
      invitedBy.includes(q) ||
      partner.includes(q) ||
      agent.includes(q) ||
      status.includes(q) ||
      vipStr.includes(q) ||
      vipCompact.includes(q)
    );
  });
}

function renderUsersTable() {
  const isSuper = adminState.admin?.role === 'superadmin';
  const tbody = document.getElementById('admin-users-table-body');
  const countEl = document.getElementById('admin-users-count');
  const clearBtn = document.getElementById('btn-clear-users-search');
  if (!tbody) return;

  const allUsers = adminState.usersList || [];
  const filtered = filterUsersList(allUsers, adminState.usersSearchQuery);

  if (clearBtn) {
    clearBtn.style.display = adminState.usersSearchQuery ? 'inline-block' : 'none';
  }
  if (countEl) {
    countEl.textContent = adminState.usersSearchQuery
      ? `${filtered.length} of ${allUsers.length} users`
      : `${allUsers.length} user${allUsers.length === 1 ? '' : 's'}`;
  }

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="10" style="text-align:center; padding:24px; color:#94a3b8;">${
      adminState.usersSearchQuery
        ? `No users match "${adminState.usersSearchQuery.replace(/[<>&"]/g, '')}"`
        : 'No clients found for your account'
    }</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(u => {
    const agentLabel = u.assigned_admin_username || u.created_by_admin || (u.invited_by || 'Direct');
    const safeUserAttr = escapeHtml(JSON.stringify(u.username || ''));
    const safePartnerAttr = escapeHtml(JSON.stringify(u.bound_partner_username || ''));
    const safeAgentAttr = escapeHtml(JSON.stringify(agentLabel));
    return `
      <tr>
        <td>#${u.id}</td>
        <td>
          <strong style="color:#fff;">${escapeHtml(u.username)}</strong>
          <div style="font-size:11px; color:#94a3b8;">VIP ${u.vip_level}</div>
        </td>
        <td>
          <div style="font-weight:700; color:${parseFloat(u.balance) < 0 ? '#ef4444' : '#10b981'}; font-size:14px;">
            ${parseFloat(u.balance).toFixed(2)} USDT
          </div>
          ${u.frozen_balance > 0 ? `<div style="font-size:11px; color:#ef4444;">Frozen: ${parseFloat(u.frozen_balance).toFixed(2)}</div>` : ''}
        </td>
        <td>
          <strong>${u.completed_tasks} / ${u.max_daily_tasks}</strong>
          <div style="font-size:11px; color:#38bdf8;">Max Profit: ${parseFloat(u.max_profit || 10).toFixed(2)}</div>
          <button class="btn-sm btn-secondary-sm" style="margin-top:4px; font-size:11px;" onclick="openAdjustTasksModal(${u.id}, ${safeUserAttr}, ${u.completed_tasks}, ${u.max_daily_tasks}, ${u.max_profit || 10.00}, ${u.tasks_allowed})">✏️ Tasks/Profit</button>
        </td>
        <td>
          <span class="badge-status ${u.tasks_allowed != 0 ? 'badge-active' : 'badge-suspended'}" style="font-size:11px;">
            ${u.tasks_allowed != 0 ? '✓ Allowed' : '⏸ Paused'}
          </span>
          <button class="btn-sm ${u.tasks_allowed != 0 ? 'btn-danger-sm' : 'btn-success-sm'}" style="margin-top:4px; font-size:11px; display:block;" onclick="toggleUserTasks(${u.id})">
            ${u.tasks_allowed != 0 ? '⏹ Pause Tasks' : '▶ Start Tasks'}
          </button>
        </td>
        <td>
          ${u.bound_partner_username ? `
            <div style="font-weight:700; color:#10b981; font-size:13px;">🔗 ${escapeHtml(u.bound_partner_username)}</div>
            <button class="btn-sm btn-secondary-sm" style="margin-top:4px; font-size:10px; padding:2px 6px;" onclick="promptBindPartner(${u.id}, ${safeUserAttr}, ${safePartnerAttr})">Change</button>
          ` : `
            <span style="color:#64748b; font-size:12px;">None</span>
            <button class="btn-sm btn-primary-sm" style="margin-top:4px; font-size:10px; padding:2px 6px; display:block;" onclick="promptBindPartner(${u.id}, ${safeUserAttr}, '')">+ Bind</button>
          `}
          ${parseFloat(u.team_commission_unclaimed || 0) > 0 ? `<div style="font-size:10px; color:#f59e0b; font-weight:700; margin-top:3px;">Unclaimed: ${parseFloat(u.team_commission_unclaimed).toFixed(2)}</div>` : ''}
        </td>
        <td><code style="color:#ea580c; font-weight:700;">${escapeHtml(u.invite_code)}</code></td>
        <td>
          <div style="font-weight:600; color:#cbd5e1; font-size:12px;">${escapeHtml(agentLabel)}</div>
          ${isSuper ? `<button class="btn-sm btn-secondary-sm" style="margin-top:3px; font-size:10px; padding:2px 6px;" onclick="openAssignAgentModal(${u.id}, ${safeUserAttr}, ${safeAgentAttr})">Assign</button>` : ''}
        </td>
        <td>
          <span class="badge-status ${u.status === 'active' ? 'badge-active' : 'badge-suspended'}">${escapeHtml(u.status)}</span>
        </td>
        <td>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button class="btn-sm btn-info-sm" style="background:#0284c7; color:#fff;" onclick="viewUserTasks(${u.id}, ${safeUserAttr})">📋 Tasks</button>
            <button class="btn-sm" style="background:#ca8a04; color:#fff;" onclick="openSetVipModal(${u.id}, ${safeUserAttr}, ${u.vip_level || 1}, ${u.max_daily_tasks || 60}, ${u.max_profit || 10})">👑 VIP</button>
            <button class="btn-sm btn-primary-sm" onclick="openAdjustBalModal(${u.id}, ${safeUserAttr}, ${u.balance})">± Bal</button>
            <button class="btn-sm btn-success-sm" style="background:#10b981; color:#fff;" onclick="openCreditCommModal(${u.id}, ${safeUserAttr})">+ Comm</button>
            <button class="btn-sm btn-warning-sm" style="background:#f59e0b; color:#fff;" onclick="prepareLuckyOrderForUser(${u.id})">✨ Lucky</button>
            <button class="btn-sm ${u.status === 'active' ? 'btn-secondary-sm' : 'btn-success-sm'}" onclick="toggleUserStatus(${u.id})">
              ${u.status === 'active' ? 'Freeze' : 'Unfreeze'}
            </button>
            ${isSuper ? `<button class="btn-sm btn-danger-sm" onclick="deleteUser(${u.id}, ${safeUserAttr})">Delete</button>` : ''}
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

async function loadUsersTable() {
  const isSuper = adminState.admin?.role === 'superadmin';
  const banner = document.getElementById('users-scope-banner');
  if (banner) {
    banner.style.display = 'block';
    if (isSuper) {
      banner.style.background = 'rgba(16, 185, 129, 0.1)';
      banner.style.border = '1px solid rgba(16, 185, 129, 0.25)';
      banner.style.color = '#10b981';
      banner.innerHTML = `👑 <strong>Superadmin Mode:</strong> Viewing all platform users, tasks, and system data across all agents.`;
    } else {
      banner.style.background = 'rgba(56, 189, 248, 0.1)';
      banner.style.border = '1px solid rgba(56, 189, 248, 0.25)';
      banner.style.color = '#38bdf8';
      banner.innerHTML = `🔒 <strong>Scoped Agent Mode (${adminState.admin?.username || 'Agent'}):</strong> Showing only your invited, created, or assigned clients and their task activity.`;
    }
  }

  const data = await adminApi('/users');
  if (data.success) {
    adminState.usersList = data.users || [];
    renderUsersTable();
  }
}

document.getElementById('admin-users-search')?.addEventListener('input', (e) => {
  adminState.usersSearchQuery = e.target.value || '';
  renderUsersTable();
});

document.getElementById('btn-clear-users-search')?.addEventListener('click', () => {
  adminState.usersSearchQuery = '';
  const searchInput = document.getElementById('admin-users-search');
  if (searchInput) searchInput.value = '';
  renderUsersTable();
});

// Toggle User Tasks Allowed (Start/Stop Tasks)
window.toggleUserTasks = async function(id) {
  const data = await adminApi(`/users/${id}/toggle-tasks`, { method: 'POST' });
  if (data.success) {
    alert(data.message);
    loadUsersTable();
  } else {
    alert(data.message || 'Failed to toggle task permission.');
  }
};

// Bind / Unbind Partner
window.promptBindPartner = async function(userId, username, currentPartner) {
  const target = prompt(`Enter partner username to link with "${username}" (leave blank to unbind):`, currentPartner || '');
  if (target === null) return;
  const data = await adminApi(`/users/${userId}/bind-partner`, {
    method: 'POST',
    body: JSON.stringify({ partner_username: target.trim() })
  });
  if (data.success) {
    alert(data.message);
    loadUsersTable();
  } else {
    alert(data.message || 'Failed to bind partner.');
  }
};

// Credit Partner Commission Modal
window.openCreditCommModal = function(userId, username) {
  adminState.activeUserId = userId;
  document.getElementById('comm-modal-user').textContent = username;
  document.getElementById('comm-modal-amount').value = '1.00';
  document.getElementById('modal-credit-commission').classList.add('active');
};

document.getElementById('btn-confirm-credit-comm')?.addEventListener('click', async () => {
  const amt = document.getElementById('comm-modal-amount').value;
  if (!amt || parseFloat(amt) <= 0) {
    alert('Please enter a valid commission amount.');
    return;
  }
  const data = await adminApi(`/users/${adminState.activeUserId}/credit-commission`, {
    method: 'POST',
    body: JSON.stringify({ amount: parseFloat(amt) })
  });
  if (data.success) {
    alert(data.message);
    closeModal('modal-credit-commission');
    loadUsersTable();
  } else {
    alert(data.message || 'Failed to credit commission.');
  }
});

// Add User Modal
window.openAddUserModal = function() {
  document.getElementById('modal-add-user').classList.add('active');
};

document.getElementById('form-create-user-modal').addEventListener('submit', async (e) => {
  e.preventDefault();
  const rawBal = parseFloat(document.getElementById('newuser-bal').value);
  const rawTasks = parseInt(document.getElementById('newuser-tasks').value, 10);
  const rawMaxProfit = parseFloat(document.getElementById('newuser-maxprofit')?.value);
  const rawTasksAllowed = parseInt(document.getElementById('newuser-tasks-allowed')?.value, 10);
  const payload = {
    username: document.getElementById('newuser-name').value.trim(),
    password: document.getElementById('newuser-pass').value,
    balance: Number.isFinite(rawBal) ? rawBal : 0,
    max_daily_tasks: Number.isFinite(rawTasks) && rawTasks > 0 ? rawTasks : 60,
    max_profit: Number.isFinite(rawMaxProfit) ? rawMaxProfit : 10.00,
    vip_level: parseInt(document.getElementById('newuser-vip').value, 10) || 1,
    withdrawal_pin: document.getElementById('newuser-pin').value.trim(),
    tasks_allowed: Number.isFinite(rawTasksAllowed) ? rawTasksAllowed : 1,
    invite_code: document.getElementById('newuser-code').value.trim() || undefined,
    invited_by: document.getElementById('newuser-inviter').value.trim() || undefined
  };

  const data = await adminApi('/users', {
    method: 'POST',
    body: JSON.stringify(payload)
  });

  if (data.success) {
    alert(data.message || 'User created successfully!');
    closeModal('modal-add-user');
    document.getElementById('form-create-user-modal').reset();
    loadUsersTable();
    loadDashboardStats();
  } else {
    alert(data.message || 'Failed to create user.');
  }
});

// Delete User
window.deleteUser = async function(id, username) {
  if (!confirm(`Are you sure you want to permanently delete user "${username}"?\nAll associated orders, transactions, and lucky triggers will be wiped.`)) return;
  const data = await adminApi(`/users/${id}`, { method: 'DELETE' });
  if (data.success) {
    alert(data.message || 'User deleted successfully.');
    loadUsersTable();
    loadDashboardStats();
  } else {
    alert(data.message || 'Failed to delete user.');
  }
};

// Adjust Balance Modal (Supports +/- delta multiple times, negative balances, and direct set)
window.openAdjustBalModal = function(id, username, currentBal) {
  adminState.activeUserId = id;
  document.getElementById('bal-modal-user').textContent = username;
  document.getElementById('bal-modal-current').textContent = parseFloat(currentBal).toFixed(2);
  document.getElementById('bal-modal-amount').value = '';
  const exactEl = document.getElementById('bal-modal-exact');
  if (exactEl) exactEl.value = '';
  document.getElementById('modal-adjust-balance').classList.add('active');
};

document.getElementById('btn-confirm-adjust-bal').addEventListener('click', async () => {
  const exact = document.getElementById('bal-modal-exact')?.value.trim();
  const amount = document.getElementById('bal-modal-amount')?.value.trim();

  let payload = {};
  if (exact !== '' && !isNaN(exact)) {
    payload = { exact_balance: parseFloat(exact) };
  } else if (amount !== '' && !isNaN(amount)) {
    payload = { amount: parseFloat(amount) };
  } else {
    alert('Please enter an amount to add/subtract (e.g. +50 or -50) or set an exact balance.');
    return;
  }

  const data = await adminApi(`/users/${adminState.activeUserId}/adjust-balance`, {
    method: 'POST',
    body: JSON.stringify(payload)
  });

  if (data.success) {
    alert(data.message);
    closeModal('modal-adjust-balance');
    loadUsersTable();
    loadDashboardStats();
  } else {
    alert(data.message || 'Failed to adjust balance.');
  }
});

// Adjust Tasks & Max Profit Modal
window.openAdjustTasksModal = function(id, username, completed, max, maxProfit, tasksAllowed) {
  adminState.activeUserId = id;
  document.getElementById('task-modal-user').textContent = username;
  document.getElementById('task-modal-completed').value = completed;
  document.getElementById('task-modal-max').value = max;
  const profitEl = document.getElementById('task-modal-profit');
  if (profitEl) profitEl.value = (maxProfit !== undefined) ? maxProfit : 10.00;
  const allowedEl = document.getElementById('task-modal-allowed');
  if (allowedEl) allowedEl.value = (tasksAllowed !== undefined && tasksAllowed == 0) ? '0' : '1';
  const resetEl = document.getElementById('task-modal-reset-cycle');
  if (resetEl) resetEl.checked = false;
  document.getElementById('modal-adjust-tasks').classList.add('active');
};

document.getElementById('btn-confirm-adjust-tasks').addEventListener('click', async () => {
  const completed = document.getElementById('task-modal-completed').value;
  const max = document.getElementById('task-modal-max').value;
  const profit = document.getElementById('task-modal-profit')?.value || 10.00;
  const tasksAllowed = document.getElementById('task-modal-allowed')?.value || '1';
  const resetCycle = document.getElementById('task-modal-reset-cycle')?.checked || false;

  const data = await adminApi(`/users/${adminState.activeUserId}/update-tasks`, {
    method: 'POST',
    body: JSON.stringify({ 
      completed_tasks: parseInt(completed) || 0, 
      max_daily_tasks: parseInt(max) || 60,
      max_profit: parseFloat(profit) || 10.00,
      tasks_allowed: parseInt(tasksAllowed),
      reset_cycle_profit: resetCycle
    })
  });

  if (data.success) {
    alert(data.message);
    closeModal('modal-adjust-tasks');
    loadUsersTable();
  } else {
    alert(data.message || 'Failed to update tasks.');
  }
});

// Toggle User Status
window.toggleUserStatus = async function(id) {
  const data = await adminApi(`/users/${id}/toggle-status`, { method: 'POST' });
  if (data.success) {
    alert(data.message);
    loadUsersTable();
  }
};

window.closeModal = function(modalId) {
  document.getElementById(modalId).classList.remove('active');
};

// -------------------------------------------------------------
// 2.5 VIP CRITERIA, REQUESTS & DIRECT USER TIER CONTROL
// -------------------------------------------------------------
function getAdminVipDefaults(level) {
  const lvl = Math.max(1, parseInt(level, 10) || 1);
  const presets = {
    1: { tasks: 60, profit: 10 },
    2: { tasks: 70, profit: 20 },
    3: { tasks: 80, profit: 35 },
    4: { tasks: 90, profit: 60 },
    5: { tasks: 100, profit: 100 }
  };
  if (presets[lvl]) return presets[lvl];
  return {
    tasks: 100 + (lvl - 5) * 10,
    profit: 100 + (lvl - 5) * 50
  };
}

document.getElementById('newuser-vip')?.addEventListener('change', (e) => {
  const def = getAdminVipDefaults(e.target.value);
  const tIn = document.getElementById('newuser-tasks');
  const pIn = document.getElementById('newuser-maxprofit');
  if (tIn) tIn.value = def.tasks;
  if (pIn) pIn.value = def.profit.toFixed(2);
});

window.openSetVipModal = function(userId, username, currVip, currTasks, currProfit) {
  adminState.activeUserId = userId;
  document.getElementById('vip-modal-username').textContent = username;
  const lvlSelect = document.getElementById('vip-modal-level');
  const targetVal = String(currVip || 1);
  if (lvlSelect && !Array.from(lvlSelect.options).some(opt => opt.value === targetVal)) {
    const opt = document.createElement('option');
    opt.value = targetVal;
    opt.textContent = `VIP ${targetVal}`;
    lvlSelect.appendChild(opt);
  }
  if (lvlSelect) lvlSelect.value = targetVal;
  document.getElementById('vip-modal-tasks').value = currTasks || 60;
  document.getElementById('vip-modal-profit').value = parseFloat(currProfit || 10).toFixed(2);
  document.getElementById('modal-set-vip').classList.add('active');
};

document.getElementById('vip-modal-level')?.addEventListener('change', (e) => {
  const def = getAdminVipDefaults(e.target.value);
  document.getElementById('vip-modal-tasks').value = def.tasks;
  document.getElementById('vip-modal-profit').value = def.profit.toFixed(2);
});

document.getElementById('btn-confirm-set-vip')?.addEventListener('click', async () => {
  const payload = {
    vip_level: parseInt(document.getElementById('vip-modal-level').value, 10),
    max_daily_tasks: parseInt(document.getElementById('vip-modal-tasks').value, 10),
    max_profit: parseFloat(document.getElementById('vip-modal-profit').value)
  };
  const data = await adminApi(`/users/${adminState.activeUserId}/set-vip`, {
    method: 'POST',
    body: JSON.stringify(payload)
  });
  if (data.success) {
    alert(data.message);
    closeModal('modal-set-vip');
    loadUsersTable();
    loadDashboardStats();
  } else {
    alert(data.message || 'Failed to update VIP tier.');
  }
});

async function loadVipControlSection() {
  const [cfgRes, reqRes] = await Promise.all([
    adminApi('/vip-config'),
    adminApi('/vip-requests')
  ]);

  if (cfgRes && cfgRes.success && cfgRes.config) {
    const c = cfgRes.config;
    document.getElementById('vip2-min-balance').value = c.vip2_min_balance;
    document.getElementById('vip2-min-orders').value = c.vip2_min_orders;
    document.getElementById('vip2-min-referrals').value = c.vip2_min_referrals;
    document.getElementById('vip2-daily-tasks').value = c.vip2_daily_tasks;
    document.getElementById('vip2-commission-rate').value = c.vip2_commission_rate;
    document.getElementById('vip2-max-profit').value = c.vip2_max_profit;
    document.getElementById('vip2-require-approval').value = String(c.vip2_require_approval);

    const isSuper = (cfgRes.caller_role || adminState.admin?.role) === 'superadmin';
    const roEl = document.getElementById('vip-config-ro-notice');
    const saveBtn = document.getElementById('btn-save-vip-config');
    if (roEl) roEl.style.display = isSuper ? 'none' : 'block';
    if (saveBtn) saveBtn.style.display = isSuper ? 'inline-block' : 'none';
  }

  const tbody = document.getElementById('admin-vip-requests-body');
  if (tbody && reqRes && reqRes.success) {
    const list = reqRes.requests || [];
    if (list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:20px; color:#94a3b8;">No VIP upgrade requests found</td></tr>`;
    } else {
      tbody.innerHTML = list.map(r => `
        <tr>
          <td>#${r.id}</td>
          <td>
            <strong style="color:#fff;">${r.username}</strong>
            <div style="font-size:11px; color:#94a3b8;">Live: VIP ${r.live_vip} · ${parseFloat(r.live_balance || 0).toFixed(2)} USDT</div>
          </td>
          <td><strong>VIP ${r.current_vip} → VIP ${r.requested_vip}</strong></td>
          <td>
            <span class="badge-status ${r.live_eligible ? 'badge-active' : 'badge-suspended'}">
              ${r.live_eligible ? '✓ Criteria Met' : '⚠ Below Criteria'}
            </span>
            <div style="font-size:11px; color:#94a3b8; margin-top:3px;">Ord: ${r.live_orders} · Ref: ${r.live_referrals}</div>
          </td>
          <td style="font-size:12px; color:#cbd5e1;">
            Bal: ${parseFloat(r.user_balance || 0).toFixed(2)}<br>
            Ord: ${r.user_completed_orders || 0} · Ref: ${r.user_referrals || 0}
          </td>
          <td style="font-size:12px; color:#94a3b8;">${(r.created_at || '').slice(0, 16)}</td>
          <td><span class="badge-status badge-${r.status}">${r.status}</span></td>
          <td>
            ${r.status === 'pending' ? `
              <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button class="btn-sm btn-success-sm" onclick="processVipRequest(${r.id}, 'approve', ${r.requested_vip})">Approve VIP ${r.requested_vip}</button>
                <button class="btn-sm btn-danger-sm" onclick="processVipRequest(${r.id}, 'reject', ${r.requested_vip})">Reject</button>
              </div>
            ` : `
              <div style="font-size:11.5px; color:#94a3b8;">
                <div>${r.reviewed_by ? 'By ' + r.reviewed_by : 'Processed'}</div>
                ${r.admin_notes ? `<div style="color:#cbd5e1; margin-top:2px;">${r.admin_notes}</div>` : ''}
              </div>
            `}
          </td>
        </tr>
      `).join('');
    }
  }
}

document.getElementById('form-vip-config')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {
    vip2_min_balance: document.getElementById('vip2-min-balance').value,
    vip2_min_orders: document.getElementById('vip2-min-orders').value,
    vip2_min_referrals: document.getElementById('vip2-min-referrals').value,
    vip2_daily_tasks: document.getElementById('vip2-daily-tasks').value,
    vip2_commission_rate: document.getElementById('vip2-commission-rate').value,
    vip2_max_profit: document.getElementById('vip2-max-profit').value,
    vip2_require_approval: document.getElementById('vip2-require-approval').value
  };
  const data = await adminApi('/vip-config', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
  if (data.success) {
    alert(data.message);
    loadVipControlSection();
  } else {
    alert(data.message || 'Failed to save VIP rules.');
  }
});

window.processVipRequest = async function(id, action, reqVip) {
  const targetVip = reqVip || 2;
  const notes = prompt(`Enter admin notes for ${action}:`, action === 'approve' ? `Criteria verified, upgraded to VIP ${targetVip}` : 'Qualification criteria not met');
  if (notes === null) return;
  const data = await adminApi(`/vip-requests/${id}/process`, {
    method: 'POST',
    body: JSON.stringify({ action, notes })
  });
  if (data.success) {
    alert(data.message);
    loadVipControlSection();
    loadDashboardStats();
  } else {
    alert(data.message || 'Operation failed.');
  }
};

// -------------------------------------------------------------
// 3. INVITATION CODES & TOKENS GENERATOR
// -------------------------------------------------------------
async function loadInviteCodesTable() {
  const data = await adminApi('/invite-codes');
  const tbody = document.getElementById('admin-codes-table-body');
  if (!tbody) return;

  if (data.success) {
    if (!data.codes || data.codes.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:20px; color:#94a3b8;">No invitation codes created yet</td></tr>`;
      return;
    }

    tbody.innerHTML = data.codes.map(c => `
      <tr>
        <td><code style="color:#38bdf8; font-weight:700; font-size:13px;">${c.code}</code></td>
        <td><strong style="color:#10b981;">${parseFloat(c.bonus_balance).toFixed(2)} USDT</strong></td>
        <td><strong>${c.times_used}</strong> / ${c.max_uses === 0 ? '<span style="color:#94a3b8;">Unlimited</span>' : c.max_uses}</td>
        <td><span style="font-size:12px; color:#f8fafc;">VIP ${c.vip_level}</span></td>
        <td><span style="font-size:12px; color:#94a3b8;">${c.created_by || 'system'}</span></td>
        <td>
          <span class="badge-status ${c.is_active ? 'badge-active' : 'badge-suspended'}">
            ${c.is_active ? 'Active' : 'Disabled'}
          </span>
        </td>
        <td>
          <button class="btn-sm btn-danger-sm" onclick="deleteInviteCode(${c.id}, '${c.code}')">Delete</button>
        </td>
      </tr>
    `).join('');
  }
}

document.getElementById('form-generate-codes').addEventListener('submit', async (e) => {
  e.preventDefault();
  const customCode = document.getElementById('gen-custom-code').value.trim();
  const count = parseInt(document.getElementById('gen-batch-count').value, 10) || 1;
  const rawBonus = parseFloat(document.getElementById('gen-bonus-bal').value);
  const bonusBal = Number.isFinite(rawBonus) ? rawBonus : 0;
  const rawMaxUses = parseInt(document.getElementById('gen-max-uses').value, 10);
  const maxUses = (Number.isFinite(rawMaxUses) && rawMaxUses >= 0) ? rawMaxUses : 1;
  const vipLevel = parseInt(document.getElementById('gen-vip-level').value, 10) || 1;

  const data = await adminApi('/invite-codes/generate', {
    method: 'POST',
    body: JSON.stringify({
      code: customCode || undefined,
      count: count,
      bonus_balance: bonusBal,
      max_uses: maxUses,
      vip_level: vipLevel
    })
  });

  if (data.success) {
    alert(data.message || 'Invite code(s) generated!');
    document.getElementById('gen-custom-code').value = '';
    loadInviteCodesTable();
    loadDashboardStats();
  } else {
    alert(data.message || 'Failed to generate codes.');
  }
});

window.deleteInviteCode = async function(id, code) {
  if (!confirm(`Delete invite code "${code}"?`)) return;
  const data = await adminApi(`/invite-codes/${id}`, { method: 'DELETE' });
  if (data.success) {
    alert(data.message || 'Invite code deleted.');
    loadInviteCodesTable();
    loadDashboardStats();
  } else {
    alert(data.message || 'Failed to delete code.');
  }
};

// -------------------------------------------------------------
// 4. LUCKY ORDERS INJECTOR (Core Feature)
// -------------------------------------------------------------
async function loadLuckyOrdersSection() {
  const usersData = await adminApi('/users');
  const userSelect = document.getElementById('lucky-target-user-select');
  if (usersData.success && usersData.users) {
    userSelect.innerHTML = usersData.users.map(u => `
      <option value="${u.id}">${u.username} (Bal: ${parseFloat(u.balance).toFixed(2)} USDT, Task: ${u.completed_tasks}/${u.max_daily_tasks})</option>
    `).join('');
  }
  loadLuckyOrdersTable();
}

async function loadLuckyOrdersTable() {
  const data = await adminApi('/lucky-orders');
  const tbody = document.getElementById('admin-lucky-table-body');
  if (data.success) {
    if (!data.lucky_orders || data.lucky_orders.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:20px; color:#94a3b8;">No active lucky order triggers in queue</td></tr>`;
      return;
    }

    tbody.innerHTML = data.lucky_orders.map(t => `
      <tr>
        <td>#${t.id}</td>
        <td><strong style="color:#fff;">${t.username}</strong></td>
        <td>
          <span style="color:#f59e0b; font-weight:600;">
            ${t.trigger_type === 'next' ? 'Next "Start Matching"' : `At Task #${t.target_task_number}`}
          </span>
          ${parseFloat(t.minus_amount || 0) > 0 ? `<div style="font-size:11px; color:#ef4444; font-weight:700;">Minus: -${parseFloat(t.minus_amount).toFixed(2)} USDT</div>` : ''}
        </td>
        <td><strong style="color:#ea580c;">${parseFloat(t.amount).toFixed(2)} USDT</strong></td>
        <td><strong style="color:#10b981;">+${parseFloat(t.expected_return).toFixed(2)} USDT</strong></td>
        <td>${parseFloat(t.user_balance).toFixed(2)} USDT</td>
        <td>
          <span class="badge-status ${t.is_active ? 'badge-pending' : 'badge-completed'}">
            ${t.is_active ? 'Waiting Trigger' : 'Triggered / Used'}
          </span>
        </td>
        <td>
          <button class="btn-sm btn-danger-sm" onclick="deleteLuckyOrder(${t.id})">Delete</button>
        </td>
      </tr>
    `).join('');
  }
}

document.getElementById('form-inject-lucky-order').addEventListener('submit', async (e) => {
  e.preventDefault();
  const userId = document.getElementById('lucky-target-user-select').value;
  const triggerType = document.getElementById('lucky-trigger-type').value;
  const targetTaskNum = document.getElementById('lucky-target-task-num').value;
  const amount = document.getElementById('lucky-amount-input').value;
  const minusAmt = document.getElementById('lucky-minus-input')?.value || 0;
  const expectedReturn = document.getElementById('lucky-return-input').value;
  const prodName = document.getElementById('lucky-prod-name-input').value;

  const data = await adminApi(`/users/${userId}/inject-lucky-order`, {
    method: 'POST',
    body: JSON.stringify({
      trigger_type: triggerType,
      target_task_number: targetTaskNum,
      amount: parseFloat(amount),
      minus_amount: parseFloat(minusAmt) || 0,
      expected_return: parseFloat(expectedReturn),
      product_name: prodName
    })
  });

  if (data.success) {
    alert(data.message);
    loadLuckyOrdersTable();
    loadDashboardStats();
  } else {
    alert(data.message || 'Failed to inject lucky order.');
  }
});

window.prepareLuckyOrderForUser = function(userId) {
  switchAdminSection('lucky-orders');
  document.getElementById('lucky-target-user-select').value = userId;
};

window.deleteLuckyOrder = async function(id) {
  if (confirm('Delete this lucky order trigger?')) {
    const data = await adminApi(`/lucky-orders/${id}`, { method: 'DELETE' });
    if (data.success) {
      loadLuckyOrdersTable();
      loadDashboardStats();
    }
  }
};

// -------------------------------------------------------------
// 5. RECHARGE APPROVALS (Credits Balance to User)
// -------------------------------------------------------------
async function loadRechargesTable() {
  const data = await adminApi('/recharges');
  const tbody = document.getElementById('admin-recharge-table-body');
  if (data.success) {
    if (!data.recharges || data.recharges.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:20px; color:#94a3b8;">No recharge requests found</td></tr>`;
      return;
    }

    tbody.innerHTML = data.recharges.map(r => `
      <tr>
        <td>#${r.id}</td>
        <td>
          <strong style="color:#fff;">${escapeHtml(r.username)}</strong>
          <div style="font-size:11px; color:#94a3b8;">Current: ${parseFloat(r.user_balance).toFixed(2)} USDT</div>
        </td>
        <td><strong style="color:#10b981; font-size:14px;">+${parseFloat(r.amount).toFixed(2)} USDT</strong></td>
        <td>
          <code style="font-size:11px; color:#ea580c;">${escapeHtml(r.txid || 'Direct transfer')}</code>
        </td>
        <td>
          ${r.proof_image ? `<a href="${escapeHtml(r.proof_image)}" target="_blank" rel="noopener" style="color:#38bdf8; font-weight:600;">View Receipt ↗</a>` : '<span style="color:#64748b;">None</span>'}
        </td>
        <td style="font-size:12px; color:#94a3b8;">${escapeHtml((r.created_at || '').slice(0, 16))}</td>
        <td>
          <span class="badge-status badge-${escapeHtml(r.status)}">${escapeHtml(r.status)}</span>
        </td>
        <td>
          ${r.status === 'pending' ? `
            <div style="display:flex; gap:6px;">
              <button class="btn-sm btn-success-sm" onclick="processRecharge(${r.id}, 'approve')">Approve & Credit</button>
              <button class="btn-sm btn-danger-sm" onclick="processRecharge(${r.id}, 'reject')">Reject</button>
            </div>
          ` : `<div style="font-size:11.5px; color:#94a3b8;">
            <div>${r.processed_at ? escapeHtml(r.processed_at.slice(0, 16)) : 'Processed'}</div>
            ${r.admin_notes ? `<div style="color:#cbd5e1; margin-top:2px;">${escapeHtml(r.admin_notes)}</div>` : ''}
          </div>`}
        </td>
      </tr>
    `).join('');
  }
}

window.processRecharge = async function(id, action) {
  const notes = prompt(`Enter notes for ${action}:`, action === 'approve' ? 'Confirmed on Tronscan' : 'Invalid receipt');
  if (notes === null) return;
  const data = await adminApi(`/recharges/${id}/process`, {
    method: 'POST',
    body: JSON.stringify({ action, notes })
  });

  if (data.success) {
    alert(data.message);
    loadRechargesTable();
    loadDashboardStats();
  } else {
    alert(data.message || 'Operation failed.');
  }
};

// -------------------------------------------------------------
// 6. WITHDRAWAL APPROVALS
// -------------------------------------------------------------
async function loadWithdrawalsTable() {
  const data = await adminApi('/withdrawals');
  const tbody = document.getElementById('admin-withdrawals-table-body');
  if (data.success) {
    if (!data.withdrawals || data.withdrawals.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:20px; color:#94a3b8;">No withdrawal requests found</td></tr>`;
      return;
    }

    tbody.innerHTML = data.withdrawals.map(w => `
      <tr>
        <td>#${w.id}</td>
        <td><strong style="color:#fff;">${escapeHtml(w.username)}</strong></td>
        <td><strong style="color:#ef4444; font-size:14px;">-${parseFloat(w.amount).toFixed(2)} USDT</strong></td>
        <td><code style="font-size:11px; color:#38bdf8;">${escapeHtml(w.trc20_address)}</code></td>
        <td style="font-size:12px; color:#94a3b8;">${escapeHtml((w.created_at || '').slice(0, 16))}</td>
        <td><span class="badge-status badge-${escapeHtml(w.status)}">${escapeHtml(w.status)}</span></td>
        <td>
          ${w.status === 'pending' ? `
            <div style="display:flex; gap:6px;">
              <button class="btn-sm btn-success-sm" onclick="processWithdrawal(${w.id}, 'approve')">Approve</button>
              <button class="btn-sm btn-danger-sm" onclick="processWithdrawal(${w.id}, 'reject')">Reject & Refund</button>
            </div>
          ` : `<div style="font-size:11.5px; color:#94a3b8;">
            <div>${w.processed_at ? escapeHtml(w.processed_at.slice(0, 16)) : 'Processed'}</div>
            ${w.admin_notes ? `<div style="color:#cbd5e1; margin-top:2px;">${escapeHtml(w.admin_notes)}</div>` : ''}
          </div>`}
        </td>
      </tr>
    `).join('');
  }
}

window.processWithdrawal = async function(id, action) {
  const notes = prompt(`Enter notes for ${action}:`, action === 'approve' ? 'Transfer sent' : 'Rejected');
  if (notes === null) return;
  const data = await adminApi(`/withdrawals/${id}/process`, {
    method: 'POST',
    body: JSON.stringify({ action, notes })
  });

  if (data.success) {
    alert(data.message);
    loadWithdrawalsTable();
    loadDashboardStats();
  } else {
    alert(data.message || 'Operation failed.');
  }
};

// -------------------------------------------------------------
// 7. PRODUCTS CATALOG
// -------------------------------------------------------------
async function loadProductsTable() {
  const data = await adminApi('/products');
  const tbody = document.getElementById('admin-products-table-body');
  if (data.success) {
    tbody.innerHTML = data.products.map(p => `
      <tr>
        <td><img src="${escapeHtml(p.image_url)}" style="width:48px; height:40px; object-fit:cover; border-radius:4px; background:#334155;"></td>
        <td>
          <strong style="color:#fff;">${escapeHtml(p.name)}</strong>
          <div style="font-size:11px; color:#38bdf8; margin-top:2px;">${escapeHtml(p.category || 'Tech & Electronics')}</div>
        </td>
        <td><strong style="color:#ea580c;">${parseFloat(p.price).toFixed(2)} USDT</strong></td>
        <td>${(parseFloat(p.commission_rate) * 100).toFixed(1)}%</td>
        <td>
          <button class="btn-sm btn-danger-sm" onclick="deleteProduct(${p.id})">Delete</button>
        </td>
      </tr>
    `).join('');
  }
}

document.getElementById('form-add-product').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = document.getElementById('prod-name-in').value;
  const price = document.getElementById('prod-price-in').value;
  const commission_rate = document.getElementById('prod-comm-in').value;
  const category = document.getElementById('prod-cat-in')?.value || 'Tech & Electronics';
  const image_url = document.getElementById('prod-img-in').value;

  const data = await adminApi('/products', {
    method: 'POST',
    body: JSON.stringify({ name, price, commission_rate, image_url, category })
  });

  if (data.success) {
    alert('Product added successfully!');
    e.target.reset();
    loadProductsTable();
  } else {
    alert(data.message || 'Failed to add product.');
  }
});

window.deleteProduct = async function(id) {
  if (confirm('Delete this product from catalog?')) {
    const data = await adminApi(`/products/${id}`, { method: 'DELETE' });
    if (data.success) loadProductsTable();
  }
};

// -------------------------------------------------------------
// 8. ADMIN TEAM & RBAC MANAGEMENT
// -------------------------------------------------------------
async function loadAdminsTable() {
  const data = await adminApi('/admins');
  const tbody = document.getElementById('admin-roster-table-body');
  if (!tbody) return;

  if (data.success) {
    if (!data.admins || data.admins.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:20px; color:#94a3b8;">No admin users found</td></tr>`;
      return;
    }

    tbody.innerHTML = data.admins.map(a => `
      <tr>
        <td>#${a.id}</td>
        <td><strong style="color:#fff;">${a.username}</strong></td>
        <td><span class="badge-role badge-${a.role}">${a.role}</span></td>
        <td style="font-size:12px; color:#94a3b8;">${(a.created_at || '').slice(0, 16)}</td>
        <td>
          ${a.username === 'admin' ? '<span style="font-size:12px; color:#64748b;">Primary Superadmin</span>' : `
            <button class="btn-sm btn-danger-sm" onclick="deleteAdmin(${a.id}, '${a.username}')">Remove</button>
          `}
        </td>
      </tr>
    `).join('');
  }
}

document.getElementById('form-add-admin').addEventListener('submit', async (e) => {
  e.preventDefault();
  const username = document.getElementById('admin-new-username').value.trim();
  const password = document.getElementById('admin-new-password').value;
  const role = document.getElementById('admin-new-role').value;

  const data = await adminApi('/admins', {
    method: 'POST',
    body: JSON.stringify({ username, password, role })
  });

  if (data.success) {
    alert(data.message || 'Admin account created!');
    document.getElementById('admin-new-username').value = '';
    document.getElementById('admin-new-password').value = '';
    loadAdminsTable();
  } else {
    alert(data.message || 'Failed to create admin.');
  }
});

window.deleteAdmin = async function(id, username) {
  if (!confirm(`Revoke admin privileges and delete "${username}"?`)) return;
  const data = await adminApi(`/admins/${id}`, { method: 'DELETE' });
  if (data.success) {
    alert(data.message || 'Admin deleted.');
    loadAdminsTable();
  } else {
    alert(data.message || 'Failed to delete admin.');
  }
};

// -------------------------------------------------------------
// 9. SYSTEM SETTINGS
// -------------------------------------------------------------
async function loadSettingsForm() {
  const data = await adminApi('/settings');
  if (data.success && data.settings) {
    document.getElementById('set-platform-title').value = data.settings.platform_name || '';
    document.getElementById('set-deposit-addr').value = data.settings.trc20_deposit_address || '';
    document.getElementById('set-daily-tasks').value = data.settings.default_daily_tasks || 60;
    document.getElementById('set-min-dep').value = data.settings.min_deposit || 20;
    document.getElementById('set-max-dep').value = data.settings.max_deposit || 100000;
    document.getElementById('set-min-with').value = data.settings.min_withdraw || 30;
    document.getElementById('set-max-with').value = data.settings.max_withdraw || 50000;
    document.getElementById('set-tg-url').value = data.settings.customer_service_url || '';
    document.getElementById('set-admin-path').value = data.settings.admin_secret_path || '/secret-admin-portal-xyz';
  }
}

document.getElementById('form-admin-settings').addEventListener('submit', async (e) => {
  e.preventDefault();
  const settings = {
    platform_name: document.getElementById('set-platform-title').value,
    trc20_deposit_address: document.getElementById('set-deposit-addr').value,
    default_daily_tasks: document.getElementById('set-daily-tasks').value,
    min_deposit: document.getElementById('set-min-dep').value,
    max_deposit: document.getElementById('set-max-dep').value,
    min_withdraw: document.getElementById('set-min-with').value,
    max_withdraw: document.getElementById('set-max-with').value,
    customer_service_url: document.getElementById('set-tg-url').value,
    admin_secret_path: document.getElementById('set-admin-path').value
  };

  const data = await adminApi('/settings', {
    method: 'POST',
    body: JSON.stringify({ settings })
  });

  if (data.success) {
    alert('Settings saved successfully!');
  } else {
    alert(data.message || 'Failed to save settings.');
  }
});

// Reset Center Handlers (Superadmin Only)
function showResetStatus(elId, isSuccess, title, items = []) {
  const el = document.getElementById(elId);
  if (!el) return;
  el.style.display = 'block';
  el.style.background = isSuccess ? 'rgba(16, 185, 129, 0.14)' : 'rgba(239, 68, 68, 0.16)';
  el.style.border = isSuccess ? '1px solid rgba(16, 185, 129, 0.4)' : '1px solid rgba(239, 68, 68, 0.45)';
  el.style.color = isSuccess ? '#6ee7b7' : '#fca5a5';
  const listHtml = Array.isArray(items) && items.length > 0
    ? `<ul style="margin: 6px 0 0 18px; padding: 0;">${items.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`
    : '';
  el.innerHTML = `<strong>${escapeHtml(title)}</strong>${listHtml}`;
}

function getSelectedResetAreas() {
  return Array.from(document.querySelectorAll('.reset-area-checkbox:checked')).map(cb => cb.value);
}

function setResetAreaCheckboxes(areaNames) {
  const targetSet = new Set(areaNames);
  document.querySelectorAll('.reset-area-checkbox').forEach(cb => {
    cb.checked = targetSet.has(cb.value);
  });
}

document.getElementById('btn-reset-select-ops')?.addEventListener('click', () => {
  setResetAreaCheckboxes(['orders', 'user_counters', 'recharges', 'withdrawals', 'lucky_orders', 'vip_requests', 'invite_codes']);
});

document.getElementById('btn-reset-select-defaults')?.addEventListener('click', () => {
  setResetAreaCheckboxes(['products', 'settings']);
});

document.getElementById('btn-reset-clear-selection')?.addEventListener('click', () => {
  setResetAreaCheckboxes([]);
});

let pendingResetAction = null;

function openResetConfirmModal(title, htmlBody, onConfirm) {
  const titleEl = document.getElementById('confirm-reset-title');
  const bodyEl = document.getElementById('confirm-reset-body');
  if (titleEl) titleEl.textContent = title;
  if (bodyEl) bodyEl.innerHTML = htmlBody;
  pendingResetAction = onConfirm;
  document.getElementById('modal-confirm-reset')?.classList.add('active');
}

document.getElementById('btn-execute-confirmed-reset')?.addEventListener('click', async () => {
  const fn = pendingResetAction;
  pendingResetAction = null;
  closeModal('modal-confirm-reset');
  if (typeof fn === 'function') {
    await fn();
  }
});

document.getElementById('btn-reset-selective')?.addEventListener('click', () => {
  const areas = getSelectedResetAreas();
  const password = document.getElementById('reset-selective-password')?.value || '';
  if (areas.length === 0) {
    showResetStatus('reset-selective-status', false, 'Select at least one area to reset.');
    return;
  }
  if (!password) {
    showResetStatus('reset-selective-status', false, 'Enter your superadmin password to confirm.');
    return;
  }

  const areaLabels = Array.from(document.querySelectorAll('.reset-area-checkbox:checked'))
    .map(cb => cb.parentElement?.querySelector('strong')?.textContent || cb.value);

  openResetConfirmModal(
    'Confirm Selective Area Reset',
    `<p style="margin:0 0 8px 0;">You are about to reset <strong>${areas.length}</strong> selected area(s). This action cannot be undone:</p>
     <ul style="margin:0 0 10px 18px; padding:0; color:#fcd34d;">${areaLabels.map(lbl => `<li>${escapeHtml(lbl)}</li>`).join('')}</ul>`,
    async () => {
      const btn = document.getElementById('btn-reset-selective');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Resetting Selected Areas...';
      }
      const data = await adminApi('/reset', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'selective',
          areas,
          confirm_password: password
        })
      });
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Reset Selected Areas';
      }
      if (data.success) {
        document.getElementById('reset-selective-password').value = '';
        setResetAreaCheckboxes([]);
        showResetStatus('reset-selective-status', true, data.message || 'Selective reset completed.', data.reset_summary || []);
        loadSettingsForm();
        loadDashboardStats();
      } else {
        showResetStatus('reset-selective-status', false, data.message || 'Selective reset failed.');
      }
    }
  );
});

document.getElementById('btn-reset-full')?.addEventListener('click', () => {
  const phrase = (document.getElementById('reset-full-phrase')?.value || '').trim();
  const password = document.getElementById('reset-full-password')?.value || '';
  const resetSubadmins = Boolean(document.getElementById('reset-full-subadmins')?.checked);

  if (phrase.toUpperCase() !== 'RESET') {
    showResetStatus('reset-full-status', false, 'Please type RESET in the confirmation box.');
    return;
  }
  if (!password) {
    showResetStatus('reset-full-status', false, 'Enter your superadmin password to authorize full factory reset.');
    return;
  }

  openResetConfirmModal(
    'Confirm Master Full Site & Database Reset',
    `<p style="margin:0 0 8px 0; color:#fca5a5;"><strong>Warning:</strong> This will wipe all client users, orders, deposits, withdrawals, lucky orders, VIP upgrade requests, promo codes, and uploaded receipts, and restore original default products and settings.</p>
     <p style="margin:0; font-size:12px; color:#cbd5e1;">${resetSubadmins ? 'Created sub-admin/agent accounts will also be removed.' : 'Existing sub-admin/agent accounts will be kept.'} Your primary superadmin login stays active.</p>`,
    async () => {
      const btn = document.getElementById('btn-reset-full');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Resetting Entire Site...';
      }
      const data = await adminApi('/reset', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'full',
          confirm_phrase: phrase,
          confirm_password: password,
          reset_subadmins: resetSubadmins
        })
      });
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Master Reset Entire Site to Original Form';
      }
      if (data.success) {
        document.getElementById('reset-full-phrase').value = '';
        document.getElementById('reset-full-password').value = '';
        document.getElementById('reset-full-subadmins').checked = false;
        showResetStatus('reset-full-status', true, data.message || 'Full site reset completed.', data.reset_summary || []);
        loadSettingsForm();
        loadDashboardStats();
      } else {
        showResetStatus('reset-full-status', false, data.message || 'Master full reset failed.');
      }
    }
  );
});

// Initialization
if (adminState.token) {
  showAdminDashboard();
} else {
  showAdminLogin();
}

// -------------------------------------------------------------
// USER TASKS & AGENT ASSIGNMENT RBAC CONTROLS
// -------------------------------------------------------------
window.viewUserTasks = async function(userId, username) {
  const titleSpan = document.getElementById('tasks-modal-username');
  if (titleSpan) titleSpan.textContent = username;
  const tbody = document.getElementById('user-tasks-table-body');
  if (tbody) tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:16px; color:#94a3b8;">Loading task history...</td></tr>`;
  document.getElementById('modal-user-tasks')?.classList.add('active');

  const res = await adminApi(`/users/${userId}/orders`);
  if (res.success) {
    if (!res.orders || res.orders.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:20px; color:#94a3b8;">No tasks or orders recorded yet for this client.</td></tr>`;
      return;
    }
    tbody.innerHTML = res.orders.map(o => `
      <tr>
        <td><code style="color:#38bdf8; font-weight:600;">${o.order_no}</code></td>
        <td>
          <div style="font-weight:600; color:#fff;">${o.product_name}</div>
          ${o.is_lucky_order ? '<span style="font-size:10px; color:#f59e0b; font-weight:700;">★ Lucky Order</span>' : ''}
        </td>
        <td><strong style="color:#ea580c;">${parseFloat(o.amount).toFixed(2)} USDT</strong></td>
        <td><strong style="color:#10b981;">+${parseFloat(o.commission).toFixed(2)} USDT</strong></td>
        <td>
          <span class="badge-status ${o.status === 'completed' ? 'badge-completed' : (o.status === 'pending' ? 'badge-pending' : 'badge-suspended')}">
            ${o.status}
          </span>
        </td>
        <td style="color:#94a3b8; font-size:11px;">${o.created_at}</td>
      </tr>
    `).join('');
  } else {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:20px; color:#ef4444;">${res.message || 'Failed to load task history.'}</td></tr>`;
  }
};

let targetAssignUserId = null;
window.openAssignAgentModal = async function(userId, username, currentAgent) {
  targetAssignUserId = userId;
  const userLabel = document.getElementById('assign-modal-username');
  if (userLabel) userLabel.textContent = `${username} (Current: ${currentAgent || 'None'})`;
  
  const select = document.getElementById('assign-modal-agent-select');
  if (select) {
    select.innerHTML = '<option value="">Loading agents...</option>';
    const res = await adminApi('/agents-list');
    if (res.success && res.agents) {
      select.innerHTML = '<option value="">-- Select Agent --</option>' + res.agents.map(a => `
        <option value="${a.id}" ${currentAgent && a.username.toLowerCase() === currentAgent.toLowerCase() ? 'selected' : ''}>
          ${a.username} (${a.role})
        </option>
      `).join('');
    } else {
      select.innerHTML = '<option value="">No agents found</option>';
    }
  }
  document.getElementById('modal-assign-agent')?.classList.add('active');
};

document.getElementById('btn-confirm-assign-agent')?.addEventListener('click', async () => {
  if (!targetAssignUserId) return;
  const select = document.getElementById('assign-modal-agent-select');
  const agentId = select ? select.value : '';
  if (!agentId) {
    alert('Please select an agent.');
    return;
  }
  const res = await adminApi(`/users/${targetAssignUserId}/assign-agent`, {
    method: 'POST',
    body: JSON.stringify({ agent_id: agentId })
  });
  if (res.success) {
    alert(res.message);
    closeModal('modal-assign-agent');
    loadUsersTable();
  } else {
    alert(res.message || 'Failed to assign agent.');
  }
});
