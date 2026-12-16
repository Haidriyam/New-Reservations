const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const QRCode = require('qrcode');

const { db, DEFAULT_SYSTEM_SETTINGS, seedDefaultSettings, seedDefaultProducts } = require('./database');
const { authMiddleware, JWT_SECRET } = require('./middleware/auth');
const { adminAuthMiddleware, requireRole, ADMIN_JWT_SECRET } = require('./middleware/adminAuth');

const app = express();
const PORT = process.env.PORT || 3000;
app.set('trust proxy', true);

// Production security & VPN/proxy compatibility headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('X-LiteSpeed-Cache-Control', 'no-cache');
  next();
});

// Setup upload directory
const uploadDir = path.join(__dirname, 'public', 'uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const ALLOWED_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const rawExt = path.extname(file.originalname || '').toLowerCase();
    const ext = ALLOWED_IMAGE_EXTS.has(rawExt) ? rawExt : '.jpg';
    cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const mimeOk = /^image\/(png|jpe?g|webp|gif)$/i.test(file.mimetype || '');
    const extOk = ALLOWED_IMAGE_EXTS.has(path.extname(file.originalname || '').toLowerCase());
    if (!mimeOk || !extOk) {
      return cb(new Error('Only PNG, JPG, WEBP, or GIF receipt images are allowed.'));
    }
    cb(null, true);
  }
});

app.use(cors({
  origin: true,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Auth-Token', 'X-Requested-With', 'Accept', 'Origin', 'Cache-Control', 'Pragma']
}));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// Serve static assets
app.use(express.static(path.join(__dirname, 'public')));

function runTransaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const res = fn();
    db.exec('COMMIT');
    return res;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (_) {}
    throw err;
  }
}

// Helper functions
function getSetting(key, defaultValue = '') {
  const row = db.prepare('SELECT value FROM system_settings WHERE key = ?').get(key);
  return row ? row.value : defaultValue;
}

function getVipTierConfig(level) {
  const lvl = Math.max(1, parseInt(level || 1, 10) || 1);
  if (lvl === 1) {
    return {
      level: 1,
      name: 'VIP 1',
      daily_tasks: parseInt(getSetting('default_daily_tasks', '60'), 10),
      commission_rate: parseFloat(getSetting('default_commission_rate', '0.006')),
      max_profit: parseFloat(getSetting('default_max_profit', '10.00'))
    };
  }
  if (lvl === 2) {
    return {
      level: 2,
      name: 'VIP 2',
      daily_tasks: parseInt(getSetting('vip2_daily_tasks', '70'), 10),
      commission_rate: parseFloat(getSetting('vip2_commission_rate', '0.008')),
      max_profit: parseFloat(getSetting('vip2_max_profit', '20.00'))
    };
  }
  if (lvl === 3) {
    return {
      level: 3,
      name: 'VIP 3',
      daily_tasks: parseInt(getSetting('vip3_daily_tasks', '80'), 10),
      commission_rate: parseFloat(getSetting('vip3_commission_rate', '0.010')),
      max_profit: parseFloat(getSetting('vip3_max_profit', '35.00'))
    };
  }
  if (lvl === 4) {
    return {
      level: 4,
      name: 'VIP 4',
      daily_tasks: parseInt(getSetting('vip4_daily_tasks', '90'), 10),
      commission_rate: parseFloat(getSetting('vip4_commission_rate', '0.012')),
      max_profit: parseFloat(getSetting('vip4_max_profit', '60.00'))
    };
  }
  if (lvl === 5) {
    return {
      level: 5,
      name: 'VIP 5',
      daily_tasks: parseInt(getSetting('vip5_daily_tasks', '100'), 10),
      commission_rate: parseFloat(getSetting('vip5_commission_rate', '0.015')),
      max_profit: parseFloat(getSetting('vip5_max_profit', '100.00'))
    };
  }
  // VIP 6 and onwards scale progressively unless overridden in system_settings
  const extra = lvl - 5;
  return {
    level: lvl,
    name: `VIP ${lvl}`,
    daily_tasks: parseInt(getSetting(`vip${lvl}_daily_tasks`, String(100 + extra * 10)), 10),
    commission_rate: parseFloat(getSetting(`vip${lvl}_commission_rate`, String(+(0.015 + extra * 0.003).toFixed(4)))),
    max_profit: parseFloat(getSetting(`vip${lvl}_max_profit`, String(+(100 + extra * 50).toFixed(2))))
  };
}

function getVipUpgradeCriteria(targetVip) {
  const lvl = Math.max(2, parseInt(targetVip || 2, 10) || 2);
  const requireApproval = getSetting('vip2_require_approval', '1') !== '0';
  if (lvl === 2) {
    return {
      min_balance: parseFloat(getSetting('vip2_min_balance', '500')),
      min_orders: parseInt(getSetting('vip2_min_orders', '60'), 10),
      min_referrals: parseInt(getSetting('vip2_min_referrals', '2'), 10),
      require_approval: requireApproval
    };
  }
  const defaultsByTier = {
    3: { bal: 1500, ord: 140, ref: 5 },
    4: { bal: 3000, ord: 230, ref: 10 },
    5: { bal: 5000, ord: 330, ref: 15 }
  };
  const extra = Math.max(0, lvl - 5);
  const def = defaultsByTier[lvl] || {
    bal: 5000 + extra * 3000,
    ord: 330 + extra * 100,
    ref: 15 + extra * 5
  };
  return {
    min_balance: parseFloat(getSetting(`vip${lvl}_min_balance`, String(def.bal))),
    min_orders: parseInt(getSetting(`vip${lvl}_min_orders`, String(def.ord)), 10),
    min_referrals: parseInt(getSetting(`vip${lvl}_min_referrals`, String(def.ref)), 10),
    require_approval: requireApproval
  };
}

function evaluateVipEligibility(user, targetVip = 2) {
  const criteria = getVipUpgradeCriteria(targetVip);
  const completedOrders = db.prepare("SELECT COUNT(*) as c FROM orders WHERE user_id = ? AND status = 'completed'").get(user.id).c;
  const referrals = db.prepare("SELECT COUNT(*) as c FROM users WHERE invited_by = ? AND status = 'active'").get(user.invite_code).c;
  const balance = parseFloat(user.balance || 0);

  const balanceMet = balance >= criteria.min_balance;
  const ordersMet = completedOrders >= criteria.min_orders;
  const referralsMet = referrals >= criteria.min_referrals;

  return {
    target_vip: targetVip,
    criteria,
    progress: { balance: +balance.toFixed(2), completed_orders: completedOrders, referrals, balance_met: balanceMet, orders_met: ordersMet, referrals_met: referralsMet },
    eligible: balanceMet && ordersMet && referralsMet
  };
}

function canAdminAccessUser(admin, targetUser) {
  if (!admin || !targetUser) return false;
  if (admin.role === 'superadmin' || admin.role === 'finance') return true;
  const uname = (admin.username || '').toLowerCase();
  if (targetUser.assigned_admin_id || targetUser.assigned_admin_username) {
    if (targetUser.assigned_admin_id && Number(targetUser.assigned_admin_id) === Number(admin.id)) return true;
    if (targetUser.assigned_admin_username && targetUser.assigned_admin_username.toLowerCase() === uname) return true;
    return false;
  }
  if (targetUser.created_by_admin && targetUser.created_by_admin.toLowerCase() === uname) return true;
  if (targetUser.invited_by && targetUser.invited_by.toLowerCase() === uname) return true;
  return false;
}

function generateInviteCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

// -------------------------------------------------------------
// HEALTH CHECK & PUBLIC SYSTEM CONFIG
// -------------------------------------------------------------
app.get('/api/health', (req, res) => {
  try {
    db.prepare('SELECT 1').get();
    res.json({ success: true, status: 'ok', timestamp: new Date().toISOString() });
  } catch (err) {
    res.status(503).json({ success: false, status: 'error' });
  }
});

app.get('/api/system/public-config', (req, res) => {
  res.json({
    success: true,
    site_url: process.env.SITE_URL || 'https://ali-express.live',
    platform_name: getSetting('platform_name', 'Review Robot - xinmingzhi'),
    trc20_deposit_address: getSetting('trc20_deposit_address', 'TReaAUXRkicHL95Sangr5Bus3Fje7iq48s'),
    min_deposit: parseFloat(getSetting('min_deposit', '20')),
    max_deposit: parseFloat(getSetting('max_deposit', '100000')),
    min_withdraw: parseFloat(getSetting('min_withdraw', '30')),
    max_withdraw: parseFloat(getSetting('max_withdraw', '50000')),
    default_commission_rate: parseFloat(getSetting('default_commission_rate', '0.006')),
    default_daily_tasks: parseInt(getSetting('default_daily_tasks', '60'), 10),
    customer_service_url: getSetting('customer_service_url', 'https://t.me/review_robot_support'),
    customer_service_whatsapp: getSetting('customer_service_whatsapp', '+1 (555) 789-2026'),
    announcement: getSetting('announcement', 'Welcome to Review Robot platform! Complete daily product reviews to earn high USDT commissions.')
  });
});

// -------------------------------------------------------------
// AUTHENTICATION ROUTES (Register & Login)
// -------------------------------------------------------------
app.post('/api/auth/register', (req, res) => {
  try {
    const username = (req.body.username || '').trim();
    const password = req.body.password || '';
    const invite_code = req.body.invite_code;
    const withdrawal_pin = req.body.withdrawal_pin;

    if (!username || !password) {
      return res.status(400).json({ success: false, message: 'Username and password are required.' });
    }

    if (username.length < 3 || username.length > 20) {
      return res.status(400).json({ success: false, message: 'Username must be between 3 and 20 characters.' });
    }

    if (password.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters.' });
    }

    if (!invite_code || !invite_code.trim()) {
      return res.status(400).json({ success: false, message: 'Invitation code is required to register.' });
    }

    const pin = (withdrawal_pin || '').trim();
    if (!/^\d{6}$/.test(pin)) {
      return res.status(400).json({ success: false, message: 'Withdrawal security PIN must be exactly 6 digits.' });
    }

    const trimmedCode = invite_code.toUpperCase().trim();
    const salt = bcrypt.genSaltSync(10);
    const passwordHash = bcrypt.hashSync(password, salt);
    const now = new Date().toISOString();

    const regResult = runTransaction(() => {
      const existing = db.prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?)').get(username);
      if (existing) {
        return { errorStatus: 400, message: 'Username already taken. Please choose another.' };
      }

      let validInviterCode = null;
      const defaultSignupBonusRaw = parseFloat(getSetting('default_signup_bonus', '0'));
      let startingBalance = Number.isFinite(defaultSignupBonusRaw) ? defaultSignupBonusRaw : 0.00;
      let startingVip = 1;
      let assignedAdminId = null;
      let assignedAdminUsername = null;
      let createdByAdmin = null;

      const inviter = db.prepare('SELECT id, invite_code, username, invited_by, assigned_admin_id, assigned_admin_username, created_by_admin FROM users WHERE invite_code = ?').get(trimmedCode);
      if (inviter) {
        validInviterCode = inviter.invite_code;
        assignedAdminId = inviter.assigned_admin_id || null;
        assignedAdminUsername = inviter.assigned_admin_username || null;
        createdByAdmin = inviter.created_by_admin || inviter.assigned_admin_username || null;
        if (!assignedAdminId && !assignedAdminUsername && !createdByAdmin && inviter.invited_by) {
          const invAdmin = db.prepare('SELECT id, username FROM admins WHERE LOWER(username) = LOWER(?)').get(inviter.invited_by);
          if (invAdmin) {
            assignedAdminId = invAdmin.id;
            assignedAdminUsername = invAdmin.username;
            createdByAdmin = invAdmin.username;
          }
        }
      } else {
        const adminCode = db.prepare("SELECT * FROM admin_invite_codes WHERE code = ? AND status = 'active'").get(trimmedCode);
        if (!adminCode) {
          return {
            errorStatus: 400,
            message: 'Invalid invitation code. Please check your referral code or enter a valid VIP invite code.'
          };
        }
        if (adminCode.max_uses > 0 && adminCode.used_count >= adminCode.max_uses) {
          return {
            errorStatus: 400,
            message: 'This VIP promo code has reached its maximum usage limit.'
          };
        }
        const creatorUsername = (adminCode.created_by || 'admin').trim();
        const creatorAdmin = db.prepare('SELECT id, username FROM admins WHERE LOWER(username) = LOWER(?)').get(creatorUsername);
        assignedAdminId = creatorAdmin ? creatorAdmin.id : null;
        assignedAdminUsername = creatorAdmin ? creatorAdmin.username : creatorUsername;
        createdByAdmin = assignedAdminUsername;
        validInviterCode = assignedAdminUsername || 'admin';

        const codeBonus = Number(adminCode.bonus_balance);
        startingBalance = Number.isFinite(codeBonus) ? codeBonus : 0.00;
        startingVip = Math.max(1, parseInt(adminCode.vip_level || 1, 10));

        const newUses = adminCode.used_count + 1;
        let newStatus = 'active';
        if (adminCode.max_uses > 0 && newUses >= adminCode.max_uses) {
          newStatus = 'exhausted';
        }
        db.prepare('UPDATE admin_invite_codes SET used_count = ?, status = ? WHERE id = ?').run(newUses, newStatus, adminCode.id);
      }

      let newCode;
      let codeExists = true;
      while (codeExists) {
        newCode = generateInviteCode();
        const check = db.prepare('SELECT id FROM users WHERE invite_code = ?').get(newCode) ||
                      db.prepare('SELECT id FROM admin_invite_codes WHERE code = ?').get(newCode);
        if (!check) codeExists = false;
      }

      const vipCfg = getVipTierConfig(startingVip);
      db.prepare(`
        INSERT INTO users (username, password_hash, withdrawal_pin, invite_code, invited_by, balance, team_commission_unclaimed, completed_tasks, max_daily_tasks, max_profit, cycle_profit, vip_level, assigned_admin_id, assigned_admin_username, created_by_admin, trc20_address, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0.00, ?, ?, ?, ?, ?, ?)
      `).run(username, passwordHash, pin, newCode, validInviterCode, startingBalance, 0.00, 0, vipCfg.daily_tasks, vipCfg.max_profit, startingVip, assignedAdminId, assignedAdminUsername, createdByAdmin, '', now);

      const created = db.prepare('SELECT id, username, invite_code, invited_by, balance, frozen_balance, team_commission_unclaimed, completed_tasks, max_daily_tasks, max_profit, cycle_profit, vip_level, tasks_allowed, bound_partner_id, bound_partner_username, trc20_address, status FROM users WHERE LOWER(username) = LOWER(?)').get(username);
      return { user: created };
    });

    if (regResult.errorStatus) {
      return res.status(regResult.errorStatus).json({ success: false, message: regResult.message });
    }

    const user = regResult.user;
    const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: '7d' });

    res.json({
      success: true,
      message: 'Registration successful!',
      token,
      user
    });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ success: false, message: 'Registration failed due to internal error.' });
  }
});

app.post('/api/auth/login', (req, res) => {
  try {
    const username = (req.body.username || '').trim();
    const password = req.body.password || '';
    if (!username || !password) {
      return res.status(400).json({ success: false, message: 'Username and password required.' });
    }

    const user = db.prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1').get(username);
    if (!user) {
      return res.status(400).json({ success: false, message: 'Invalid username or password.' });
    }

    const valid = bcrypt.compareSync(password, user.password_hash);
    if (!valid) {
      return res.status(400).json({ success: false, message: 'Invalid username or password.' });
    }

    if (user.status === 'suspended') {
      return res.status(403).json({ success: false, message: 'Your account has been frozen. Please contact customer service.' });
    }

    const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: '7d' });

    const safeUser = {
      id: user.id,
      username: user.username,
      invite_code: user.invite_code,
      invited_by: user.invited_by,
      balance: user.balance,
      frozen_balance: user.frozen_balance,
      team_commission_unclaimed: user.team_commission_unclaimed,
      completed_tasks: user.completed_tasks,
      max_daily_tasks: user.max_daily_tasks,
      max_profit: user.max_profit,
      cycle_profit: user.cycle_profit,
      vip_level: user.vip_level,
      tasks_allowed: user.tasks_allowed,
      bound_partner_id: user.bound_partner_id,
      bound_partner_username: user.bound_partner_username,
      trc20_address: user.trc20_address,
      status: user.status
    };

    res.json({
      success: true,
      message: 'Login successful!',
      token,
      user: safeUser
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ success: false, message: 'Login failed due to internal error.' });
  }
});

app.get('/api/user/profile', authMiddleware, (req, res) => {
  const user = db.prepare('SELECT id, username, invite_code, invited_by, balance, frozen_balance, team_commission_unclaimed, completed_tasks, max_daily_tasks, max_profit, cycle_profit, vip_level, tasks_allowed, bound_partner_id, bound_partner_username, trc20_address, status FROM users WHERE id = ?').get(req.user.id);
  res.json({ success: true, user });
});

app.post('/api/user/update-trc20', authMiddleware, (req, res) => {
  const { trc20_address } = req.body;
  if (!trc20_address || trc20_address.trim().length < 20) {
    return res.status(400).json({ success: false, message: 'Please provide a valid TRC-20 USDT address.' });
  }

  db.prepare('UPDATE users SET trc20_address = ? WHERE id = ?').run(trc20_address.trim(), req.user.id);
  res.json({ success: true, message: 'TRC-20 address updated successfully!' });
});

app.post('/api/user/change-password', authMiddleware, (req, res) => {
  const { old_password, new_password, new_pin } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);

  if (new_password) {
    if (String(new_password).length < 6) {
      return res.status(400).json({ success: false, message: 'New password must be at least 6 characters.' });
    }
    if (!old_password || !bcrypt.compareSync(old_password, user.password_hash)) {
      return res.status(400).json({ success: false, message: 'Incorrect current password.' });
    }
    const hash = bcrypt.hashSync(new_password, 10);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, req.user.id);
  }

  if (new_pin) {
    const pin = String(new_pin).trim();
    if (!/^\d{6}$/.test(pin)) {
      return res.status(400).json({ success: false, message: 'Withdrawal PIN must be exactly 6 digits.' });
    }
    db.prepare('UPDATE users SET withdrawal_pin = ? WHERE id = ?').run(pin, req.user.id);
  }

  res.json({ success: true, message: 'Security credentials updated successfully!' });
});

// -------------------------------------------------------------
// PARTNER TEAM BINDING (2-Person Partner Team)
// -------------------------------------------------------------
app.post('/api/user/bind-partner', authMiddleware, (req, res) => {
  try {
    const target = (req.body.partner_username || '').trim();
    if (!target) {
      return res.status(400).json({ success: false, message: 'Please enter a partner username or invite code.' });
    }
    const me = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (me.bound_partner_id) {
      return res.status(400).json({ success: false, message: 'You already have a bound partner.' });
    }
    const partner = db.prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?) OR UPPER(invite_code) = UPPER(?) LIMIT 1').get(target, target);
    if (!partner) {
      return res.status(404).json({ success: false, message: `Partner "${target}" not found.` });
    }
    if (partner.id === me.id) {
      return res.status(400).json({ success: false, message: 'You cannot bind your own account as partner.' });
    }
    if (partner.bound_partner_id) {
      return res.status(400).json({ success: false, message: `User "${partner.username}" is already bound to another partner.` });
    }
    const now = new Date().toISOString();
    db.prepare('UPDATE users SET bound_partner_id = ?, bound_partner_username = ?, partner_bound_at = ? WHERE id = ?').run(partner.id, partner.username, now, me.id);
    db.prepare('UPDATE users SET bound_partner_id = ?, bound_partner_username = ?, partner_bound_at = ? WHERE id = ?').run(me.id, me.username, now, partner.id);
    res.json({ success: true, message: `Successfully linked 2-person partner team with ${partner.username}!`, partner_username: partner.username });
  } catch (err) {
    console.error('Bind partner error:', err);
    res.status(500).json({ success: false, message: 'Failed to bind partner account.' });
  }
});

app.post('/api/user/unbind-partner', authMiddleware, (req, res) => {
  try {
    const me = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!me.bound_partner_id) {
      return res.status(400).json({ success: false, message: 'No partner currently bound.' });
    }
    if (me.partner_bound_at) {
      const elapsedSec = Math.floor((Date.now() - new Date(me.partner_bound_at).getTime()) / 1000);
      if (elapsedSec > 86400) {
        return res.status(403).json({ success: false, message: 'Partner link is locked (24-hour unlink window has expired). Contact administrator.' });
      }
    }
    db.prepare('UPDATE users SET bound_partner_id = NULL, bound_partner_username = NULL, partner_bound_at = NULL WHERE id = ?').run(me.bound_partner_id);
    db.prepare('UPDATE users SET bound_partner_id = NULL, bound_partner_username = NULL, partner_bound_at = NULL WHERE id = ?').run(me.id);
    res.json({ success: true, message: 'Partner team unlinked successfully.' });
  } catch (err) {
    console.error('Unbind partner error:', err);
    res.status(500).json({ success: false, message: 'Failed to unbind partner.' });
  }
});

// -------------------------------------------------------------
// VIP TIER STATUS & MULTI-TIER UPGRADE REQUESTS (VIP 2, 3, 4, 5+)
// -------------------------------------------------------------
app.get('/api/vip/status', authMiddleware, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  const currVip = Math.max(1, parseInt(user.vip_level || 1, 10));
  const nextVip = currVip + 1;
  const evalRes = evaluateVipEligibility(user, nextVip);
  const requests = db.prepare('SELECT * FROM vip_upgrade_requests WHERE user_id = ? ORDER BY id DESC LIMIT 20').all(user.id);
  const pendingReq = requests.find(r => r.status === 'pending') || null;
  const currentTier = getVipTierConfig(currVip);
  const nextTier = getVipTierConfig(nextVip);
  res.json({
    success: true,
    current_vip: currVip,
    next_vip: nextVip,
    current_tier: currentTier,
    next_tier: nextTier,
    vip2_tier: nextTier,
    criteria: evalRes.criteria,
    progress: evalRes.progress,
    eligible: evalRes.eligible,
    pending_request: pendingReq,
    requests
  });
});

app.post('/api/vip/request-upgrade', authMiddleware, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  const currVip = Math.max(1, parseInt(user.vip_level || 1, 10));
  const targetVip = currVip + 1;
  const existingPend = db.prepare("SELECT id FROM vip_upgrade_requests WHERE user_id = ? AND status = 'pending' LIMIT 1").get(user.id);
  if (existingPend) {
    return res.status(400).json({ success: false, message: 'You already have a pending VIP upgrade request awaiting admin review.' });
  }
  const evalRes = evaluateVipEligibility(user, targetVip);
  if (!evalRes.eligible) {
    return res.status(400).json({ success: false, code: 'CRITERIA_NOT_MET', message: `VIP ${targetVip} criteria not yet met.` });
  }
  const now = new Date().toISOString();
  const p = evalRes.progress;
  if (!evalRes.criteria.require_approval) {
    const nextCfg = getVipTierConfig(targetVip);
    db.prepare("INSERT INTO vip_upgrade_requests (user_id, current_vip, requested_vip, user_balance, user_completed_orders, user_referrals, status, admin_notes, reviewed_by, created_at, processed_at) VALUES (?, ?, ?, ?, ?, ?, 'approved', ?, 'system', ?, ?)").run(user.id, currVip, targetVip, p.balance, p.completed_orders, p.referrals, `Auto-approved upon meeting VIP ${targetVip} criteria`, now, now);
    db.prepare('UPDATE users SET vip_level = ?, max_daily_tasks = ?, max_profit = ? WHERE id = ?').run(targetVip, nextCfg.daily_tasks, nextCfg.max_profit, user.id);
    return res.json({ success: true, auto_approved: true, message: `Congratulations! Your account has been upgraded to VIP ${targetVip}.` });
  }
  db.prepare("INSERT INTO vip_upgrade_requests (user_id, current_vip, requested_vip, user_balance, user_completed_orders, user_referrals, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)").run(user.id, currVip, targetVip, p.balance, p.completed_orders, p.referrals, now);
  res.json({ success: true, auto_approved: false, message: `VIP ${targetVip} upgrade request submitted! Awaiting administrator verification and approval.` });
});

// -------------------------------------------------------------
// TRADE & ORDER MATCHING ENGINE (Full VIP 1..N Commission Scaling)
// -------------------------------------------------------------
app.get(['/api/trade/status', '/api/trade/profit-breakdown'], authMiddleware, (req, res) => {
  const user = db.prepare('SELECT id, balance, frozen_balance, completed_tasks, max_daily_tasks, max_profit, cycle_profit, vip_level FROM users WHERE id = ?').get(req.user.id);
  const vipLvl = Math.max(1, parseInt(user.vip_level || 1, 10));
  const tierCfg = getVipTierConfig(vipLvl);
  const effectiveMaxProfit = (user.max_profit !== null && user.max_profit !== undefined && parseFloat(user.max_profit) > 0) ? parseFloat(user.max_profit) : tierCfg.max_profit;
  const effectiveDailyTasks = (user.max_daily_tasks && user.max_daily_tasks > 0) ? user.max_daily_tasks : tierCfg.daily_tasks;

  // Check if user has an unfinished / unprepared order
  const pendingOrder = db.prepare('SELECT * FROM orders WHERE user_id = ? AND status = ? ORDER BY id DESC LIMIT 1').get(user.id, 'unprepared');

  const stats = db.prepare(`
    SELECT
      COUNT(*) as total_orders,
      COALESCE(SUM(commission), 0) as total_comm,
      COALESCE(SUM(CASE WHEN is_lucky_order = 0 AND product_name NOT LIKE '%Team%' THEN commission ELSE 0 END), 0) as matching_comm,
      COALESCE(COUNT(CASE WHEN is_lucky_order = 0 AND product_name NOT LIKE '%Team%' THEN 1 END), 0) as matching_count,
      COALESCE(SUM(CASE WHEN is_lucky_order = 1 THEN commission ELSE 0 END), 0) as lucky_comm,
      COALESCE(COUNT(CASE WHEN is_lucky_order = 1 THEN 1 END), 0) as lucky_count,
      COALESCE(SUM(CASE WHEN product_name LIKE '%Team%' THEN commission ELSE 0 END), 0) as team_comm
    FROM orders
    WHERE user_id = ? AND status = 'completed'
  `).get(user.id) || {};

  const totalComm = parseFloat(stats.total_comm || 0);
  const cycleProfit = parseFloat(user.cycle_profit || 0);
  let matchingComm = parseFloat(stats.matching_comm || 0);
  const luckyComm = parseFloat(stats.lucky_comm || 0);
  const teamComm = parseFloat(stats.team_comm || 0);
  const todayBenefits = Math.max(cycleProfit, totalComm);
  if (cycleProfit > totalComm && totalComm === 0) {
    matchingComm = cycleProfit;
  }

  const recentOrders = db.prepare(`
    SELECT id, order_no, product_name, amount, commission, is_lucky_order, created_at
    FROM orders
    WHERE user_id = ? AND status = 'completed'
    ORDER BY id DESC LIMIT 15
  `).all(user.id);

  res.json({
    success: true,
    balance: parseFloat(user.balance || 0),
    frozen_balance: parseFloat(user.frozen_balance || 0),
    completed_tasks: user.completed_tasks || 0,
    total_task: effectiveDailyTasks,
    max_profit: effectiveMaxProfit,
    cycle_profit: cycleProfit,
    today_benefits: +todayBenefits.toFixed(2),
    matching_profit: +matchingComm.toFixed(2),
    matching_count: stats.matching_count || user.completed_tasks || 0,
    lucky_profit: +luckyComm.toFixed(2),
    lucky_count: stats.lucky_count || 0,
    team_profit: +teamComm.toFixed(2),
    vip_level: vipLvl,
    vip_commission_rate: tierCfg.commission_rate,
    expected_rate: `${(tierCfg.commission_rate * 100).toFixed(2)}%`,
    recent_profits: recentOrders,
    has_unprepared_order: !!pendingOrder,
    unprepared_order: pendingOrder || null
  });
});

app.post('/api/trade/start-matching', authMiddleware, (req, res) => {
  try {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    const vipLvl = Math.max(1, parseInt(user.vip_level || 1, 10));
    const tierCfg = getVipTierConfig(vipLvl);
    const effectiveDailyTasks = (user.max_daily_tasks && user.max_daily_tasks > 0) ? user.max_daily_tasks : tierCfg.daily_tasks;

    // 0. Check if tasks are allowed by administrator
    if (user.tasks_allowed === 0) {
      return res.json({
        success: false,
        code: 'TASKS_NOT_ALLOWED',
        message: 'Task matching is currently paused for your account. Please contact customer support or await administrator approval to start tasks.'
      });
    }

    // 1. Check for unfinished unprepared order
    const pendingOrder = db.prepare('SELECT * FROM orders WHERE user_id = ? AND status = ? ORDER BY id DESC LIMIT 1').get(user.id, 'unprepared');
    if (pendingOrder) {
      return res.json({
        success: false,
        code: 'UNFINISHED_ORDER',
        message: 'You still have unfinished orders, whether to jump to the unprepared order page',
        order: pendingOrder
      });
    }

    // 2. Check if daily tasks quota reached
    if (user.completed_tasks >= effectiveDailyTasks) {
      return res.status(400).json({
        success: false,
        code: 'QUOTA_REACHED',
        message: `Today's task quota (${effectiveDailyTasks}/${effectiveDailyTasks}) has been reached. Please come back tomorrow!`
      });
    }

    // 3. Check for configured Lucky Order trigger
    const nextTaskNumber = user.completed_tasks + 1;
    const trigger = db.prepare(`
      SELECT * FROM lucky_order_triggers 
      WHERE user_id = ? AND is_active = 1 
      AND (trigger_type = 'next' OR (trigger_type = 'task_number' AND target_task_number <= ?))
      ORDER BY id ASC LIMIT 1
    `).get(user.id, nextTaskNumber);

    const nowFormatted = new Date().toISOString().replace('T', ' ').slice(0, 19);

    if (trigger) {
      const userBal = parseFloat(user.balance || 0);
      const minusAmt = parseFloat(trigger.minus_amount || 0);
      let orderAmount = parseFloat(trigger.amount || 0);
      if (minusAmt > 0 && orderAmount <= 0) {
        orderAmount = Math.max(10.0, +(userBal + minusAmt).toFixed(2));
      }
      const expectedReturn = parseFloat(trigger.expected_return || 0);
      const diff = Math.max(0, +(orderAmount - userBal).toFixed(2));

      if (diff > 0) {
        db.prepare('UPDATE lucky_order_triggers SET is_active = 0 WHERE id = ?').run(trigger.id);
        const orderNo = 'LK' + Date.now() + Math.floor(Math.random() * 899 + 100);
        db.prepare(`
          INSERT INTO orders (order_no, user_id, product_id, product_name, product_image, amount, commission, status, is_lucky_order, difference_amount, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        `).run(
          orderNo,
          user.id,
          0,
          trigger.product_name || 'VIP Combination Smart Order Bundle',
          trigger.product_image || 'https://images.unsplash.com/photo-1558002038-1055907df827?w=300&auto=format&fit=crop&q=80',
          orderAmount,
          expectedReturn,
          'unprepared',
          diff,
          nowFormatted
        );

        const createdOrder = db.prepare('SELECT * FROM orders WHERE order_no = ?').get(orderNo);
        return res.json({
          success: true,
          is_lucky_order: true,
          insufficient_balance: true,
          difference: diff.toFixed(2),
          order: {
            id: createdOrder.id,
            trigger_id: trigger.id,
            order_no: createdOrder.order_no,
            product_name: createdOrder.product_name,
            product_image: createdOrder.product_image,
            amount: orderAmount.toFixed(2),
            expected_return: expectedReturn.toFixed(2),
            transaction_hour: nowFormatted
          }
        });
      }

      // User has enough balance: deliver ready-to-submit lucky order
      return res.json({
        success: true,
        is_lucky_order: true,
        insufficient_balance: false,
        product: {
          id: 999900 + trigger.id,
          trigger_id: trigger.id,
          name: trigger.product_name || 'VIP Combination Smart Order Bundle',
          price: orderAmount.toFixed(2),
          expected_return: expectedReturn.toFixed(2),
          image_url: trigger.product_image || 'https://images.unsplash.com/photo-1558002038-1055907df827?w=300&auto=format&fit=crop&q=80',
          transaction_hour: nowFormatted
        }
      });
    }

    // 4. Normal Order Matching (Commission scales with VIP tier max_profit & vip_commission_rate)
    const products = db.prepare('SELECT * FROM products ORDER BY RANDOM() LIMIT 1').all();
    let product = products[0];

    if (!product) {
      product = {
        id: 1,
        name: 'AutoCAD Electrical for Electrical and Automation Engineers',
        price: 199.99,
        commission_rate: tierCfg.commission_rate,
        image_url: 'https://images.unsplash.com/photo-1581092160607-ee22621dd758?w=300&auto=format&fit=crop&q=80'
      };
    }

    const maxProfit = (user.max_profit !== null && user.max_profit !== undefined && parseFloat(user.max_profit) > 0)
      ? parseFloat(user.max_profit)
      : tierCfg.max_profit;
    const cycleProfit = parseFloat(user.cycle_profit || 0);
    const remProfit = Math.max(0, +(maxProfit - cycleProfit).toFixed(2));
    const remTasks = Math.max(1, effectiveDailyTasks - (user.completed_tasks || 0));

    let expectedReturn = 0;
    if (remProfit <= 0) {
      // Fallback to VIP commission rate if user has custom tasks beyond cycle cap or rate-based mode
      expectedReturn = +(product.price * tierCfg.commission_rate).toFixed(2);
    } else if (remTasks === 1) {
      expectedReturn = remProfit;
    } else {
      const targetComm = remProfit / remTasks;
      const variance = ((Math.random() * 0.2) - 0.1) * targetComm;
      expectedReturn = +Math.max(0.05, Math.min(remProfit, targetComm + variance)).toFixed(2);
    }

    return res.json({
      success: true,
      is_lucky_order: false,
      vip_level: vipLvl,
      vip_commission_rate: tierCfg.commission_rate,
      product: {
        id: product.id,
        name: product.name,
        price: product.price.toFixed(2),
        expected_return: expectedReturn.toFixed(2),
        image_url: product.image_url,
        transaction_hour: nowFormatted
      }
    });

  } catch (err) {
    console.error('Matching error:', err);
    res.status(500).json({ success: false, message: 'Matching failed. Please try again.' });
  }
});

app.post('/api/trade/submit-order', authMiddleware, (req, res) => {
  try {
    const { product_id, product_name, product_image, amount, expected_return, trigger_id } = req.body;
    const nowFormatted = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const orderNo = 'ORD' + Date.now() + Math.floor(Math.random() * 899 + 100);

    const outcome = runTransaction(() => {
      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
      if (!user) return { errorStatus: 401, message: 'User not found.' };
      if (user.tasks_allowed === 0) {
        return { errorStatus: 403, message: 'Task matching is currently paused for your account.' };
      }

      const pendingOrder = db.prepare('SELECT id FROM orders WHERE user_id = ? AND status = ? LIMIT 1').get(user.id, 'unprepared');
      if (pendingOrder) {
        return { errorStatus: 400, message: 'You still have unfinished orders.' };
      }

      const vipLvl = Math.max(1, parseInt(user.vip_level || 1, 10));
      const tierCfg = getVipTierConfig(vipLvl);
      const effectiveDailyTasks = (user.max_daily_tasks && user.max_daily_tasks > 0) ? user.max_daily_tasks : tierCfg.daily_tasks;

      if (user.completed_tasks >= effectiveDailyTasks) {
        return { errorStatus: 400, message: 'Daily tasks already finished.' };
      }

      const trigId = parseInt(trigger_id || 0, 10);
      let orderAmt = Math.max(0, parseFloat(amount) || 0);
      let commissionVal = parseFloat(expected_return);
      let finalProductName = String(product_name || 'Product Review Task').slice(0, 200);
      let finalProductImg = String(product_image || '').slice(0, 500);

      if (trigId > 0) {
        const trigger = db.prepare('SELECT * FROM lucky_order_triggers WHERE id = ? AND user_id = ? AND is_active = 1').get(trigId, user.id);
        if (!trigger) {
          return { errorStatus: 400, message: 'Lucky order trigger is no longer active.' };
        }
        const userBal = parseFloat(user.balance || 0);
        const minusAmt = parseFloat(trigger.minus_amount || 0);
        orderAmt = parseFloat(trigger.amount || 0);
        if (minusAmt > 0 && orderAmt <= 0) {
          orderAmt = Math.max(10.0, +(userBal + minusAmt).toFixed(2));
        }
        if (userBal < orderAmt) {
          return { errorStatus: 400, message: 'Insufficient balance for this lucky order.' };
        }
        commissionVal = Math.max(0.01, parseFloat(trigger.expected_return || 0));
        finalProductName = trigger.product_name || finalProductName;
        finalProductImg = trigger.product_image || finalProductImg;
        db.prepare('UPDATE lucky_order_triggers SET is_active = 0 WHERE id = ? AND user_id = ?').run(trigId, user.id);
      } else {
        if (!isFinite(commissionVal) || commissionVal <= 0) {
          return { errorStatus: 400, message: 'Invalid order commission amount.' };
        }
        const prod = product_id ? db.prepare('SELECT price FROM products WHERE id = ?').get(product_id) : null;
        if (prod) {
          orderAmt = parseFloat(prod.price);
        }
        const maxProfitCap = (user.max_profit !== null && user.max_profit !== undefined && parseFloat(user.max_profit) > 0)
          ? parseFloat(user.max_profit)
          : tierCfg.max_profit;
        const rateUpper = +(orderAmt * tierCfg.commission_rate * 2).toFixed(2);
        const safeCap = Math.max(1.0, maxProfitCap, rateUpper);
        commissionVal = +Math.min(commissionVal, safeCap).toFixed(2);
      }

      db.prepare(`
        INSERT INTO orders (order_no, user_id, product_id, product_name, product_image, amount, commission, status, is_lucky_order, difference_amount, created_at, completed_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'completed', ?, 0, ?, ?)
      `).run(orderNo, user.id, product_id || 0, finalProductName, finalProductImg, orderAmt, commissionVal, trigId > 0 ? 1 : 0, nowFormatted, nowFormatted);

      const newBalance = +(parseFloat(user.balance || 0) + commissionVal).toFixed(2);
      const newCompleted = (user.completed_tasks || 0) + 1;
      const newCycleProfit = +(parseFloat(user.cycle_profit || 0) + commissionVal).toFixed(2);

      db.prepare('UPDATE users SET balance = ?, completed_tasks = ?, cycle_profit = ? WHERE id = ?').run(newBalance, newCompleted, newCycleProfit, user.id);

      if (user.invited_by) {
        const inviter = db.prepare('SELECT id FROM users WHERE invite_code = ?').get(user.invited_by);
        if (inviter) {
          const l1Rate = parseFloat(getSetting('referral_commission_l1', '0.16'));
          const l1Commission = +(commissionVal * l1Rate).toFixed(2);
          if (l1Commission > 0) {
            db.prepare('UPDATE users SET team_commission_unclaimed = team_commission_unclaimed + ? WHERE id = ?').run(l1Commission, inviter.id);
          }
        }
      }

      if (newCompleted >= effectiveDailyTasks && user.bound_partner_id) {
        const partner = db.prepare('SELECT id, username FROM users WHERE id = ?').get(user.bound_partner_id);
        if (partner) {
          const cycleBasis = newCycleProfit > 0 ? newCycleProfit : +(user.max_profit || tierCfg.max_profit);
          const partnerBonus = +(cycleBasis * 0.10).toFixed(2);
          if (partnerBonus > 0) {
            db.prepare('UPDATE users SET team_commission_unclaimed = team_commission_unclaimed + ? WHERE id = ?').run(partnerBonus, partner.id);
            const rewOrderNo = 'REW' + Date.now() + Math.floor(Math.random() * 899 + 100);
            db.prepare(`
              INSERT INTO orders (order_no, user_id, product_id, product_name, product_image, amount, commission, status, is_lucky_order, difference_amount, created_at, completed_at)
              VALUES (?, ?, 0, ?, '', 0, ?, 'completed', 0, 0, ?, ?)
            `).run(rewOrderNo, partner.id, `Partner Team 10% Profit Bonus (Partner ${user.username} completed ${effectiveDailyTasks} tasks)`, partnerBonus, nowFormatted, nowFormatted);
          }
        }
      }

      return {
        newBalance,
        newCompleted,
        effectiveDailyTasks,
        newCycleProfit
      };
    });

    if (outcome.errorStatus) {
      return res.status(outcome.errorStatus).json({ success: false, message: outcome.message });
    }

    res.json({
      success: true,
      message: 'Successful operation',
      new_balance: outcome.newBalance,
      completed_tasks: outcome.newCompleted,
      total_task: outcome.effectiveDailyTasks,
      cycle_profit: outcome.newCycleProfit
    });
  } catch (err) {
    console.error('Submit order error:', err);
    res.status(500).json({ success: false, message: 'Order submission failed.' });
  }
});

// Complete Unprepared Lucky Order once balance is replenished
app.post('/api/trade/complete-unprepared-order', authMiddleware, (req, res) => {
  try {
    const { order_id } = req.body;
    const nowFormatted = new Date().toISOString().replace('T', ' ').slice(0, 19);

    const outcome = runTransaction(() => {
      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
      const order = db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ? AND status = ?').get(order_id, user.id, 'unprepared');

      if (!order) {
        return { errorStatus: 404, message: 'Unprepared order not found.' };
      }

      if (user.balance < order.amount) {
        const diff = +(order.amount - user.balance).toFixed(2);
        return {
          errorStatus: 400,
          code: 'INSUFFICIENT_BALANCE',
          difference: diff,
          message: `Insufficient balance! You need ${diff} USDT more to complete this order.`
        };
      }

      const upd = db.prepare("UPDATE orders SET status = 'completed', difference_amount = 0, completed_at = ? WHERE id = ? AND status = 'unprepared'").run(nowFormatted, order.id);
      if (upd.changes !== 1) {
        return { errorStatus: 400, message: 'Order already processed.' };
      }

      const vipLvl = Math.max(1, parseInt(user.vip_level || 1, 10));
      const tierCfg = getVipTierConfig(vipLvl);
      const effectiveDailyTasks = (user.max_daily_tasks && user.max_daily_tasks > 0) ? user.max_daily_tasks : tierCfg.daily_tasks;

      const newBalance = +(parseFloat(user.balance || 0) + parseFloat(order.commission || 0)).toFixed(2);
      const newCompleted = (user.completed_tasks || 0) + 1;
      const newCycleProfit = +(parseFloat(user.cycle_profit || 0) + parseFloat(order.commission || 0)).toFixed(2);

      db.prepare('UPDATE users SET balance = ?, completed_tasks = ?, cycle_profit = ? WHERE id = ?').run(newBalance, newCompleted, newCycleProfit, user.id);

      if (user.invited_by) {
        const inviter = db.prepare('SELECT id FROM users WHERE invite_code = ?').get(user.invited_by);
        if (inviter) {
          const l1Rate = parseFloat(getSetting('referral_commission_l1', '0.16'));
          const l1Commission = +(parseFloat(order.commission || 0) * l1Rate).toFixed(2);
          if (l1Commission > 0) {
            db.prepare('UPDATE users SET team_commission_unclaimed = team_commission_unclaimed + ? WHERE id = ?').run(l1Commission, inviter.id);
          }
        }
      }

      if (newCompleted >= effectiveDailyTasks && user.bound_partner_id) {
        const partner = db.prepare('SELECT id, username FROM users WHERE id = ?').get(user.bound_partner_id);
        if (partner) {
          const cycleBasis = newCycleProfit > 0 ? newCycleProfit : +(user.max_profit || tierCfg.max_profit);
          const partnerBonus = +(cycleBasis * 0.10).toFixed(2);
          if (partnerBonus > 0) {
            db.prepare('UPDATE users SET team_commission_unclaimed = team_commission_unclaimed + ? WHERE id = ?').run(partnerBonus, partner.id);
            const rewOrderNo = 'REW' + Date.now() + Math.floor(Math.random() * 899 + 100);
            db.prepare(`
              INSERT INTO orders (order_no, user_id, product_id, product_name, product_image, amount, commission, status, is_lucky_order, difference_amount, created_at, completed_at)
              VALUES (?, ?, 0, ?, '', 0, ?, 'completed', 0, 0, ?, ?)
            `).run(rewOrderNo, partner.id, `Partner Team 10% Profit Bonus (Partner ${user.username} completed ${effectiveDailyTasks} tasks)`, partnerBonus, nowFormatted, nowFormatted);
          }
        }
      }

      return { newBalance, newCompleted, newCycleProfit };
    });

    if (outcome.errorStatus) {
      return res.status(outcome.errorStatus).json({
        success: false,
        code: outcome.code,
        difference: outcome.difference,
        message: outcome.message
      });
    }

    res.json({
      success: true,
      message: 'Successful operation',
      new_balance: outcome.newBalance,
      completed_tasks: outcome.newCompleted,
      cycle_profit: outcome.newCycleProfit
    });
  } catch (err) {
    console.error('Complete unprepared order error:', err);
    res.status(500).json({ success: false, message: 'Failed to complete order.' });
  }
});

// -------------------------------------------------------------
// TEAM & REFERRAL COMMISSION (As shown in Video 1)
// -------------------------------------------------------------
app.get('/api/team/info', authMiddleware, (req, res) => {
  const user = db.prepare('SELECT id, balance, invite_code, team_commission_unclaimed, bound_partner_id, bound_partner_username, partner_bound_at FROM users WHERE id = ?').get(req.user.id);
  
  // Find members invited by this user
  const subordinates = db.prepare(`
    SELECT username, balance, completed_tasks, created_at, status 
    FROM users 
    WHERE invited_by = ?
    ORDER BY id DESC
  `).all(user.invite_code);

  // Compute contribution stats
  const teamList = subordinates.map(sub => ({
    username: sub.username,
    contributions: +(sub.completed_tasks * 0.75).toFixed(2),
    state: sub.status === 'active' ? 'Open up' : 'Frozen',
    created_at: sub.created_at
  }));

  let canUnbind = false;
  let unbindRemainingSeconds = 0;
  if (user.bound_partner_id && user.partner_bound_at) {
    const elapsedSec = Math.floor((Date.now() - new Date(user.partner_bound_at).getTime()) / 1000);
    if (elapsedSec <= 86400) {
      canUnbind = true;
      unbindRemainingSeconds = Math.max(0, 86400 - elapsedSec);
    }
  } else if (user.bound_partner_id) {
    canUnbind = true;
    unbindRemainingSeconds = 86400;
  }

  res.json({
    success: true,
    balance: user.balance,
    commission: user.team_commission_unclaimed,
    unclaimed_commission: user.team_commission_unclaimed,
    invite_code: user.invite_code,
    total_people: subordinates.length,
    is_bound: !!user.bound_partner_id,
    bound_partner: user.bound_partner_username || null,
    can_unbind: canUnbind,
    unbind_remaining_seconds: unbindRemainingSeconds,
    team: teamList
  });
});

app.post(['/api/team/claim-commission', '/api/team/receive-commission'], authMiddleware, (req, res) => {
  try {
    const outcome = runTransaction(() => {
      const user = db.prepare('SELECT id, balance, team_commission_unclaimed FROM users WHERE id = ?').get(req.user.id);
      if (!user || !user.team_commission_unclaimed || user.team_commission_unclaimed <= 0) {
        return { errorStatus: 400, message: 'No commission available to receive.' };
      }

      const claimAmt = +parseFloat(user.team_commission_unclaimed).toFixed(2);
      const upd = db.prepare('UPDATE users SET balance = ROUND(balance + ?, 2), team_commission_unclaimed = 0.00 WHERE id = ? AND team_commission_unclaimed >= ?').run(claimAmt, user.id, claimAmt);
      if (upd.changes !== 1) {
        return { errorStatus: 400, message: 'No commission available to receive.' };
      }
      const updated = db.prepare('SELECT balance FROM users WHERE id = ?').get(user.id);
      return { claimAmt, newBalance: +parseFloat(updated.balance).toFixed(2) };
    });

    if (outcome.errorStatus) {
      return res.status(outcome.errorStatus).json({ success: false, message: outcome.message });
    }

    res.json({
      success: true,
      message: 'Successful operation',
      claimed_amount: outcome.claimAmt,
      new_balance: outcome.newBalance,
      new_commission: 0.00
    });
  } catch (err) {
    console.error('Claim commission error:', err);
    res.status(500).json({ success: false, message: 'Failed to claim commission.' });
  }
});

// -------------------------------------------------------------
// RECHARGE (DEPOSIT USDT TRC-20) (As shown in Video 2)
// -------------------------------------------------------------
app.get('/api/recharge/info', authMiddleware, async (req, res) => {
  try {
    const address = getSetting('trc20_deposit_address', 'TReaAUXRkicHL95Sangr5Bus3Fje7iq48s');
    const qrDataUrl = await QRCode.toDataURL(address, { width: 220, margin: 1 });
    res.json({
      success: true,
      method: 'TRC-20',
      deposit_address: address,
      qr_code: qrDataUrl,
      min_deposit: parseFloat(getSetting('min_deposit', '20')),
      instruction: 'The deposit address only supports TRC20-USDT, and the minimum deposit amount is 20USDT'
    });
  } catch (err) {
    res.json({
      success: true,
      method: 'TRC-20',
      deposit_address: getSetting('trc20_deposit_address', 'TReaAUXRkicHL95Sangr5Bus3Fje7iq48s'),
      min_deposit: parseFloat(getSetting('min_deposit', '20')),
      instruction: 'The deposit address only supports TRC20-USDT, and the minimum deposit amount is 20USDT'
    });
  }
});

app.post('/api/recharge/submit', authMiddleware, upload.single('proof'), (req, res) => {
  try {
    const { amount, txid } = req.body;
    const depositAmt = parseFloat(amount);
    const minDep = parseFloat(getSetting('min_deposit', '20'));
    const maxDep = parseFloat(getSetting('max_deposit', '100000'));

    if (!isFinite(depositAmt) || depositAmt < minDep || (maxDep > 0 && depositAmt > maxDep)) {
      return res.status(400).json({ success: false, message: `Deposit amount must be between ${minDep} and ${maxDep} USDT.` });
    }

    const proofPath = req.file ? `/uploads/${req.file.filename}` : '';
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO recharges (user_id, amount, payment_method, txid, proof_image, status, created_at)
      VALUES (?, ?, 'TRC20-USDT', ?, ?, 'pending', ?)
    `).run(req.user.id, +depositAmt.toFixed(2), (txid || '').toString().trim().slice(0, 128), proofPath, now);

    res.json({
      success: true,
      message: 'Deposit submitted! Our blockchain audit system is processing your transaction.'
    });
  } catch (err) {
    console.error('Recharge submit error:', err);
    res.status(500).json({ success: false, message: 'Submission failed.' });
  }
});

app.get('/api/recharge/records', authMiddleware, (req, res) => {
  const records = db.prepare('SELECT * FROM recharges WHERE user_id = ? ORDER BY id DESC').all(req.user.id);
  res.json({ success: true, records });
});

// -------------------------------------------------------------
// WITHDRAWALS
// -------------------------------------------------------------
app.post('/api/withdraw/submit', authMiddleware, (req, res) => {
  try {
    const { amount, trc20_address, withdrawal_pin } = req.body;
    const withdrawAmt = +parseFloat(amount).toFixed(2);
    const minWithdraw = parseFloat(getSetting('min_withdraw', '30'));
    const maxWithdraw = parseFloat(getSetting('max_withdraw', '50000'));

    if (!isFinite(withdrawAmt) || withdrawAmt < minWithdraw || (maxWithdraw > 0 && withdrawAmt > maxWithdraw)) {
      return res.status(400).json({ success: false, message: `Withdrawal amount must be between ${minWithdraw} and ${maxWithdraw} USDT.` });
    }

    const outcome = runTransaction(() => {
      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
      if (!user) return { errorStatus: 401, message: 'User not found.' };

      const vipLvl = Math.max(1, parseInt(user.vip_level || 1, 10));
      const tierCfg = getVipTierConfig(vipLvl);
      const effectiveDailyTasks = (user.max_daily_tasks && user.max_daily_tasks > 0) ? user.max_daily_tasks : tierCfg.daily_tasks;

      if ((user.completed_tasks || 0) < effectiveDailyTasks) {
        return { errorStatus: 400, message: `You must complete all daily tasks (${user.completed_tasks || 0}/${effectiveDailyTasks}) before withdrawing.` };
      }

      if (user.withdrawal_pin && user.withdrawal_pin !== String(withdrawal_pin || '').trim()) {
        return { errorStatus: 400, message: 'Incorrect withdrawal PIN.' };
      }

      const addr = (trc20_address || user.trc20_address || '').toString().trim();
      if (!addr || addr.length < 20) {
        return { errorStatus: 400, message: 'Please provide a valid TRC-20 withdrawal address.' };
      }

      if (user.balance < withdrawAmt) {
        return { errorStatus: 400, message: 'Insufficient available balance.' };
      }

      const upd = db.prepare('UPDATE users SET balance = ROUND(balance - ?, 2), frozen_balance = ROUND(frozen_balance + ?, 2), trc20_address = ? WHERE id = ? AND balance >= ?')
        .run(withdrawAmt, withdrawAmt, user.trc20_address || addr, user.id, withdrawAmt);

      if (upd.changes !== 1) {
        return { errorStatus: 400, message: 'Insufficient available balance.' };
      }

      const fee = 0.00;
      const actual = +(withdrawAmt - fee).toFixed(2);
      const now = new Date().toISOString();

      db.prepare(`
        INSERT INTO withdrawals (user_id, amount, trc20_address, fee, actual_amount, status, created_at)
        VALUES (?, ?, ?, ?, ?, 'pending', ?)
      `).run(user.id, withdrawAmt, addr, fee, actual, now);

      return { ok: true };
    });

    if (outcome.errorStatus) {
      return res.status(outcome.errorStatus).json({ success: false, message: outcome.message });
    }

    res.json({
      success: true,
      message: 'Withdrawal request submitted! Processing typically completes within 10-30 minutes.'
    });
  } catch (err) {
    console.error('Withdraw submit error:', err);
    res.status(500).json({ success: false, message: 'Withdrawal request failed.' });
  }
});

app.get('/api/withdraw/records', authMiddleware, (req, res) => {
  const records = db.prepare('SELECT * FROM withdrawals WHERE user_id = ? ORDER BY id DESC').all(req.user.id);
  res.json({ success: true, records });
});

// -------------------------------------------------------------
// ORDERS RECORD
// -------------------------------------------------------------
app.get('/api/orders', authMiddleware, (req, res) => {
  const { status } = req.query;
  let query = 'SELECT * FROM orders WHERE user_id = ?';
  const params = [req.user.id];

  if (status && status !== 'all') {
    query += ' AND status = ?';
    params.push(status);
  }

  query += ' ORDER BY id DESC';
  const orders = db.prepare(query).all(...params);
  res.json({ success: true, orders });
});

// =============================================================
// HIDDEN ADMIN PORTAL API (Full Control, Not Publicly Accessible)
// =============================================================

// Admin Login
app.post('/api/admin/login', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ success: false, message: 'Admin username and password required.' });
  }

  const normUser = username.trim().toLowerCase();
  const admin = db.prepare('SELECT * FROM admins WHERE LOWER(username) = ? LIMIT 1').get(normUser);
  const valid = !!(admin && bcrypt.compareSync(password, admin.password_hash));

  if (!valid || !admin) {
    return res.status(401).json({ success: false, message: 'Invalid admin credentials. Please verify username and password.' });
  }

  const role = admin.role || 'superadmin';
  const token = jwt.sign({ id: admin.id, username: admin.username, role: role }, ADMIN_JWT_SECRET, { expiresIn: '24h' });

  res.json({
    success: true,
    message: 'Admin authorization granted.',
    token,
    admin: { id: admin.id, username: admin.username, role: role }
  });
});

// Admin Dashboard Summary (Scoped by RBAC)
app.get('/api/admin/dashboard-stats', adminAuthMiddleware, (req, res) => {
  const scopedUsers = db.prepare('SELECT id, balance, assigned_admin_id, assigned_admin_username, created_by_admin, invited_by FROM users').all()
    .filter(u => canAdminAccessUser(req.admin, u));
  const scopedUserIds = new Set(scopedUsers.map(u => u.id));
  const totalUsers = scopedUsers.length;
  const totalBalance = scopedUsers.reduce((sum, u) => sum + (parseFloat(u.balance) || 0), 0);

  const pendingRecharges = req.admin.role === 'superadmin' || req.admin.role === 'finance'
    ? db.prepare("SELECT COUNT(*) as count FROM recharges WHERE status = 'pending'").get().count
    : db.prepare("SELECT user_id FROM recharges WHERE status = 'pending'").all().filter(r => scopedUserIds.has(r.user_id)).length;

  const pendingWithdrawals = req.admin.role === 'superadmin' || req.admin.role === 'finance'
    ? db.prepare("SELECT COUNT(*) as count FROM withdrawals WHERE status = 'pending'").get().count
    : db.prepare("SELECT user_id FROM withdrawals WHERE status = 'pending'").all().filter(w => scopedUserIds.has(w.user_id)).length;

  const completedOrders = req.admin.role === 'superadmin' || req.admin.role === 'finance'
    ? db.prepare("SELECT COUNT(*) as count FROM orders WHERE status = 'completed'").get().count
    : db.prepare("SELECT user_id FROM orders WHERE status = 'completed'").all().filter(o => scopedUserIds.has(o.user_id)).length;

  const activeLuckyOrders = req.admin.role === 'superadmin'
    ? db.prepare('SELECT COUNT(*) as count FROM lucky_order_triggers WHERE is_active = 1').get().count
    : db.prepare('SELECT user_id FROM lucky_order_triggers WHERE is_active = 1').all().filter(l => scopedUserIds.has(l.user_id)).length;

  const activeTokens = req.admin.role === 'superadmin'
    ? db.prepare("SELECT COUNT(*) as count FROM admin_invite_codes WHERE status = 'active'").get().count
    : db.prepare("SELECT COUNT(*) as count FROM admin_invite_codes WHERE status = 'active' AND LOWER(created_by) = LOWER(?)").get(req.admin.username).count;

  const pendingVip = req.admin.role === 'superadmin'
    ? db.prepare("SELECT COUNT(*) as count FROM vip_upgrade_requests WHERE status = 'pending'").get().count
    : db.prepare("SELECT user_id FROM vip_upgrade_requests WHERE status = 'pending'").all().filter(v => scopedUserIds.has(v.user_id)).length;

  res.json({
    success: true,
    caller_role: req.admin.role,
    stats: {
      total_users: totalUsers,
      total_user_balance: totalBalance.toFixed(2),
      pending_recharges: pendingRecharges,
      pending_withdrawals: pendingWithdrawals,
      completed_orders: completedOrders,
      active_lucky_triggers: activeLuckyOrders,
      active_tokens: activeTokens,
      active_invite_tokens: activeTokens,
      pending_vip_requests: pendingVip
    }
  });
});

// Admin User Management - List all users (supports optional ?q= search and RBAC scoping)
app.get('/api/admin/users', adminAuthMiddleware, (req, res) => {
  const allUsers = db.prepare(`
    SELECT id, username, invite_code, invited_by, balance, frozen_balance, team_commission_unclaimed, 
           completed_tasks, max_daily_tasks, max_profit, cycle_profit, vip_level, tasks_allowed,
           bound_partner_id, bound_partner_username, assigned_admin_id, assigned_admin_username,
           created_by_admin, trc20_address, status, created_at 
    FROM users 
    ORDER BY id DESC
  `).all();

  let users = allUsers.filter(u => canAdminAccessUser(req.admin, u));
  const q = (req.query.q || '').toString().trim().toLowerCase();
  if (q) {
    users = users.filter(u =>
      String(u.id).includes(q) ||
      (u.username || '').toLowerCase().includes(q) ||
      (u.invite_code || '').toLowerCase().includes(q) ||
      (u.invited_by || '').toLowerCase().includes(q) ||
      (u.assigned_admin_username || '').toLowerCase().includes(q) ||
      (u.bound_partner_username || '').toLowerCase().includes(q) ||
      `vip ${u.vip_level}`.includes(q)
    );
  }
  res.json({ success: true, users, caller_role: req.admin.role, caller_username: req.admin.username });
});

// Admin User Management - Add New User Manually
app.post('/api/admin/users', adminAuthMiddleware, requireRole('superadmin', 'manager', 'agent', 'operations'), (req, res) => {
  try {
    const { username, password, balance, max_daily_tasks, max_profit, vip_level, invite_code, invited_by, withdrawal_pin, tasks_allowed } = req.body;
    if (!username || !password) {
      return res.status(400).json({ success: false, message: 'Username and password are required.' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username.trim());
    if (existing) {
      return res.status(400).json({ success: false, message: 'Username already taken. Please choose another.' });
    }

    let code = invite_code && invite_code.trim() ? invite_code.toUpperCase().trim() : generateInviteCode();
    while (db.prepare('SELECT id FROM users WHERE invite_code = ?').get(code) || db.prepare('SELECT id FROM admin_invite_codes WHERE code = ?').get(code)) {
      code = generateInviteCode();
    }

    const salt = bcrypt.genSaltSync(10);
    const hash = bcrypt.hashSync(password, salt);
    const pin = (withdrawal_pin || '').trim();
    if (!/^\d{4,6}$/.test(pin)) {
      return res.status(400).json({ success: false, message: 'A 4 to 6 digit withdrawal PIN is required.' });
    }
    const vip = Math.max(1, parseInt(vip_level || 1, 10));
    const tierCfg = getVipTierConfig(vip);
    const parsedBal = parseFloat(balance);
    const initialBal = Number.isFinite(parsedBal) ? parsedBal : 0.00;
    const dailyTasks = max_daily_tasks ? parseInt(max_daily_tasks, 10) : tierCfg.daily_tasks;
    const maxProfit = max_profit !== undefined ? parseFloat(max_profit) : tierCfg.max_profit;
    const tasksAllowedVal = tasks_allowed !== undefined ? parseInt(tasks_allowed, 10) : 1;
    const assignedId = req.admin.role === 'superadmin' ? (req.body.assigned_admin_id || req.admin.id) : req.admin.id;
    const assignedName = req.admin.role === 'superadmin' ? (req.body.assigned_admin_username || req.admin.username) : req.admin.username;
    const now = new Date().toISOString();

    const result = db.prepare(`
      INSERT INTO users (username, password_hash, withdrawal_pin, invite_code, invited_by, balance, team_commission_unclaimed, completed_tasks, max_daily_tasks, max_profit, cycle_profit, vip_level, tasks_allowed, assigned_admin_id, assigned_admin_username, created_by_admin, trc20_address, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 0.00, 0, ?, ?, 0.00, ?, ?, ?, ?, ?, '', ?)
    `).run(username.trim(), hash, pin, code, invited_by ? invited_by.trim() : null, initialBal, dailyTasks, maxProfit, vip, tasksAllowedVal, assignedId, assignedName, req.admin.username, now);

    res.json({
      success: true,
      message: `User ${username} added successfully with starting balance ${initialBal} USDT and code ${code}!`,
      user: {
        id: Number(result.lastInsertRowid),
        username: username.trim(),
        balance: initialBal,
        max_daily_tasks: dailyTasks,
        max_profit: maxProfit,
        invite_code: code,
        vip_level: vip
      }
    });
  } catch (err) {
    console.error('Admin add user error:', err);
    res.status(500).json({ success: false, message: 'Failed to add user.' });
  }
});

// Admin Get Single User Orders
app.get('/api/admin/users/:id/orders', adminAuthMiddleware, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ success: false, message: 'User not found.' });
  if (!canAdminAccessUser(req.admin, user)) {
    return res.status(403).json({ success: false, message: 'Access denied.' });
  }
  const orders = db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT 100').all(user.id);
  res.json({ success: true, orders, user });
});

// Admin Agents List & Assign Agent
app.get('/api/admin/agents-list', adminAuthMiddleware, requireRole('superadmin', 'manager', 'agent'), (req, res) => {
  const agents = db.prepare("SELECT id, username, role FROM admins WHERE role IN ('agent', 'manager', 'finance', 'operations') ORDER BY username ASC").all();
  res.json({ success: true, agents });
});

app.post('/api/admin/users/:id/assign-agent', adminAuthMiddleware, requireRole('superadmin'), (req, res) => {
  const user = db.prepare('SELECT id, username FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ success: false, message: 'User not found.' });
  const agentId = req.body.agent_id ? parseInt(req.body.agent_id, 10) : null;
  let agentName = null;
  if (agentId) {
    const adm = db.prepare('SELECT username FROM admins WHERE id = ?').get(agentId);
    agentName = adm ? adm.username : null;
  }
  db.prepare('UPDATE users SET assigned_admin_id = ?, assigned_admin_username = ? WHERE id = ?').run(agentId, agentName, user.id);
  res.json({ success: true, message: `User ${user.username} assigned to ${agentName || 'Unassigned'}.` });
});

// Admin Bind / Unbind Partner
app.post('/api/admin/users/:id/bind-partner', adminAuthMiddleware, requireRole('superadmin', 'manager', 'agent'), (req, res) => {
  const curr = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!curr) return res.status(404).json({ success: false, message: 'User not found.' });
  if (!canAdminAccessUser(req.admin, curr)) return res.status(403).json({ success: false, message: 'Access denied.' });

  const target = (req.body.partner_username || '').trim();
  if (!target) {
    if (curr.bound_partner_id) {
      db.prepare('UPDATE users SET bound_partner_id = NULL, bound_partner_username = NULL, partner_bound_at = NULL WHERE id = ?').run(curr.bound_partner_id);
    }
    db.prepare('UPDATE users SET bound_partner_id = NULL, bound_partner_username = NULL, partner_bound_at = NULL WHERE id = ?').run(curr.id);
    return res.json({ success: true, message: `Partner unbound for ${curr.username}.` });
  }

  const partner = db.prepare('SELECT id, username FROM users WHERE LOWER(username) = LOWER(?)').get(target);
  if (!partner) return res.status(404).json({ success: false, message: `Partner user "${target}" not found.` });
  if (partner.id === curr.id) return res.status(400).json({ success: false, message: 'Cannot bind user with themselves.' });

  const now = new Date().toISOString();
  db.prepare('UPDATE users SET bound_partner_id = ?, bound_partner_username = ?, partner_bound_at = ? WHERE id = ?').run(partner.id, partner.username, now, curr.id);
  db.prepare('UPDATE users SET bound_partner_id = ?, bound_partner_username = ?, partner_bound_at = ? WHERE id = ?').run(curr.id, curr.username, now, partner.id);
  res.json({ success: true, message: `Users ${curr.username} and ${partner.username} bound as a 2-person team!` });
});

// Admin Credit Partner Commission
app.post('/api/admin/users/:id/credit-commission', adminAuthMiddleware, requireRole('superadmin', 'manager', 'agent'), (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  const amt = parseFloat(req.body.amount || 0);
  if (!user || isNaN(amt) || amt <= 0) {
    return res.status(400).json({ success: false, message: 'Valid amount and user required.' });
  }
  if (!canAdminAccessUser(req.admin, user)) return res.status(403).json({ success: false, message: 'Access denied.' });

  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
  db.prepare('UPDATE users SET team_commission_unclaimed = team_commission_unclaimed + ? WHERE id = ?').run(amt, user.id);
  const partnerLabel = user.bound_partner_username ? `Partner ${user.bound_partner_username}` : 'VIP Partner Team';
  const logNo = 'REW' + Date.now() + Math.floor(Math.random() * 899 + 100);
  db.prepare(`
    INSERT INTO orders (order_no, user_id, product_id, product_name, product_image, amount, commission, status, is_lucky_order, difference_amount, created_at, completed_at)
    VALUES (?, ?, 0, ?, '', 0, ?, 'completed', 0, 0, ?, ?)
  `).run(logNo, user.id, `VIP Team Cycle Completion Reward (10% Bonus from ${partnerLabel})`, amt, now, now);

  res.json({ success: true, message: `Credited ${amt} USDT partner commission to ${user.username}!` });
});

// Admin User Management - Delete User Permanently
app.delete('/api/admin/users/:id', adminAuthMiddleware, requireRole('superadmin'), (req, res) => {
  try {
    const user = db.prepare('SELECT id, username FROM users WHERE id = ?').get(req.params.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found.' });

    runTransaction(() => {
      db.prepare('UPDATE users SET bound_partner_id = NULL, bound_partner_username = NULL, partner_bound_at = NULL WHERE bound_partner_id = ?').run(user.id);
      db.prepare('DELETE FROM vip_upgrade_requests WHERE user_id = ?').run(user.id);
      db.prepare('DELETE FROM orders WHERE user_id = ?').run(user.id);
      db.prepare('DELETE FROM lucky_order_triggers WHERE user_id = ?').run(user.id);
      db.prepare('DELETE FROM recharges WHERE user_id = ?').run(user.id);
      db.prepare('DELETE FROM withdrawals WHERE user_id = ?').run(user.id);
      db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
    });

    res.json({
      success: true,
      message: `User ${user.username} (ID #${user.id}) and all associated records have been permanently removed.`
    });
  } catch (err) {
    console.error('Admin delete user error:', err);
    res.status(500).json({ success: false, message: 'Failed to delete user.' });
  }
});

// =============================================================
// ADMIN INVITATION CODES & TOKENS GENERATOR
// =============================================================
app.get('/api/admin/invite-codes', adminAuthMiddleware, requireRole('superadmin', 'manager', 'agent'), (req, res) => {
  const rows = req.admin.role === 'superadmin'
    ? db.prepare('SELECT * FROM admin_invite_codes ORDER BY id DESC').all()
    : db.prepare('SELECT * FROM admin_invite_codes WHERE LOWER(created_by) = LOWER(?) ORDER BY id DESC').all(req.admin.username);
  const codes = rows.map(c => ({
    ...c,
    times_used: c.used_count,
    is_active: c.status === 'active' ? 1 : 0
  }));
  res.json({ success: true, codes });
});

app.post('/api/admin/invite-codes/generate', adminAuthMiddleware, requireRole('superadmin', 'manager', 'agent'), (req, res) => {
  try {
    const { custom_code, code: directCode, count, bonus_balance, max_uses, vip_level } = req.body;
    const targetCustomCode = (custom_code || directCode || '').toString().trim();
    const parsedBonus = parseFloat(bonus_balance);
    const bonus = Number.isFinite(parsedBonus) ? parsedBonus : 0.00;
    const parsedUses = parseInt(max_uses, 10);
    const uses = (Number.isFinite(parsedUses) && parsedUses >= 0) ? parsedUses : 1;
    const vip = Math.max(1, parseInt(vip_level || 1, 10));
    const now = new Date().toISOString();

    const insertCode = db.prepare(`
      INSERT INTO admin_invite_codes (code, bonus_balance, max_uses, used_count, vip_level, status, created_by, created_at)
      VALUES (?, ?, ?, 0, ?, 'active', ?, ?)
    `);

    if (targetCustomCode) {
      const code = targetCustomCode.toUpperCase();
      const existing = db.prepare('SELECT id FROM admin_invite_codes WHERE code = ?').get(code) ||
                       db.prepare('SELECT id FROM users WHERE invite_code = ?').get(code);
      if (existing) {
        return res.status(400).json({ success: false, message: `Code "${code}" already exists. Please choose another.` });
      }
      insertCode.run(code, bonus, uses, vip, req.admin.username, now);
      return res.json({ success: true, message: `Custom VIP Code ${code} created successfully!`, codes: [code] });
    } else {
      const qty = Math.min(50, Math.max(1, parseInt(count || 1, 10)));
      const generated = [];
      for (let i = 0; i < qty; i++) {
        let code = generateInviteCode();
        while (db.prepare('SELECT id FROM admin_invite_codes WHERE code = ?').get(code) || db.prepare('SELECT id FROM users WHERE invite_code = ?').get(code)) {
          code = generateInviteCode();
        }
        insertCode.run(code, bonus, uses, vip, req.admin.username, now);
        generated.push(code);
      }
      return res.json({ success: true, message: `Generated ${generated.length} VIP token code(s)!`, codes: generated });
    }
  } catch (err) {
    console.error('Generate code error:', err);
    res.status(500).json({ success: false, message: 'Failed to generate codes.' });
  }
});

app.delete('/api/admin/invite-codes/:id', adminAuthMiddleware, requireRole('superadmin', 'manager', 'agent'), (req, res) => {
  const row = db.prepare('SELECT * FROM admin_invite_codes WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ success: false, message: 'Invite token not found.' });
  if (req.admin.role !== 'superadmin' && (row.created_by || '').toLowerCase() !== (req.admin.username || '').toLowerCase()) {
    return res.status(403).json({ success: false, message: 'Access denied. You can only delete your own invite codes.' });
  }
  db.prepare('DELETE FROM admin_invite_codes WHERE id = ?').run(req.params.id);
  res.json({ success: true, message: 'Invite token deleted successfully.' });
});

// =============================================================
// ADMIN TEAM & RBAC MANAGEMENT
// =============================================================
app.get('/api/admin/admins', adminAuthMiddleware, requireRole('superadmin'), (req, res) => {
  const admins = db.prepare('SELECT id, username, role, created_at FROM admins ORDER BY id ASC').all();
  res.json({ success: true, admins, current_admin: req.admin });
});

app.post('/api/admin/admins', adminAuthMiddleware, requireRole('superadmin'), (req, res) => {
  try {
    const { username, password, role } = req.body;
    if (!username || !password) {
      return res.status(400).json({ success: false, message: 'Username and password required.' });
    }

    const existing = db.prepare('SELECT id FROM admins WHERE username = ?').get(username.trim());
    if (existing) {
      return res.status(400).json({ success: false, message: 'Admin username already exists.' });
    }

    const validRole = ['superadmin', 'manager', 'agent', 'operations', 'finance'].includes(role) ? role : 'manager';
    const salt = bcrypt.genSaltSync(10);
    const hash = bcrypt.hashSync(password, salt);
    const now = new Date().toISOString();

    db.prepare('INSERT INTO admins (username, password_hash, role, created_at) VALUES (?, ?, ?, ?)').run(
      username.trim(),
      hash,
      validRole,
      now
    );

    res.json({ success: true, message: `Admin account "${username}" created with role: ${validRole}!` });
  } catch (err) {
    console.error('Create admin error:', err);
    res.status(500).json({ success: false, message: 'Failed to create admin.' });
  }
});

app.delete('/api/admin/admins/:id', adminAuthMiddleware, requireRole('superadmin'), (req, res) => {
  const targetId = parseInt(req.params.id, 10);
  if (targetId === req.admin.id) {
    return res.status(400).json({ success: false, message: 'You cannot delete your own admin account.' });
  }

  db.prepare('DELETE FROM admins WHERE id = ?').run(targetId);
  res.json({ success: true, message: 'Admin account deleted.' });
});

// Adjust user balance directly (Supports +/- delta or exact_balance, including negative values)
app.post('/api/admin/users/:id/adjust-balance', adminAuthMiddleware, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) {
    return res.status(404).json({ success: false, message: 'User not found.' });
  }
  if (!canAdminAccessUser(req.admin, user)) {
    return res.status(403).json({ success: false, message: 'Access denied.' });
  }

  if (req.body.exact_balance !== undefined && !isNaN(parseFloat(req.body.exact_balance))) {
    const exact = +(parseFloat(req.body.exact_balance)).toFixed(2);
    db.prepare('UPDATE users SET balance = ? WHERE id = ?').run(exact, user.id);
    return res.json({
      success: true,
      message: `User ${user.username} balance set directly to ${exact} USDT.`
    });
  }

  const delta = parseFloat(req.body.amount);
  if (isNaN(delta)) {
    return res.status(400).json({ success: false, message: 'Valid numerical amount is required.' });
  }

  const newBalance = +(parseFloat(user.balance || 0) + delta).toFixed(2);
  db.prepare('UPDATE users SET balance = ? WHERE id = ?').run(newBalance, user.id);

  res.json({
    success: true,
    message: `User ${user.username} balance adjusted by ${delta > 0 ? '+' : ''}${delta} USDT. New balance: ${newBalance} USDT.`
  });
});

// Admin Direct Set VIP Tier (Supports VIP 1..5 and onwards)
app.post('/api/admin/users/:id/set-vip', adminAuthMiddleware, requireRole('superadmin', 'manager', 'agent', 'operations'), (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ success: false, message: 'User not found.' });
  if (!canAdminAccessUser(req.admin, user)) return res.status(403).json({ success: false, message: 'Access denied.' });

  const newVip = Math.max(1, parseInt(req.body.vip_level || 1, 10) || 1);
  const tierCfg = getVipTierConfig(newVip);
  const dailyTasks = (req.body.max_daily_tasks && parseInt(req.body.max_daily_tasks, 10) > 0)
    ? parseInt(req.body.max_daily_tasks, 10)
    : tierCfg.daily_tasks;
  const maxProfit = (req.body.max_profit !== undefined && !isNaN(parseFloat(req.body.max_profit)))
    ? parseFloat(req.body.max_profit)
    : tierCfg.max_profit;
  db.prepare('UPDATE users SET vip_level = ?, max_daily_tasks = ?, max_profit = ? WHERE id = ?').run(newVip, dailyTasks, maxProfit, user.id);
  if (newVip >= 2) {
    const now = new Date().toISOString();
    db.prepare("UPDATE vip_upgrade_requests SET status = 'approved', admin_notes = ?, reviewed_by = ?, processed_at = ? WHERE user_id = ? AND status = 'pending'").run(`Upgraded directly to VIP ${newVip} by ${req.admin.username}`, req.admin.username, now, user.id);
  }
  res.json({ success: true, message: `${user.username} updated to VIP ${newVip} (${dailyTasks} daily tasks, ${(tierCfg.commission_rate * 100).toFixed(2)}% rate, $${maxProfit.toFixed(2)} max profit).` });
});

app.get('/api/admin/vip-config', adminAuthMiddleware, (req, res) => {
  res.json({
    success: true,
    caller_role: req.admin.role,
    config: {
      vip2_min_balance: parseFloat(getSetting('vip2_min_balance', '500')),
      vip2_min_orders: parseInt(getSetting('vip2_min_orders', '60'), 10),
      vip2_min_referrals: parseInt(getSetting('vip2_min_referrals', '2'), 10),
      vip2_daily_tasks: parseInt(getSetting('vip2_daily_tasks', '70'), 10),
      vip2_commission_rate: parseFloat(getSetting('vip2_commission_rate', '0.008')),
      vip2_max_profit: parseFloat(getSetting('vip2_max_profit', '20.00')),
      vip2_require_approval: getSetting('vip2_require_approval', '1')
    }
  });
});

app.post('/api/admin/vip-config', adminAuthMiddleware, requireRole('superadmin'), (req, res) => {
  const keys = ['vip2_min_balance', 'vip2_min_orders', 'vip2_min_referrals', 'vip2_daily_tasks', 'vip2_commission_rate', 'vip2_max_profit', 'vip2_require_approval'];
  const upsert = db.prepare('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)');
  for (const k of keys) {
    if (req.body[k] !== undefined) upsert.run(k, String(req.body[k]));
  }
  res.json({ success: true, message: 'VIP 2 criteria and reward settings updated!' });
});

app.get('/api/admin/vip-requests', adminAuthMiddleware, (req, res) => {
  const rows = db.prepare(`
    SELECT vr.*, u.username, u.balance as live_balance, u.vip_level as live_vip, u.invite_code, u.completed_tasks, u.max_daily_tasks,
           u.assigned_admin_id, u.assigned_admin_username, u.created_by_admin, u.invited_by
    FROM vip_upgrade_requests vr
    JOIN users u ON vr.user_id = u.id
    ORDER BY CASE WHEN vr.status = 'pending' THEN 0 ELSE 1 END, vr.id DESC
  `).all().filter(row => canAdminAccessUser(req.admin, row));
  for (const row of rows) {
    const evalRes = evaluateVipEligibility({ id: row.user_id, balance: row.live_balance, invite_code: row.invite_code }, row.requested_vip || 2);
    row.live_eligible = evalRes.eligible;
    row.live_orders = evalRes.progress.completed_orders;
    row.live_referrals = evalRes.progress.referrals;
  }
  res.json({ success: true, requests: rows });
});

app.post('/api/admin/vip-requests/:id/process', adminAuthMiddleware, requireRole('superadmin', 'manager', 'agent', 'operations'), (req, res) => {
  const vipReq = db.prepare(`
    SELECT vr.*, u.username, u.assigned_admin_id, u.assigned_admin_username, u.created_by_admin, u.invited_by
    FROM vip_upgrade_requests vr
    JOIN users u ON vr.user_id = u.id
    WHERE vr.id = ?
  `).get(req.params.id);
  if (!vipReq) return res.status(404).json({ success: false, message: 'VIP upgrade request not found.' });
  if (!canAdminAccessUser(req.admin, vipReq)) return res.status(403).json({ success: false, message: 'Access denied.' });
  if (vipReq.status !== 'pending') return res.status(400).json({ success: false, message: 'Already processed.' });
  const { action, notes } = req.body;
  const now = new Date().toISOString();

  const outcome = runTransaction(() => {
    if (action === 'approve') {
      const targetVip = parseInt(vipReq.requested_vip || 2, 10);
      const tierCfg = getVipTierConfig(targetVip);
      const upd = db.prepare("UPDATE vip_upgrade_requests SET status = 'approved', admin_notes = ?, reviewed_by = ?, processed_at = ? WHERE id = ? AND status = 'pending'").run(notes || `Approved for VIP ${targetVip}`, req.admin.username, now, vipReq.id);
      if (upd.changes !== 1) return { errorStatus: 400, message: 'Already processed.' };
      db.prepare('UPDATE users SET vip_level = ?, max_daily_tasks = ?, max_profit = ? WHERE id = ?').run(targetVip, tierCfg.daily_tasks, tierCfg.max_profit, vipReq.user_id);
      return { message: `Approved! ${vipReq.username} is now VIP ${targetVip}.` };
    }
    const upd = db.prepare("UPDATE vip_upgrade_requests SET status = 'rejected', admin_notes = ?, reviewed_by = ?, processed_at = ? WHERE id = ? AND status = 'pending'").run(notes || 'Requirements not verified', req.admin.username, now, vipReq.id);
    if (upd.changes !== 1) return { errorStatus: 400, message: 'Already processed.' };
    return { message: `VIP upgrade request for ${vipReq.username} rejected.` };
  });

  if (outcome.errorStatus) return res.status(outcome.errorStatus).json({ success: false, message: outcome.message });
  res.json({ success: true, message: outcome.message });
});

// Adjust tasks & max profit
app.post('/api/admin/users/:id/update-tasks', adminAuthMiddleware, requireRole('superadmin', 'manager', 'agent', 'operations'), (req, res) => {
  const { completed_tasks, max_daily_tasks, max_profit, tasks_allowed, reset_cycle_profit } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ success: false, message: 'User not found.' });
  if (!canAdminAccessUser(req.admin, user)) return res.status(403).json({ success: false, message: 'Access denied.' });

  const completed = completed_tasks !== undefined ? parseInt(completed_tasks, 10) : user.completed_tasks;
  const max = max_daily_tasks !== undefined ? parseInt(max_daily_tasks, 10) : user.max_daily_tasks;
  const profit = max_profit !== undefined ? parseFloat(max_profit) : (user.max_profit || 10.00);
  const resetCycle = !!reset_cycle_profit || completed === 0;

  if (resetCycle) {
    db.prepare('UPDATE users SET completed_tasks = ?, max_daily_tasks = ?, max_profit = ?, cycle_profit = 0.00 WHERE id = ?').run(completed, max, profit, user.id);
  } else {
    db.prepare('UPDATE users SET completed_tasks = ?, max_daily_tasks = ?, max_profit = ? WHERE id = ?').run(completed, max, profit, user.id);
  }
  if (tasks_allowed !== undefined) {
    db.prepare('UPDATE users SET tasks_allowed = ? WHERE id = ?').run(parseInt(tasks_allowed, 10), user.id);
  }
  res.json({ success: true, message: `Updated tasks for ${user.username}: ${completed}/${max} (Max Profit: ${profit} USDT)` });
});

// Toggle user status (freeze/unfreeze)
app.post('/api/admin/users/:id/toggle-status', adminAuthMiddleware, requireRole('superadmin', 'manager', 'agent', 'operations'), (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ success: false, message: 'User not found.' });
  if (!canAdminAccessUser(req.admin, user)) return res.status(403).json({ success: false, message: 'Access denied.' });

  const newStatus = user.status === 'active' ? 'suspended' : 'active';
  db.prepare('UPDATE users SET status = ? WHERE id = ?').run(newStatus, user.id);

  res.json({ success: true, message: `User ${user.username} is now ${newStatus}.` });
});

// Toggle user tasks permission (Start / Stop Tasks)
app.post('/api/admin/users/:id/toggle-tasks', adminAuthMiddleware, requireRole('superadmin', 'manager', 'agent', 'operations'), (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ success: false, message: 'User not found.' });
  if (!canAdminAccessUser(req.admin, user)) return res.status(403).json({ success: false, message: 'Access denied.' });

  const newTasksAllowed = (user.tasks_allowed === 1 || user.tasks_allowed === null) ? 0 : 1;
  db.prepare('UPDATE users SET tasks_allowed = ? WHERE id = ?').run(newTasksAllowed, user.id);

  res.json({
    success: true,
    tasks_allowed: newTasksAllowed,
    message: newTasksAllowed ? `Task matching enabled for ${user.username}.` : `Task matching paused for ${user.username}.`
  });
});

// INJECT LUCKY ORDER / SCHEDULED MINUS TRIGGER TO SPECIFIC USER
app.post('/api/admin/users/:id/inject-lucky-order', adminAuthMiddleware, requireRole('superadmin', 'manager', 'agent', 'operations'), (req, res) => {
  const { trigger_type, target_task_number, amount, expected_return, minus_amount, product_name, product_image } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ success: false, message: 'User not found.' });
  if (!canAdminAccessUser(req.admin, user)) return res.status(403).json({ success: false, message: 'Access denied.' });

  const orderAmt = parseFloat(amount) || 315.72;
  const returnAmt = parseFloat(expected_return) || 18.94;
  const minusAmt = parseFloat(minus_amount) || 0;
  const title = product_name || 'VIP Combination Smart Order Bundle';
  const img = product_image || 'https://images.unsplash.com/photo-1558002038-1055907df827?w=300&auto=format&fit=crop&q=80';
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO lucky_order_triggers (user_id, trigger_type, target_task_number, amount, expected_return, minus_amount, product_name, product_image, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `).run(
    user.id,
    trigger_type || 'next',
    parseInt(target_task_number || 0, 10),
    orderAmt,
    returnAmt,
    minusAmt,
    title,
    img,
    now
  );

  res.json({
    success: true,
    message: `Lucky Order injected for ${user.username}! Amount: ${orderAmt} USDT, Expected Return: ${returnAmt} USDT. Trigger: ${trigger_type === 'next' ? 'Next Click' : `Task #${target_task_number}`}.`
  });
});

// List Lucky Orders
app.get('/api/admin/lucky-orders', adminAuthMiddleware, requireRole('superadmin', 'manager', 'agent', 'operations'), (req, res) => {
  const list = db.prepare(`
    SELECT t.*, u.username, u.balance as user_balance, u.completed_tasks as user_completed,
           u.assigned_admin_id, u.assigned_admin_username, u.created_by_admin, u.invited_by
    FROM lucky_order_triggers t
    JOIN users u ON t.user_id = u.id
    ORDER BY t.id DESC
  `).all().filter(t => canAdminAccessUser(req.admin, t));
  res.json({ success: true, lucky_orders: list });
});

app.delete('/api/admin/lucky-orders/:id', adminAuthMiddleware, requireRole('superadmin', 'manager', 'agent', 'operations'), (req, res) => {
  const row = db.prepare(`
    SELECT t.id, u.assigned_admin_id, u.assigned_admin_username, u.created_by_admin, u.invited_by
    FROM lucky_order_triggers t
    JOIN users u ON t.user_id = u.id
    WHERE t.id = ?
  `).get(req.params.id);
  if (!row) return res.status(404).json({ success: false, message: 'Lucky order trigger not found.' });
  if (!canAdminAccessUser(req.admin, row)) return res.status(403).json({ success: false, message: 'Access denied.' });
  db.prepare('DELETE FROM lucky_order_triggers WHERE id = ?').run(req.params.id);
  res.json({ success: true, message: 'Lucky order trigger deleted.' });
});

// Admin Recharges
app.get('/api/admin/recharges', adminAuthMiddleware, requireRole('superadmin', 'finance', 'manager'), (req, res) => {
  const recharges = db.prepare(`
    SELECT r.*, u.username, u.balance as user_balance
    FROM recharges r
    JOIN users u ON r.user_id = u.id
    ORDER BY r.id DESC
  `).all();
  res.json({ success: true, recharges });
});

app.post('/api/admin/recharges/:id/process', adminAuthMiddleware, requireRole('superadmin', 'finance'), (req, res) => {
  const { action, notes } = req.body;
  const now = new Date().toISOString();

  const outcome = runTransaction(() => {
    const recharge = db.prepare('SELECT * FROM recharges WHERE id = ?').get(req.params.id);
    if (!recharge) return { errorStatus: 404, message: 'Recharge not found.' };
    if (recharge.status !== 'pending') return { errorStatus: 400, message: 'This recharge request has already been processed.' };

    if (action === 'approve') {
      const upd = db.prepare("UPDATE recharges SET status = 'approved', admin_notes = ?, processed_at = ? WHERE id = ? AND status = 'pending'").run(notes || 'Approved by admin', now, recharge.id);
      if (upd.changes !== 1) return { errorStatus: 400, message: 'Already processed.' };
      db.prepare('UPDATE users SET balance = ROUND(balance + ?, 2) WHERE id = ?').run(recharge.amount, recharge.user_id);
      return { message: `Deposit of ${recharge.amount} USDT approved and credited to user balance!` };
    }
    const upd = db.prepare("UPDATE recharges SET status = 'rejected', admin_notes = ?, processed_at = ? WHERE id = ? AND status = 'pending'").run(notes || 'Rejected by admin', now, recharge.id);
    if (upd.changes !== 1) return { errorStatus: 400, message: 'Already processed.' };
    return { message: 'Deposit request marked as rejected.' };
  });

  if (outcome.errorStatus) return res.status(outcome.errorStatus).json({ success: false, message: outcome.message });
  res.json({ success: true, message: outcome.message });
});

// Admin Withdrawals
app.get('/api/admin/withdrawals', adminAuthMiddleware, requireRole('superadmin', 'finance', 'manager'), (req, res) => {
  const withdrawals = db.prepare(`
    SELECT w.*, u.username, u.balance as user_balance
    FROM withdrawals w
    JOIN users u ON w.user_id = u.id
    ORDER BY w.id DESC
  `).all();
  res.json({ success: true, withdrawals });
});

app.post('/api/admin/withdrawals/:id/process', adminAuthMiddleware, requireRole('superadmin', 'finance'), (req, res) => {
  const { action, notes } = req.body;
  const now = new Date().toISOString();

  const outcome = runTransaction(() => {
    const withdraw = db.prepare('SELECT * FROM withdrawals WHERE id = ?').get(req.params.id);
    if (!withdraw) return { errorStatus: 404, message: 'Withdrawal not found.' };
    if (withdraw.status !== 'pending') return { errorStatus: 400, message: 'Already processed.' };

    if (action === 'approve') {
      const upd = db.prepare("UPDATE withdrawals SET status = 'approved', admin_notes = ?, processed_at = ? WHERE id = ? AND status = 'pending'").run(notes || 'Processed', now, withdraw.id);
      if (upd.changes !== 1) return { errorStatus: 400, message: 'Already processed.' };
      db.prepare('UPDATE users SET frozen_balance = ROUND(MAX(0, frozen_balance - ?), 2) WHERE id = ?').run(withdraw.amount, withdraw.user_id);
      return { message: `Withdrawal of ${withdraw.amount} USDT approved!` };
    }
    const upd = db.prepare("UPDATE withdrawals SET status = 'rejected', admin_notes = ?, processed_at = ? WHERE id = ? AND status = 'pending'").run(notes || 'Rejected', now, withdraw.id);
    if (upd.changes !== 1) return { errorStatus: 400, message: 'Already processed.' };
    db.prepare('UPDATE users SET balance = ROUND(balance + ?, 2), frozen_balance = ROUND(MAX(0, frozen_balance - ?), 2) WHERE id = ?').run(withdraw.amount, withdraw.amount, withdraw.user_id);
    return { message: `Withdrawal rejected. ${withdraw.amount} USDT returned to user available balance.` };
  });

  if (outcome.errorStatus) return res.status(outcome.errorStatus).json({ success: false, message: outcome.message });
  res.json({ success: true, message: outcome.message });
});

// Admin Products Catalog
app.get('/api/admin/products', adminAuthMiddleware, (req, res) => {
  const products = db.prepare('SELECT * FROM products ORDER BY id DESC').all();
  res.json({ success: true, products });
});

app.post('/api/admin/products', adminAuthMiddleware, requireRole('superadmin', 'manager', 'operations'), (req, res) => {
  const { name, price, commission_rate, image_url, category } = req.body;
  if (!name || !price) return res.status(400).json({ success: false, message: 'Name and price required.' });

  db.prepare(`
    INSERT INTO products (name, price, commission_rate, image_url, category)
    VALUES (?, ?, ?, ?, ?)
  `).run(name, parseFloat(price), parseFloat(commission_rate || 0.006), image_url || '', category || 'General');

  res.json({ success: true, message: 'Product added successfully!' });
});

app.delete('/api/admin/products/:id', adminAuthMiddleware, requireRole('superadmin', 'manager', 'operations'), (req, res) => {
  db.prepare('DELETE FROM products WHERE id = ?').run(req.params.id);
  res.json({ success: true, message: 'Product deleted.' });
});

// Admin System Settings
app.get('/api/admin/settings', adminAuthMiddleware, requireRole('superadmin'), (req, res) => {
  const rows = db.prepare('SELECT * FROM system_settings').all();
  const settings = {};
  for (const r of rows) settings[r.key] = r.value;
  res.json({ success: true, settings });
});

app.post('/api/admin/settings', adminAuthMiddleware, requireRole('superadmin'), (req, res) => {
  const { settings } = req.body;
  if (!settings || typeof settings !== 'object') {
    return res.status(400).json({ success: false, message: 'Invalid settings object.' });
  }

  const upsert = db.prepare('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(settings)) {
    upsert.run(k, String(v));
  }

  res.json({ success: true, message: 'System settings updated successfully!' });
});

function clearUploadedProofs() {
  try {
    if (!fs.existsSync(uploadDir)) return 0;
    let removed = 0;
    for (const entry of fs.readdirSync(uploadDir)) {
      if (entry.startsWith('.')) continue;
      const fullPath = path.join(uploadDir, entry);
      const stat = fs.statSync(fullPath);
      if (stat.isFile()) {
        fs.unlinkSync(fullPath);
        removed++;
      }
    }
    return removed;
  } catch (err) {
    console.error('Upload cleanup warning:', err.message);
    return 0;
  }
}

const VALID_RESET_AREAS = new Set([
  'orders',
  'user_counters',
  'recharges',
  'withdrawals',
  'lucky_orders',
  'vip_requests',
  'user_vip_tiers',
  'invite_codes',
  'users',
  'admins',
  'products',
  'settings'
]);

function resetSqliteSequences(tableNames) {
  try {
    const stmt = db.prepare('DELETE FROM sqlite_sequence WHERE name = ?');
    for (const name of tableNames) {
      stmt.run(name);
    }
  } catch (_) {}
}

// Superadmin Master & Selective Factory Reset
app.post('/api/admin/reset', adminAuthMiddleware, requireRole('superadmin'), (req, res) => {
  const {
    mode = 'selective',
    areas = [],
    confirm_phrase = '',
    confirm_password = '',
    reset_subadmins = false
  } = req.body || {};

  if (!confirm_password || typeof confirm_password !== 'string') {
    return res.status(400).json({ success: false, message: 'Superadmin password is required to authorize a reset.' });
  }

  const adminRow = db.prepare('SELECT id, username, password_hash FROM admins WHERE id = ?').get(req.admin.id);
  if (!adminRow || !bcrypt.compareSync(confirm_password, adminRow.password_hash)) {
    return res.status(403).json({ success: false, message: 'Invalid superadmin password. Reset aborted.' });
  }

  if (mode === 'full') {
    if (String(confirm_phrase || '').trim().toUpperCase() !== 'RESET') {
      return res.status(400).json({ success: false, message: 'Please type RESET to confirm a full site and database reset.' });
    }

    const summary = runTransaction(() => {
      const items = [];
      db.exec(`
        DELETE FROM vip_upgrade_requests;
        DELETE FROM lucky_order_triggers;
        DELETE FROM orders;
        DELETE FROM recharges;
        DELETE FROM withdrawals;
        DELETE FROM admin_invite_codes;
        DELETE FROM users;
      `);
      items.push('Cleared all users, orders, recharges, withdrawals, lucky order triggers, VIP requests, and invite codes');

      if (reset_subadmins) {
        const admDel = db.prepare("DELETE FROM admins WHERE id != ? AND LOWER(username) != 'admin'").run(req.admin.id);
        items.push(`Removed ${admDel.changes} created sub-admin/agent account(s) (primary superadmin kept)`);
      }

      seedDefaultProducts(true);
      items.push('Restored original default product catalog');

      seedDefaultSettings(true);
      items.push('Restored original platform & VIP settings');

      resetSqliteSequences([
        'users',
        'orders',
        'lucky_order_triggers',
        'recharges',
        'withdrawals',
        'admin_invite_codes',
        'vip_upgrade_requests',
        'products'
      ]);

      return items;
    });

    const removedFiles = clearUploadedProofs();
    if (removedFiles > 0) {
      summary.push(`Deleted ${removedFiles} uploaded deposit voucher image(s)`);
    }

    return res.json({
      success: true,
      mode: 'full',
      message: 'Full site and database reset completed. Platform restored to original factory form.',
      reset_summary: summary
    });
  }

  if (mode !== 'selective') {
    return res.status(400).json({ success: false, message: 'Invalid reset mode.' });
  }

  const requestedAreas = Array.isArray(areas)
    ? [...new Set(areas.map(a => String(a || '').trim()).filter(a => VALID_RESET_AREAS.has(a)))]
    : [];

  if (requestedAreas.length === 0) {
    return res.status(400).json({ success: false, message: 'Please select at least one area to reset.' });
  }

  const areaSet = new Set(requestedAreas);
  const summary = runTransaction(() => {
    const items = [];
    const seqToReset = [];

    if (areaSet.has('settings')) {
      seedDefaultSettings(true);
      items.push('Restored original platform & VIP system settings');
    }

    if (areaSet.has('products')) {
      seedDefaultProducts(true);
      seqToReset.push('products');
      items.push('Restored original default product catalog');
    }

    if (areaSet.has('admins')) {
      const admDel = db.prepare("DELETE FROM admins WHERE id != ? AND LOWER(username) != 'admin'").run(req.admin.id);
      db.prepare('UPDATE users SET assigned_admin_id = NULL, assigned_admin_username = NULL WHERE assigned_admin_id IS NOT NULL AND assigned_admin_id NOT IN (SELECT id FROM admins)').run();
      items.push(`Removed ${admDel.changes} sub-admin/agent account(s) (primary superadmin preserved)`);
    }

    if (areaSet.has('users')) {
      db.exec(`
        DELETE FROM vip_upgrade_requests;
        DELETE FROM lucky_order_triggers;
        DELETE FROM orders;
        DELETE FROM recharges;
        DELETE FROM withdrawals;
        DELETE FROM users;
      `);
      seqToReset.push('users', 'orders', 'lucky_order_triggers', 'recharges', 'withdrawals', 'vip_upgrade_requests');
      items.push('Deleted all client users and their linked orders, deposits, withdrawals, and requests');
    } else {
      if (areaSet.has('orders')) {
        db.exec('DELETE FROM orders;');
        db.exec('UPDATE users SET completed_tasks = 0, cycle_profit = 0.00;');
        seqToReset.push('orders');
        items.push('Cleared all orders & reset user daily task progress');
      }

      if (areaSet.has('user_counters')) {
        db.exec('UPDATE users SET completed_tasks = 0, cycle_profit = 0.00, team_commission_unclaimed = 0.00;');
        items.push('Reset all users daily task counts, cycle profits, and unclaimed team commissions');
      }

      if (areaSet.has('recharges')) {
        db.exec('DELETE FROM recharges;');
        seqToReset.push('recharges');
        items.push('Cleared all recharge deposit records');
      }

      if (areaSet.has('withdrawals')) {
        db.exec('DELETE FROM withdrawals;');
        db.exec('UPDATE users SET frozen_balance = 0.00;');
        seqToReset.push('withdrawals');
        items.push('Cleared all withdrawal records & reset frozen balances');
      }

      if (areaSet.has('lucky_orders')) {
        db.exec('DELETE FROM lucky_order_triggers;');
        seqToReset.push('lucky_order_triggers');
        items.push('Cleared all lucky order / minus triggers');
      }

      if (areaSet.has('vip_requests')) {
        db.exec('DELETE FROM vip_upgrade_requests;');
        seqToReset.push('vip_upgrade_requests');
        items.push('Cleared all VIP upgrade requests');
      }

      if (areaSet.has('user_vip_tiers')) {
        const defTasks = parseInt(getSetting('default_daily_tasks', DEFAULT_SYSTEM_SETTINGS.default_daily_tasks), 10) || 60;
        const defMaxProfit = parseFloat(getSetting('default_max_profit', DEFAULT_SYSTEM_SETTINGS.default_max_profit)) || 10.00;
        db.prepare('UPDATE users SET vip_level = 1, max_daily_tasks = ?, max_profit = ?').run(defTasks, defMaxProfit);
        items.push(`Reset all users back to VIP 1 (${defTasks} daily tasks, $${defMaxProfit.toFixed(2)} max profit)`);
      }
    }

    if (areaSet.has('invite_codes')) {
      db.exec('DELETE FROM admin_invite_codes;');
      seqToReset.push('admin_invite_codes');
      items.push('Cleared all admin invite & VIP promo codes');
    }

    if (seqToReset.length > 0) {
      resetSqliteSequences([...new Set(seqToReset)]);
    }

    return items;
  });

  if (areaSet.has('recharges') || areaSet.has('users')) {
    const removedFiles = clearUploadedProofs();
    if (removedFiles > 0) {
      summary.push(`Deleted ${removedFiles} uploaded deposit voucher image(s)`);
    }
  }

  return res.json({
    success: true,
    mode: 'selective',
    areas: requestedAreas,
    message: `Successfully reset ${requestedAreas.length} selected area(s).`,
    reset_summary: summary
  });
});

// Dynamic Admin Secret Route Handling
app.get('/secret-admin-portal-xyz', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin-portal.html'));
});

// Allow customizable secret route if changed by admin
app.use((req, res, next) => {
  const currentSecret = getSetting('admin_secret_path', '/secret-admin-portal-xyz');
  if (req.path === currentSecret) {
    return res.sendFile(path.join(__dirname, 'public', 'admin-portal.html'));
  }
  next();
});

// Unmatched /api/* routes return JSON 404
app.use('/api', (req, res) => {
  res.status(404).json({ success: false, message: 'API endpoint not found.' });
});

// Catch-all for SPA client routing
app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Global error handler (including multer upload validation errors)
app.use((err, req, res, next) => {
  console.error('Unhandled server error:', err);
  if (err && (err.name === 'MulterError' || (err.message && err.message.includes('receipt images')))) {
    return res.status(400).json({ success: false, message: err.message });
  }
  res.status(500).json({ success: false, message: 'Internal server error.' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Review Robot Server running on http://0.0.0.0:${PORT}`);
  console.log(`Hidden Admin Portal accessible at: http://0.0.0.0:${PORT}${getSetting('admin_secret_path', '/secret-admin-portal-xyz')}`);
});
