<?php
// ====================================================================
// REVIEW ROBOT - UNIVERSAL SHARED HOSTING API BACKEND (PHP 8.4 + SQLite)
// Zero-daemon, runs natively on Apache/cPanel shared hosting out of the box
// ====================================================================

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

// --------------------------------------------------------------------
// 1. DATABASE CONNECTION & INITIALIZATION
// --------------------------------------------------------------------
$dbPath = __DIR__ . '/platform.db';
$db = new PDO('sqlite:' . $dbPath);
$db->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
$db->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);

// Initialize Tables
$db->exec("
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        withdrawal_pin TEXT NOT NULL DEFAULT '',
        invite_code TEXT UNIQUE NOT NULL,
        invited_by TEXT,
        balance REAL DEFAULT 0.00,
        frozen_balance REAL DEFAULT 0.00,
        team_commission_unclaimed REAL DEFAULT 0.00,
        completed_tasks INTEGER DEFAULT 0,
        max_daily_tasks INTEGER DEFAULT 60,
        max_profit REAL DEFAULT 10.00,
        cycle_profit REAL DEFAULT 0.00,
        vip_level INTEGER DEFAULT 1,
        trc20_address TEXT DEFAULT '',
        status TEXT DEFAULT 'active',
        created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        price REAL NOT NULL,
        commission_rate REAL DEFAULT 0.006,
        image_url TEXT NOT NULL,
        category TEXT DEFAULT 'Electronics'
    );

    CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_no TEXT UNIQUE NOT NULL,
        user_id INTEGER NOT NULL,
        product_id INTEGER,
        product_name TEXT NOT NULL,
        product_image TEXT NOT NULL,
        amount REAL NOT NULL,
        commission REAL NOT NULL,
        status TEXT DEFAULT 'completed',
        is_lucky_order INTEGER DEFAULT 0,
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS lucky_order_triggers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        trigger_type TEXT DEFAULT 'next',
        target_task_number INTEGER,
        amount REAL NOT NULL,
        expected_return REAL NOT NULL,
        product_name TEXT,
        is_active INTEGER DEFAULT 1,
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS recharges (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        amount REAL NOT NULL,
        txid TEXT,
        proof_image TEXT,
        status TEXT DEFAULT 'pending',
        admin_notes TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        processed_at TEXT,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS withdrawals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        amount REAL NOT NULL,
        trc20_address TEXT NOT NULL,
        fee REAL DEFAULT 0.0,
        actual_amount REAL NOT NULL,
        status TEXT DEFAULT 'pending',
        admin_notes TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        processed_at TEXT,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS system_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admins (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT DEFAULT 'superadmin',
        created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_invite_codes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT UNIQUE NOT NULL,
        bonus_balance REAL DEFAULT 200.00,
        max_uses INTEGER DEFAULT 1,
        used_count INTEGER DEFAULT 0,
        vip_level INTEGER DEFAULT 1,
        status TEXT DEFAULT 'active',
        created_by TEXT DEFAULT 'admin',
        created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vip_upgrade_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        current_vip INTEGER NOT NULL DEFAULT 1,
        requested_vip INTEGER NOT NULL DEFAULT 2,
        user_balance REAL DEFAULT 0.00,
        user_completed_orders INTEGER DEFAULT 0,
        user_referrals INTEGER DEFAULT 0,
        status TEXT DEFAULT 'pending',
        admin_notes TEXT DEFAULT '',
        reviewed_by TEXT DEFAULT NULL,
        created_at TEXT NOT NULL,
        processed_at TEXT DEFAULT NULL,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    );
");

// Migration: Ensure role column in admins
try {
    $db->exec("ALTER TABLE admins ADD COLUMN role TEXT DEFAULT 'superadmin';");
} catch (Exception $e) {}

// Migration: Ensure max_profit, cycle_profit, tasks_allowed exist in users table
try {
    $db->exec("ALTER TABLE users ADD COLUMN max_profit REAL DEFAULT 10.00;");
} catch (Exception $e) {}
try {
    $db->exec("ALTER TABLE users ADD COLUMN cycle_profit REAL DEFAULT 0.00;");
} catch (Exception $e) {}
try {
    $db->exec("ALTER TABLE users ADD COLUMN tasks_allowed INTEGER DEFAULT 1;");
} catch (Exception $e) {}
try {
    $db->exec("ALTER TABLE users ADD COLUMN bound_partner_id INTEGER DEFAULT NULL;");
} catch (Exception $e) {}
try {
    $db->exec("ALTER TABLE users ADD COLUMN bound_partner_username TEXT DEFAULT NULL;");
} catch (Exception $e) {}
try {
    $db->exec("ALTER TABLE users ADD COLUMN partner_bound_at TEXT DEFAULT NULL;");
} catch (Exception $e) {}
try {
    $db->exec("ALTER TABLE users ADD COLUMN assigned_admin_id INTEGER DEFAULT NULL;");
} catch (Exception $e) {}
try {
    $db->exec("ALTER TABLE users ADD COLUMN assigned_admin_username TEXT DEFAULT NULL;");
} catch (Exception $e) {}
try {
    $db->exec("ALTER TABLE users ADD COLUMN created_by_admin TEXT DEFAULT NULL;");
} catch (Exception $e) {}

// Migration: Ensure lucky_order_triggers has trigger_type, target_task_number, minus_amount
try {
    $db->exec("ALTER TABLE lucky_order_triggers ADD COLUMN trigger_type TEXT DEFAULT 'next';");
} catch (Exception $e) {}
try {
    $db->exec("ALTER TABLE lucky_order_triggers ADD COLUMN target_task_number INTEGER;");
} catch (Exception $e) {}
try {
    $db->exec("ALTER TABLE lucky_order_triggers ADD COLUMN minus_amount REAL DEFAULT 0;");
} catch (Exception $e) {}

// Seed Defaults Settings
$defaults = [
    'platform_name' => 'Review Robot - xinmingzhi',
    'trc20_deposit_address' => 'TReaAUXRkicHL95Sangr5Bus3Fje7iq48s',
    'min_deposit' => '20',
    'max_deposit' => '100000',
    'min_withdraw' => '30',
    'max_withdraw' => '50000',
    'default_commission_rate' => '0.006',
    'default_daily_tasks' => '60',
    'default_max_profit' => '10.00',
    'customer_service_url' => 'https://t.me/review_robot_support',
    'admin_secret_path' => '/secret-admin-portal-xyz',
    'referral_commission_l1' => '0.16',
    'referral_commission_l2' => '0.08',
    'referral_commission_l3' => '0.04',
    'vip2_min_balance' => '500',
    'vip2_min_orders' => '60',
    'vip2_min_referrals' => '2',
    'vip2_daily_tasks' => '70',
    'vip2_commission_rate' => '0.008',
    'vip2_max_profit' => '20.00',
    'vip2_require_approval' => '1'
];
$stmtCheckSetting = $db->prepare("SELECT value FROM system_settings WHERE key = ?");
$stmtInsertSetting = $db->prepare("INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)");
foreach ($defaults as $k => $v) {
    $stmtCheckSetting->execute([$k]);
    if (!$stmtCheckSetting->fetch()) {
        $stmtInsertSetting->execute([$k, $v]);
    }
}

// Bootstrap initial superadmin ONLY when admins table is empty (never overwrite existing passwords)
$now = date('Y-m-d H:i:s');
$adminCount = $db->query("SELECT COUNT(*) FROM admins")->fetchColumn();
if ($adminCount == 0) {
    $initialPass = getenv('ADMIN_INITIAL_PASSWORD') ?: 'Admin@2026!Master';
    $insertAdmin = $db->prepare("INSERT INTO admins (username, password_hash, role, created_at) VALUES (?, ?, ?, ?)");
    $insertAdmin->execute(['admin', password_hash($initialPass, PASSWORD_BCRYPT), 'superadmin', $now]);
}

// Ensure previously auto-seeded demo account is removed in production
$db->prepare("DELETE FROM users WHERE username = 'demo_user' AND invite_code = 'VIP6688'")->execute();

// Seed Latest Products (Ensures at least 70+ high-end tech & premium products in catalog)
$prodCount = $db->query("SELECT COUNT(*) FROM products")->fetchColumn();
if ($prodCount < 75) {
    $products = [
        // 1. Smartphones & Foldables
        ['Apple iPhone 16 Pro Max 1TB Desert Titanium', 1599.00, 0.006, 'https://images.unsplash.com/photo-1510557880182-3d4d3cba35a5?w=300', 'Smartphones'],
        ['Apple iPhone 16 Pro 512GB Natural Titanium', 1299.00, 0.006, 'https://images.unsplash.com/photo-1592750475338-74b7b21085ab?w=300', 'Smartphones'],
        ['Apple iPhone 16 Plus 256GB Ultramarine', 999.00, 0.006, 'https://images.unsplash.com/photo-1510557880182-3d4d3cba35a5?w=300', 'Smartphones'],
        ['Apple iPhone 16 128GB Teal with Camera Control', 799.00, 0.006, 'https://images.unsplash.com/photo-1592750475338-74b7b21085ab?w=300', 'Smartphones'],
        ['Samsung Galaxy S24 Ultra 1TB Titanium Black with Galaxy AI', 1659.00, 0.006, 'https://images.unsplash.com/photo-1610945265064-0e34e5519bbf?w=300', 'Smartphones'],
        ['Samsung Galaxy S24 Ultra 512GB Titanium Gray with S-Pen', 1299.99, 0.006, 'https://images.unsplash.com/photo-1610945265064-0e34e5519bbf?w=300', 'Smartphones'],
        ['Samsung Galaxy S24+ 256GB Cobalt Violet', 999.99, 0.006, 'https://images.unsplash.com/photo-1610945265064-0e34e5519bbf?w=300', 'Smartphones'],
        ['Samsung Galaxy Z Fold6 512GB AI Foldable Crafted Black', 1899.99, 0.006, 'https://images.unsplash.com/photo-1580910051074-3eb694886505?w=300', 'Smartphones'],
        ['Samsung Galaxy Z Flip6 256GB Mint Pocket Smartphone', 1099.99, 0.006, 'https://images.unsplash.com/photo-1580910051074-3eb694886505?w=300', 'Smartphones'],
        ['Google Pixel 9 Pro XL 512GB Tensor G4 Hazel', 1199.00, 0.006, 'https://images.unsplash.com/photo-1598327105666-5b89351aff97?w=300', 'Smartphones'],
        ['Google Pixel 9 Pro Fold 256GB Obsidian', 1799.00, 0.006, 'https://images.unsplash.com/photo-1598327105666-5b89351aff97?w=300', 'Smartphones'],
        ['Google Pixel 9 128GB AI Camera Porcelain', 799.00, 0.006, 'https://images.unsplash.com/photo-1598327105666-5b89351aff97?w=300', 'Smartphones'],
        ['Xiaomi 14 Ultra 512GB Leica Quad Camera Edition', 1499.00, 0.006, 'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?w=300', 'Smartphones'],
        ['OnePlus 12 512GB Hasselblad Camera Emerald Green', 899.99, 0.006, 'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?w=300', 'Smartphones'],
        ['Sony Xperia 1 VI 4K HDR OLED Telephoto Smartphone', 1399.00, 0.006, 'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?w=300', 'Smartphones'],

        // 2. High-End Laptops & Ultrabooks
        ['Apple MacBook Pro 16" M3 Max 64GB Unified Memory 1TB SSD Space Black', 3499.00, 0.006, 'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?w=300', 'Laptops & Computers'],
        ['Apple MacBook Pro 14" M3 Pro 36GB Memory 512GB SSD Silver', 2399.00, 0.006, 'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?w=300', 'Laptops & Computers'],
        ['Apple MacBook Air 15" M3 Chip 16GB Unified Memory 512GB SSD Midnight', 1499.00, 0.006, 'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?w=300', 'Laptops & Computers'],
        ['Apple MacBook Air 13" M3 Chip 16GB Memory 256GB SSD Starlight', 1099.00, 0.006, 'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?w=300', 'Laptops & Computers'],
        ['ASUS ROG Zephyrus G16 OLED Intel Core Ultra 9 RTX 4090 Gaming Laptop', 3299.99, 0.006, 'https://images.unsplash.com/photo-1603302576837-37561b2e2302?w=300', 'Laptops & Computers'],
        ['Razer Blade 16 Dual-Mode Mini-LED Intel i9 RTX 4080 Gaming Laptop', 3599.99, 0.006, 'https://images.unsplash.com/photo-1588872657578-7efd1f1555ed?w=300', 'Laptops & Computers'],
        ['Dell XPS 16 4K OLED Intel Core Ultra 9 32GB RAM RTX 4070', 2899.00, 0.006, 'https://images.unsplash.com/photo-1593642632823-8f785ba67e45?w=300', 'Laptops & Computers'],
        ['Lenovo Legion Pro 7i Gen 9 Intel Core i9 RTX 4090 32GB RAM', 2999.99, 0.006, 'https://images.unsplash.com/photo-1603302576837-37561b2e2302?w=300', 'Laptops & Computers'],
        ['Microsoft Surface Laptop 7 Copilot+ Snapdragon X Elite 32GB 1TB', 1599.99, 0.006, 'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?w=300', 'Laptops & Computers'],
        ['Alienware m18 R2 18" QHD+ 165Hz Intel Core i9 RTX 4090 64GB RAM', 3799.99, 0.006, 'https://images.unsplash.com/photo-1588872657578-7efd1f1555ed?w=300', 'Laptops & Computers'],
        ['ASUS Zenbook Duo Dual 14" 3K OLED 120Hz Touchscreens Core Ultra 9', 1699.99, 0.006, 'https://images.unsplash.com/photo-1593642632823-8f785ba67e45?w=300', 'Laptops & Computers'],
        ['HP Spectre x360 16" 2-in-1 4K OLED Touch Laptop Intel Core Ultra 7', 1999.99, 0.006, 'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?w=300', 'Laptops & Computers'],

        // 3. Tablets, Spatial Computing & VR
        ['Apple Vision Pro 512GB Spatial Computer & Solo Knit Band', 3699.00, 0.006, 'https://images.unsplash.com/photo-1593508512255-86ab42a8e620?w=300', 'Virtual Reality'],
        ['Apple iPad Pro 13" M4 Ultra Retina XDR OLED 1TB Nano-Texture Glass', 1999.00, 0.006, 'https://images.unsplash.com/photo-1544244015-0df4b3ffc6b0?w=300', 'Computers & Tablets'],
        ['Apple iPad Pro 11" M4 OLED Display 512GB Space Black', 1199.00, 0.006, 'https://images.unsplash.com/photo-1544244015-0df4b3ffc6b0?w=300', 'Computers & Tablets'],
        ['Apple iPad Air 13" M2 Liquid Retina Display 256GB Starlight', 899.00, 0.006, 'https://images.unsplash.com/photo-1544244015-0df4b3ffc6b0?w=300', 'Computers & Tablets'],
        ['Samsung Galaxy Tab S9 Ultra 14.6" Dynamic AMOLED 2X 512GB S-Pen', 1319.99, 0.006, 'https://images.unsplash.com/photo-1544244015-0df4b3ffc6b0?w=300', 'Computers & Tablets'],
        ['Microsoft Surface Pro 11 OLED Copilot+ PC Snapdragon X Elite', 1499.99, 0.006, 'https://images.unsplash.com/photo-1544244015-0df4b3ffc6b0?w=300', 'Computers & Tablets'],
        ['reMarkable 2 Paper Tablet with Marker Plus & Book Folio Brown Leather', 499.00, 0.006, 'https://images.unsplash.com/photo-1544244015-0df4b3ffc6b0?w=300', 'Computers & Tablets'],
        ['Meta Quest 3 512GB Breakthrough Mixed Reality All-in-One Headset', 649.99, 0.006, 'https://images.unsplash.com/photo-1593508512255-86ab42a8e620?w=300', 'Virtual Reality'],
        ['PlayStation VR2 Headset Horizon Call of the Mountain Bundle', 599.99, 0.006, 'https://images.unsplash.com/photo-1622979135225-d2ba269bc1df?w=300', 'Virtual Reality'],
        ['HTC Vive XR Elite All-in-One Convertible VR/MR Headset', 1099.00, 0.006, 'https://images.unsplash.com/photo-1622979135225-d2ba269bc1df?w=300', 'Virtual Reality'],

        // 4. Gaming Consoles & Handhelds
        ['Sony PlayStation 5 Pro Console 2TB SSD with DualSense Controller', 699.99, 0.006, 'https://images.unsplash.com/photo-1606813907291-d86efa9b94db?w=300', 'Gaming Consoles'],
        ['Sony PlayStation 5 Slim Digital Edition 1TB SSD', 449.99, 0.006, 'https://images.unsplash.com/photo-1606813907291-d86efa9b94db?w=300', 'Gaming Consoles'],
        ['PlayStation Portal Remote Player for PS5 Console 8" LCD 1080p', 199.99, 0.006, 'https://images.unsplash.com/photo-1606813907291-d86efa9b94db?w=300', 'Gaming Consoles'],
        ['Microsoft Xbox Series X 2TB SSD Galaxy Black Special Edition', 599.99, 0.006, 'https://images.unsplash.com/photo-1606813907291-d86efa9b94db?w=300', 'Gaming Consoles'],
        ['ASUS ROG Ally X 7" 120Hz FHD Handheld Gaming Console 24GB RAM 1TB SSD', 799.99, 0.006, 'https://images.unsplash.com/photo-1550745165-9bc0b252726f?w=300', 'Gaming Consoles'],
        ['Valve Steam Deck OLED 1TB High-End Anti-Glare Glass Gaming Console', 649.00, 0.006, 'https://images.unsplash.com/photo-1550745165-9bc0b252726f?w=300', 'Gaming Consoles'],
        ['Lenovo Legion Go 8.8" QHD+ 144Hz Gaming Handheld 16GB 512GB SSD', 699.99, 0.006, 'https://images.unsplash.com/photo-1550745165-9bc0b252726f?w=300', 'Gaming Consoles'],
        ['Nintendo Switch - OLED Model Mario Red Special Edition', 349.99, 0.006, 'https://images.unsplash.com/photo-1578303512597-81e6cc155b3e?w=300', 'Gaming Consoles'],

        // 5. Audiophile, Headphones & Sound
        ['Apple AirPods Max Wireless Over-Ear Headphones ANC Space Gray', 549.00, 0.006, 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=300', 'Audio & Headphones'],
        ['Sony WH-1000XM5 Wireless Industry-Leading Noise-Canceling Headphones', 398.00, 0.006, 'https://images.unsplash.com/photo-1583394838336-acd977736f90?w=300', 'Audio & Headphones'],
        ['Bose QuietComfort Ultra Wireless Noise-Cancelling Spatial Headphones', 429.00, 0.006, 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=300', 'Audio & Headphones'],
        ['Sennheiser Momentum 4 Wireless Audiophile Headphones 60hr Battery', 379.95, 0.006, 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=300', 'Audio & Headphones'],
        ['Bowers & Wilkins Px8 Flagship Wireless Active Noise Canceling Headphones', 699.00, 0.006, 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=300', 'Audio & Headphones'],
        ['Bang & Olufsen Beoplay H95 Master-Crafted Luxury Over-Ear Headphones', 999.00, 0.006, 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=300', 'Audio & Headphones'],
        ['Apple AirPods Pro 2 with USB-C MagSafe Case and Active Noise Cancellation', 249.00, 0.006, 'https://images.unsplash.com/photo-1572569511254-d8f925fe2cbb?w=300', 'Audio & Headphones'],
        ['Sony WF-1000XM5 Truly Wireless Noise Canceling Earbuds Platinum Silver', 299.99, 0.006, 'https://images.unsplash.com/photo-1572569511254-d8f925fe2cbb?w=300', 'Audio & Headphones'],
        ['Devialet Gemini II True Wireless Luxury Noise-Canceling Earbuds', 449.00, 0.006, 'https://images.unsplash.com/photo-1572569511254-d8f925fe2cbb?w=300', 'Audio & Headphones'],
        ['Shure SM7B Cardioid Dynamic Studio Vocal Microphone', 399.00, 0.006, 'https://images.unsplash.com/photo-1590602847861-f357a9332bbc?w=300', 'Audio & Headphones'],
        ['Bang & Olufsen Beosound Stage Dolby Atmos Luxury Soundbar Bronze Tone', 2199.00, 0.006, 'https://images.unsplash.com/photo-1545454675-3531b543be5d?w=300', 'Audio & Headphones'],
        ['Devialet Phantom I 108dB High-Fidelity Wireless Speaker Opéra de Paris', 3200.00, 0.006, 'https://images.unsplash.com/photo-1545454675-3531b543be5d?w=300', 'Audio & Headphones'],

        // 6. Smartwatches & Luxury Wearables
        ['Apple Watch Ultra 2 GPS + Cellular 49mm Titanium Case Orange Ocean Band', 799.00, 0.006, 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=300', 'Wearables & Watches'],
        ['Apple Watch Series 10 GPS + Cellular 46mm Slate Titanium Link Bracelet', 749.00, 0.006, 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=300', 'Wearables & Watches'],
        ['Samsung Galaxy Watch Ultra 47mm LTE Titanium Gray with Marine Band', 649.99, 0.006, 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=300', 'Wearables & Watches'],
        ['Garmin Fenix 8 Solar Sapphire Multisport GPS Smartwatch Titanium 51mm', 1099.99, 0.006, 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=300', 'Wearables & Watches'],
        ['Garmin MARQ Gen 2 Aviator Luxury Modern Tool Smartwatch Titanium', 2400.00, 0.006, 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=300', 'Wearables & Watches'],
        ['TAG Heuer Connected Calibre E4 45mm Titanium Luxury Smartwatch', 1800.00, 0.006, 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=300', 'Wearables & Watches'],
        ['Oura Ring Gen 3 Horizon Titanium Smart Health Fitness Ring', 449.00, 0.006, 'https://images.unsplash.com/photo-1605100804763-247f67b3557e?w=300', 'Wearables & Watches'],

        // 7. Cameras, Cinematography & Drones
        ['Sony Alpha 7 IV Full-Frame Mirrorless Camera Body 33MP 4K 60p', 2498.00, 0.006, 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=300', 'Drones & Cameras'],
        ['Canon EOS R5 Mark II Full-Frame Mirrorless Camera Body 45MP 8K RAW', 4299.00, 0.006, 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=300', 'Drones & Cameras'],
        ['Fujifilm X100VI Digital Compact Camera 40.2MP Silver Edition', 1599.99, 0.006, 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=300', 'Drones & Cameras'],
        ['Leica Q3 Full-Frame Compact Camera with Summilux 28mm f/1.7 Lens', 5995.00, 0.006, 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=300', 'Drones & Cameras'],
        ['Hasselblad X2D 100C 100MP Medium Format Mirrorless Camera', 8199.00, 0.006, 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=300', 'Drones & Cameras'],
        ['DJI Inspire 3 Professional Full-Frame 8K Cinema Drone System', 16499.00, 0.006, 'https://images.unsplash.com/photo-1508614589041-895b88991e3e?w=300', 'Drones & Cameras'],
        ['DJI Mavic 3 Pro Cine Drone with Triple Hasselblad Camera System', 3899.00, 0.006, 'https://images.unsplash.com/photo-1508614589041-895b88991e3e?w=300', 'Drones & Cameras'],
        ['DJI Mini 4 Pro Fly More Combo Plus with RC 2 4K HDR Drone', 1099.00, 0.006, 'https://images.unsplash.com/photo-1508614589041-895b88991e3e?w=300', 'Drones & Cameras'],
        ['DJI Osmo Pocket 3 Creator Combo 1-Inch CMOS 4K 120fps Vlog Camera', 669.00, 0.006, 'https://images.unsplash.com/photo-1526170375885-4d8ecf77b99f?w=300', 'Drones & Cameras'],
        ['GoPro HERO13 Black Creator Edition 5.3K 60fps Video Bundle', 599.99, 0.006, 'https://images.unsplash.com/photo-1526170375885-4d8ecf77b99f?w=300', 'Drones & Cameras'],
        ['Insta360 X4 8K 360-Degree Waterproof Action Camera', 499.99, 0.006, 'https://images.unsplash.com/photo-1526170375885-4d8ecf77b99f?w=300', 'Drones & Cameras'],

        // 8. Displays & Smart Home Tech
        ['Samsung 57" Odyssey Neo G9 Dual 4K UHD 240Hz Curved Gaming Monitor', 2499.99, 0.006, 'https://images.unsplash.com/photo-1527443224154-c4a3942d3acf?w=300', 'Displays & Monitors'],
        ['LG 45" UltraGear OLED 240Hz 0.03ms WQHD Curved Gaming Monitor', 1699.99, 0.006, 'https://images.unsplash.com/photo-1527443224154-c4a3942d3acf?w=300', 'Displays & Monitors'],
        ['Apple Studio Display 27" 5K Retina Nano-Texture Glass Tilt Stand', 1899.00, 0.006, 'https://images.unsplash.com/photo-1527443224154-c4a3942d3acf?w=300', 'Displays & Monitors'],
        ['Apple Pro Display XDR 32" 6K Retina Professional Reference Monitor', 4999.00, 0.006, 'https://images.unsplash.com/photo-1527443224154-c4a3942d3acf?w=300', 'Displays & Monitors'],
        ['Dyson V15s Detect Submarine Wet & Dry Cordless Vacuum Cleaner', 949.99, 0.006, 'https://images.unsplash.com/photo-1558317374-067fb5f30001?w=300', 'Smart Home'],
        ['Dyson Purifier Hot+Cool Formaldehyde HP09 Smart Air Purifier & Heater', 769.99, 0.006, 'https://images.unsplash.com/photo-1558317374-067fb5f30001?w=300', 'Smart Home'],
        ['Roborock S8 MaxV Ultra Robot Vacuum and Mop with RockDock Ultra', 1799.99, 0.006, 'https://images.unsplash.com/photo-1558317374-067fb5f30001?w=300', 'Smart Home'],
        ['Segway SuperScooter GT2 High-Performance Dual-Motor Electric Scooter', 2999.99, 0.006, 'https://images.unsplash.com/photo-1558317374-067fb5f30001?w=300', 'Smart Mobility'],
        ['Logitech MX Master 3S Wireless Performance Ergonomic Mouse', 99.99, 0.006, 'https://images.unsplash.com/photo-1527864550417-7fd91fc51a46?w=300', 'Accessories']
    ];

    $checkProd = $db->prepare("SELECT id FROM products WHERE name = ?");
    $insertProduct = $db->prepare("INSERT INTO products (name, price, commission_rate, image_url, category) VALUES (?, ?, ?, ?, ?)");
    foreach ($products as $p) {
        $checkProd->execute([$p[0]]);
        if (!$checkProd->fetch()) {
            $insertProduct->execute($p);
        }
    }
}

// --------------------------------------------------------------------
// 2. HELPER FUNCTIONS & AUTHENTICATION
// --------------------------------------------------------------------
$JWT_SECRET = getenv('JWT_SECRET') ?: 'super-secret-key-review-robot-2026';

function generateToken($data, $secret) {
    $header = base64_encode(json_encode(['typ' => 'JWT', 'alg' => 'HS256']));
    $payload = base64_encode(json_encode(array_merge($data, ['exp' => time() + 86400 * 7])));
    $signature = hash_hmac('sha256', "$header.$payload", $secret, true);
    return "$header.$payload." . base64_encode($signature);
}

function verifyToken($token, $secret) {
    if (!$token) return null;
    $parts = explode('.', $token);
    if (count($parts) !== 3) return null;
    [$header, $payload, $sig] = $parts;
    $validSig = base64_encode(hash_hmac('sha256', "$header.$payload", $secret, true));
    if (!hash_equals($validSig, $sig)) return null;
    $data = json_decode(base64_decode($payload), true);
    if (!$data || (isset($data['exp']) && $data['exp'] < time())) return null;
    return $data;
}

function getBearerToken() {
    $headers = apache_request_headers();
    $auth = $headers['Authorization'] ?? $headers['authorization'] ?? $_SERVER['HTTP_AUTHORIZATION'] ?? '';
    if (preg_match('/Bearer\s+(.*)$/i', $auth, $matches)) {
        return trim($matches[1]);
    }
    return '';
}

function requireUserAuth($db, $secret) {
    $token = getBearerToken();
    $data = verifyToken($token, $secret);
    if (!$data || !isset($data['id'])) {
        http_response_code(401);
        echo json_encode(['success' => false, 'message' => 'Unauthorized or session expired.']);
        exit;
    }
    $stmt = $db->prepare("SELECT * FROM users WHERE id = ?");
    $stmt->execute([$data['id']]);
    $user = $stmt->fetch();
    if (!$user || $user['status'] === 'suspended') {
        http_response_code(401);
        echo json_encode(['success' => false, 'message' => 'Account is inactive or suspended.']);
        exit;
    }
    return $user;
}

function requireAdminAuth($db, $secret, $allowedRoles = []) {
    $token = getBearerToken();
    $data = verifyToken($token, $secret);
    if (!$data || !isset($data['adminId'])) {
        http_response_code(401);
        echo json_encode(['success' => false, 'message' => 'Admin authorization required.']);
        exit;
    }
    $stmt = $db->prepare("SELECT * FROM admins WHERE id = ?");
    $stmt->execute([$data['adminId']]);
    $admin = $stmt->fetch();
    if (!$admin) {
        http_response_code(401);
        echo json_encode(['success' => false, 'message' => 'Admin account not found.']);
        exit;
    }
    if (!empty($allowedRoles) && !in_array($admin['role'], $allowedRoles)) {
        http_response_code(403);
        echo json_encode(['success' => false, 'message' => "Access denied. Required role: " . implode(', ', $allowedRoles)]);
        exit;
    }
    return $admin;
}

function getAdminUserFilterSql($admin, $tableAlias = 'u') {
    if (!$admin) return "1=0";
    if ($admin['role'] === 'superadmin') {
        return "1=1";
    }
    $adminUser = strtolower($admin['username']);
    $adminId = intval($admin['id']);
    $prefix = $tableAlias ? "{$tableAlias}." : "";
    return "(
        ({$prefix}assigned_admin_id IS NOT NULL AND ({$prefix}assigned_admin_id = {$adminId} OR LOWER({$prefix}assigned_admin_username) = '{$adminUser}'))
        OR ({$prefix}assigned_admin_id IS NULL AND (LOWER({$prefix}created_by_admin) = '{$adminUser}' OR LOWER({$prefix}invited_by) = '{$adminUser}'))
    )";
}

function canAdminAccessUser($admin, $user) {
    if (!$admin || !$user) return false;
    if ($admin['role'] === 'superadmin') return true;
    $adminUser = strtolower($admin['username']);
    $adminId = intval($admin['id']);

    if (!empty($user['assigned_admin_id'])) {
        return (intval($user['assigned_admin_id']) === $adminId || strtolower($user['assigned_admin_username'] ?? '') === $adminUser);
    }

    if (!empty($user['created_by_admin']) && strtolower($user['created_by_admin']) === $adminUser) return true;
    if (!empty($user['invited_by']) && strtolower($user['invited_by']) === $adminUser) return true;

    return false;
}

function getJsonInput() {
    $raw = file_get_contents('php://input');
    return json_decode($raw, true) ?? [];
}

function getSettingVal($db, $key, $default = '') {
    $stmt = $db->prepare("SELECT value FROM system_settings WHERE key = ?");
    $stmt->execute([$key]);
    $val = $stmt->fetchColumn();
    return ($val !== false && $val !== null && $val !== '') ? $val : $default;
}

function getVipTierConfig($db, $level) {
    $lvl = max(1, min(5, intval($level)));
    $map = [
        1 => ['level' => 1, 'name' => 'VIP 1', 'daily_tasks' => intval(getSettingVal($db, 'default_daily_tasks', '60')), 'commission_rate' => floatval(getSettingVal($db, 'default_commission_rate', '0.006')), 'max_profit' => floatval(getSettingVal($db, 'default_max_profit', '10.00'))],
        2 => ['level' => 2, 'name' => 'VIP 2', 'daily_tasks' => intval(getSettingVal($db, 'vip2_daily_tasks', '70')), 'commission_rate' => floatval(getSettingVal($db, 'vip2_commission_rate', '0.008')), 'max_profit' => floatval(getSettingVal($db, 'vip2_max_profit', '20.00'))],
        3 => ['level' => 3, 'name' => 'VIP 3', 'daily_tasks' => 80, 'commission_rate' => 0.010, 'max_profit' => 35.00],
        4 => ['level' => 4, 'name' => 'VIP 4', 'daily_tasks' => 90, 'commission_rate' => 0.012, 'max_profit' => 60.00],
        5 => ['level' => 5, 'name' => 'VIP 5', 'daily_tasks' => 100, 'commission_rate' => 0.015, 'max_profit' => 100.00],
    ];
    return $map[$lvl];
}

function evaluateVip2Eligibility($db, $user) {
    $minBal = floatval(getSettingVal($db, 'vip2_min_balance', '500'));
    $minOrders = intval(getSettingVal($db, 'vip2_min_orders', '60'));
    $minRefs = intval(getSettingVal($db, 'vip2_min_referrals', '2'));
    $requireApproval = getSettingVal($db, 'vip2_require_approval', '1') !== '0';

    $uid = intval($user['id']);
    $stmtOrd = $db->prepare("SELECT COUNT(*) FROM orders WHERE user_id = ? AND status = 'completed'");
    $stmtOrd->execute([$uid]);
    $completedOrders = intval($stmtOrd->fetchColumn());

    $stmtRef = $db->prepare("SELECT COUNT(*) FROM users WHERE invited_by = ? AND status = 'active'");
    $stmtRef->execute([$user['invite_code']]);
    $referrals = intval($stmtRef->fetchColumn());

    $balance = floatval($user['balance'] ?? 0);
    $balMet = $balance >= $minBal;
    $ordersMet = $completedOrders >= $minOrders;
    $refsMet = $referrals >= $minRefs;
    $eligible = ($balMet && $ordersMet && $refsMet);

    return [
        'criteria' => [
            'min_balance' => $minBal,
            'min_orders' => $minOrders,
            'min_referrals' => $minRefs,
            'require_approval' => $requireApproval
        ],
        'progress' => [
            'balance' => round($balance, 2),
            'completed_orders' => $completedOrders,
            'referrals' => $referrals,
            'balance_met' => $balMet,
            'orders_met' => $ordersMet,
            'referrals_met' => $refsMet
        ],
        'eligible' => $eligible
    ];
}

function generateRandomCode($len = 8) {
    $chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    $res = '';
    for ($i = 0; $i < $len; $i++) {
        $res .= $chars[random_int(0, strlen($chars) - 1)];
    }
    return $res;
}

// --------------------------------------------------------------------
// 3. REQUEST ROUTER
// --------------------------------------------------------------------
$uri = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
// Normalize URI: strip /api prefix
$route = preg_replace('#^/api#', '', $uri);
$route = rtrim($route, '/');
if ($route === '') $route = '/';
$method = $_SERVER['REQUEST_METHOD'];

// Route Matching Dispatcher
try {
    // ----------------- SYSTEM PUBLIC CONFIG -----------------
    if ($method === 'GET' && $route === '/system/public-config') {
        $stmt = $db->query("SELECT key, value FROM system_settings");
        $settings = [];
        while ($row = $stmt->fetch()) {
            $settings[$row['key']] = $row['value'];
        }
        echo json_encode([
            'success' => true,
            'platform_name' => $settings['platform_name'] ?? 'Review Robot',
            'trc20_deposit_address' => $settings['trc20_deposit_address'] ?? 'TReaAUXRkicHL95Sangr5Bus3Fje7iq48s',
            'min_deposit' => floatval($settings['min_deposit'] ?? 20),
            'max_deposit' => floatval($settings['max_deposit'] ?? 100000),
            'min_withdraw' => floatval($settings['min_withdraw'] ?? 30),
            'max_withdraw' => floatval($settings['max_withdraw'] ?? 50000),
            'customer_service_url' => $settings['customer_service_url'] ?? 'https://t.me/review_robot_support'
        ]);
        exit;
    }

    // ----------------- USER AUTH: LOGIN -----------------
    if ($method === 'POST' && $route === '/auth/login') {
        $body = getJsonInput();
        $username = trim($body['username'] ?? '');
        $normUsername = strtolower($username);
        $password = $body['password'] ?? '';

        // 1. Check regular users (case-insensitive)
        $stmt = $db->prepare("SELECT * FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1");
        $stmt->execute([$normUsername]);
        $user = $stmt->fetch();

        if ($user && password_verify($password, $user['password_hash'])) {
            if ($user['status'] === 'suspended') {
                http_response_code(403);
                echo json_encode(['success' => false, 'message' => 'Account is suspended. Please contact customer service.']);
                exit;
            }

            $token = generateToken(['id' => $user['id'], 'username' => $user['username']], $JWT_SECRET);
            unset($user['password_hash']);
            echo json_encode(['success' => true, 'token' => $token, 'user' => $user]);
            exit;
        }

        // 2. If not a regular user, check admin credentials strictly (no alias/backdoor bypass)
        $stmtAdm = $db->prepare("SELECT * FROM admins WHERE LOWER(username) = LOWER(?) LIMIT 1");
        $stmtAdm->execute([$normUsername]);
        $admin = $stmtAdm->fetch();

        if ($admin && password_verify($password, $admin['password_hash'])) {
            if (true) {
                $token = generateToken(['adminId' => $admin['id'], 'username' => $admin['username'], 'role' => $admin['role']], $JWT_SECRET);
                unset($admin['password_hash']);
                echo json_encode([
                    'success' => true,
                    'is_admin' => true,
                    'token' => $token,
                    'admin' => $admin,
                    'redirect' => '/admin-portal.html',
                    'message' => 'Admin authenticated. Redirecting to Master Control Portal...'
                ]);
                exit;
            }
        }

        http_response_code(400);
        echo json_encode(['success' => false, 'message' => 'Invalid username or password.']);
        exit;
    }

    // ----------------- USER AUTH: REGISTER -----------------
    if ($method === 'POST' && $route === '/auth/register') {
        $body = getJsonInput();
        $username = trim($body['username'] ?? '');
        $password = $body['password'] ?? '';
        $inviteCodeInput = strtoupper(trim($body['invite_code'] ?? ''));
        $pin = trim($body['withdrawal_pin'] ?? '');

        if (strlen($username) < 3 || strlen($password) < 6) {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => 'Username min 3 chars, password min 6 chars.']);
            exit;
        }

        if (!preg_match('/^\d{6}$/', $pin)) {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => 'Withdrawal security PIN must be exactly 6 digits.']);
            exit;
        }

        if (empty($inviteCodeInput)) {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => 'An invitation code or VIP promo code is mandatory to register.']);
            exit;
        }

        // Check if username taken
        $stmt = $db->prepare("SELECT id FROM users WHERE username = ?");
        $stmt->execute([$username]);
        if ($stmt->fetch()) {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => 'Username already registered.']);
            exit;
        }

        // Validate invite code: either admin promo token OR existing user referral code
        $inviter = null;
        $bonusBalance = 0.00;
        $vipLevel = 1;
        $adminCodeId = null;
        $assignedAdminId = null;
        $assignedAdminName = null;

        $stmtAdminCode = $db->prepare("SELECT * FROM admin_invite_codes WHERE code = ? AND status = 'active'");
        $stmtAdminCode->execute([$inviteCodeInput]);
        $adminCode = $stmtAdminCode->fetch();

        if ($adminCode) {
            if ($adminCode['max_uses'] > 0 && $adminCode['used_count'] >= $adminCode['max_uses']) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'This VIP promo code has reached its maximum usage limit.']);
                exit;
            }
            $bonusBalance = floatval($adminCode['bonus_balance']);
            $vipLevel = intval($adminCode['vip_level']);
            $adminCodeId = $adminCode['id'];
            $assignedAdminName = $adminCode['created_by'] ?? 'admin';
            $stmtAdm = $db->prepare("SELECT id FROM admins WHERE LOWER(username) = LOWER(?)");
            $stmtAdm->execute([$assignedAdminName]);
            $assignedAdminId = $stmtAdm->fetchColumn() ?: null;
        } else {
            $stmtUserCode = $db->prepare("SELECT username, assigned_admin_id, assigned_admin_username FROM users WHERE invite_code = ?");
            $stmtUserCode->execute([$inviteCodeInput]);
            $inviterUser = $stmtUserCode->fetch();
            if (!$inviterUser) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'Invalid invitation code. Please verify code.']);
                exit;
            }
            $inviter = $inviterUser['username'];
            $assignedAdminId = $inviterUser['assigned_admin_id'] ?? null;
            $assignedAdminName = $inviterUser['assigned_admin_username'] ?? null;
        }

        // Generate unique invite code for new user
        $myCode = generateRandomCode(8);
        $stmtCodeCheck = $db->prepare("SELECT id FROM users WHERE invite_code = ?");
        while (true) {
            $stmtCodeCheck->execute([$myCode]);
            if (!$stmtCodeCheck->fetch()) break;
            $myCode = generateRandomCode(8);
        }

        $tierCfg = getVipTierConfig($db, $vipLevel);
        $now = date('Y-m-d H:i:s');
        $hash = password_hash($password, PASSWORD_BCRYPT);
        $insert = $db->prepare("
            INSERT INTO users (username, password_hash, withdrawal_pin, invite_code, invited_by, balance, completed_tasks, max_daily_tasks, max_profit, cycle_profit, vip_level, trc20_address, assigned_admin_id, assigned_admin_username, created_by_admin, created_at)
            VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, 0.00, ?, '', ?, ?, ?, ?)
        ");
        $insert->execute([$username, $hash, $pin, $myCode, $inviter, $bonusBalance, $tierCfg['daily_tasks'], $tierCfg['max_profit'], $vipLevel, $assignedAdminId, $assignedAdminName, $assignedAdminName, $now]);
        $newUserId = $db->lastInsertId();

        if ($adminCodeId) {
            $db->prepare("UPDATE admin_invite_codes SET used_count = used_count + 1 WHERE id = ?")->execute([$adminCodeId]);
        }

        $stmtNew = $db->prepare("SELECT id, username, invite_code, balance, vip_level, created_at FROM users WHERE id = ?");
        $stmtNew->execute([$newUserId]);
        $newUser = $stmtNew->fetch();

        $token = generateToken(['id' => $newUser['id'], 'username' => $newUser['username']], $JWT_SECRET);
        echo json_encode([
            'success' => true,
            'message' => 'Welcome to Review Robot! Account created successfully.',
            'token' => $token,
            'user' => $newUser
        ]);
        exit;
    }

    // ----------------- USER PROFILE -----------------
    if ($method === 'GET' && $route === '/user/profile') {
        $user = requireUserAuth($db, $JWT_SECRET);
        unset($user['password_hash']);
        echo json_encode(['success' => true, 'user' => $user]);
        exit;
    }

    if ($method === 'POST' && $route === '/user/update-trc20') {
        $user = requireUserAuth($db, $JWT_SECRET);
        $body = getJsonInput();
        $addr = trim($body['trc20_address'] ?? '');
        if (strlen($addr) < 20) {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => 'Please provide a valid TRC-20 wallet address.']);
            exit;
        }
        $db->prepare("UPDATE users SET trc20_address = ? WHERE id = ?")->execute([$addr, $user['id']]);
        echo json_encode(['success' => true, 'message' => 'TRC-20 address successfully updated!']);
        exit;
    }

    // ----------------- PARTNER TEAM: BIND 2 ACCOUNTS -----------------
    if ($method === 'POST' && $route === '/user/bind-partner') {
        $user = requireUserAuth($db, $JWT_SECRET);
        $body = getJsonInput();
        $target = trim($body['partner_username'] ?? $body['partner_code'] ?? '');

        if (!empty($user['bound_partner_id'])) {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => "Your account is already bound to {$user['bound_partner_username']}."]);
            exit;
        }

        if (empty($target)) {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => 'Please enter partner username or invite code.']);
            exit;
        }

        if (strcasecmp($target, $user['username']) === 0 || strcasecmp($target, $user['invite_code']) === 0) {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => 'You cannot bind your own account as a partner.']);
            exit;
        }

        $stmt = $db->prepare("SELECT id, username, bound_partner_id, bound_partner_username FROM users WHERE LOWER(username) = LOWER(?) OR UPPER(invite_code) = UPPER(?)");
        $stmt->execute([$target, $target]);
        $partner = $stmt->fetch();

        if (!$partner) {
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => "User '{$target}' not found. Please verify the username."]);
            exit;
        }

        if (!empty($partner['bound_partner_id']) && intval($partner['bound_partner_id']) !== intval($user['id'])) {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => "User '{$partner['username']}' is already paired with another account ({$partner['bound_partner_username']})."]);
            exit;
        }

        $now = date('Y-m-d H:i:s');
        // Mutual 2-account link
        $db->prepare("UPDATE users SET bound_partner_id = ?, bound_partner_username = ?, partner_bound_at = ? WHERE id = ?")
           ->execute([$partner['id'], $partner['username'], $now, $user['id']]);
        $db->prepare("UPDATE users SET bound_partner_id = ?, bound_partner_username = ?, partner_bound_at = ? WHERE id = ?")
           ->execute([$user['id'], $user['username'], $now, $partner['id']]);

        echo json_encode([
            'success' => true,
            'message' => "Successfully bound with {$partner['username']}! Unlinking is only permitted within 24 hours of binding.",
            'partner_username' => $partner['username'],
            'partner_bound_at' => $now
        ]);
        exit;
    }

    if ($method === 'POST' && $route === '/user/unbind-partner') {
        $user = requireUserAuth($db, $JWT_SECRET);
        if (empty($user['bound_partner_id'])) {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => 'No partner account is currently bound.']);
            exit;
        }

        $boundAt = $user['partner_bound_at'] ?? null;
        $boundTs = $boundAt ? strtotime($boundAt) : false;
        if (!$boundTs || (time() - $boundTs) >= 86400) {
            http_response_code(403);
            echo json_encode([
                'success' => false,
                'code' => 'UNBIND_LOCKED',
                'message' => 'Partner unlink window (24 hours) has expired. Your partner link is locked; contact an administrator to modify.'
            ]);
            exit;
        }

        $oldPartnerId = intval($user['bound_partner_id']);
        $db->prepare("UPDATE users SET bound_partner_id = NULL, bound_partner_username = NULL, partner_bound_at = NULL WHERE id = ?")->execute([$oldPartnerId]);
        $db->prepare("UPDATE users SET bound_partner_id = NULL, bound_partner_username = NULL, partner_bound_at = NULL WHERE id = ?")->execute([$user['id']]);
        echo json_encode(['success' => true, 'message' => 'Partner account unbound successfully.']);
        exit;
    }

    if ($method === 'GET' && $route === '/user/partner-info') {
        $user = requireUserAuth($db, $JWT_SECRET);
        $partnerName = $user['bound_partner_username'] ?? null;
        $unclaimed = floatval($user['team_commission_unclaimed'] ?? 0.00);
        $boundAt = $user['partner_bound_at'] ?? null;
        $boundTs = $boundAt ? strtotime($boundAt) : false;
        $remaining = (!empty($partnerName) && $boundTs) ? max(0, 86400 - (time() - $boundTs)) : 0;

        echo json_encode([
            'success' => true,
            'is_bound' => !empty($partnerName),
            'partner_username' => $partnerName,
            'partner_bound_at' => $boundAt,
            'can_unbind' => $remaining > 0,
            'unbind_remaining_seconds' => $remaining,
            'unclaimed_commission' => $unclaimed
        ]);
        exit;
    }

    // ----------------- TRADE: STATUS & PROFIT BREAKDOWN -----------------
    if ($method === 'GET' && ($route === '/trade/status' || $route === '/trade/profit-breakdown')) {
        $user = requireUserAuth($db, $JWT_SECRET);
        $uid = intval($user['id']);

        // Breakdown stats from completed orders
        $stmtStats = $db->prepare("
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
        ");
        $stmtStats->execute([$uid]);
        $stats = $stmtStats->fetch() ?: [];

        $totalComm = floatval($stats['total_comm'] ?? 0);
        $cycleProfit = floatval($user['cycle_profit'] ?? 0);
        $matchingComm = floatval($stats['matching_comm'] ?? 0);
        $luckyComm = floatval($stats['lucky_comm'] ?? 0);
        $teamComm = floatval($stats['team_comm'] ?? 0);

        // If cycle_profit is set directly by admin, ensure today's benefits reflects active cycle profit
        $todayBenefits = max($cycleProfit, $totalComm);
        if ($cycleProfit > $totalComm && $totalComm == 0) {
            $matchingComm = $cycleProfit;
        }

        // Fetch recent completed orders for itemized profit log
        $stmtOrders = $db->prepare("
            SELECT id, order_no, product_name, amount, commission, is_lucky_order, created_at
            FROM orders
            WHERE user_id = ? AND status = 'completed'
            ORDER BY id DESC LIMIT 15
        ");
        $stmtOrders->execute([$uid]);
        $recentOrders = $stmtOrders->fetchAll() ?: [];

        echo json_encode([
            'success' => true,
            'balance' => floatval($user['balance']),
            'completed_tasks' => intval($user['completed_tasks']),
            'total_task' => intval($user['max_daily_tasks']),
            'max_profit' => floatval($user['max_profit'] ?? 10.00),
            'cycle_profit' => $cycleProfit,
            'today_benefits' => $todayBenefits,
            'matching_profit' => $matchingComm,
            'matching_count' => intval($stats['matching_count'] ?? $user['completed_tasks']),
            'lucky_profit' => $luckyComm,
            'lucky_count' => intval($stats['lucky_count'] ?? 0),
            'team_profit' => $teamComm,
            'vip_level' => intval($user['vip_level']),
            'vip_commission_rate' => getVipTierConfig($db, intval($user['vip_level']))['commission_rate'],
            'recent_profits' => $recentOrders
        ]);
        exit;
    }

    // ----------------- VIP TIER STATUS & VIP 2 UPGRADE REQUESTS -----------------
    if ($method === 'GET' && $route === '/vip/status') {
        $user = requireUserAuth($db, $JWT_SECRET);
        $uid = intval($user['id']);
        $currVip = intval($user['vip_level'] ?? 1);
        $eval = evaluateVip2Eligibility($db, $user);

        $stmtReqs = $db->prepare("SELECT id, current_vip, requested_vip, user_balance, user_completed_orders, user_referrals, status, admin_notes, reviewed_by, created_at, processed_at FROM vip_upgrade_requests WHERE user_id = ? ORDER BY id DESC LIMIT 20");
        $stmtReqs->execute([$uid]);
        $requests = $stmtReqs->fetchAll() ?: [];

        $pendingReq = null;
        foreach ($requests as $r) {
            if ($r['status'] === 'pending') {
                $pendingReq = $r;
                break;
            }
        }

        echo json_encode([
            'success' => true,
            'current_vip' => $currVip,
            'current_tier' => getVipTierConfig($db, $currVip),
            'vip2_tier' => getVipTierConfig($db, 2),
            'criteria' => $eval['criteria'],
            'progress' => $eval['progress'],
            'eligible' => $eval['eligible'],
            'pending_request' => $pendingReq,
            'requests' => $requests
        ]);
        exit;
    }

    if ($method === 'POST' && $route === '/vip/request-upgrade') {
        $user = requireUserAuth($db, $JWT_SECRET);
        $uid = intval($user['id']);
        $currVip = intval($user['vip_level'] ?? 1);

        if ($currVip >= 2) {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => "Your account is already at VIP {$currVip}."]);
            exit;
        }

        $stmtPend = $db->prepare("SELECT id FROM vip_upgrade_requests WHERE user_id = ? AND status = 'pending' LIMIT 1");
        $stmtPend->execute([$uid]);
        if ($stmtPend->fetch()) {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => 'You already have a pending VIP 2 upgrade request awaiting admin review.']);
            exit;
        }

        $eval = evaluateVip2Eligibility($db, $user);
        if (!$eval['eligible']) {
            $missing = [];
            $p = $eval['progress'];
            $c = $eval['criteria'];
            if (!$p['balance_met']) $missing[] = "Balance >= {$c['min_balance']} USDT (Current: {$p['balance']} USDT)";
            if (!$p['orders_met']) $missing[] = "Completed Orders >= {$c['min_orders']} (Current: {$p['completed_orders']})";
            if (!$p['referrals_met']) $missing[] = "Active Referrals >= {$c['min_referrals']} (Current: {$p['referrals']})";
            http_response_code(400);
            echo json_encode([
                'success' => false,
                'code' => 'CRITERIA_NOT_MET',
                'message' => 'VIP 2 criteria not yet met: ' . implode('; ', $missing)
            ]);
            exit;
        }

        $now = date('Y-m-d H:i:s');
        $p = $eval['progress'];
        $requireApproval = $eval['criteria']['require_approval'];

        if (!$requireApproval) {
            $vip2 = getVipTierConfig($db, 2);
            $db->prepare("INSERT INTO vip_upgrade_requests (user_id, current_vip, requested_vip, user_balance, user_completed_orders, user_referrals, status, admin_notes, reviewed_by, created_at, processed_at) VALUES (?, ?, 2, ?, ?, ?, 'approved', 'Auto-approved upon meeting VIP 2 criteria', 'system', ?, ?)")
               ->execute([$uid, $currVip, $p['balance'], $p['completed_orders'], $p['referrals'], $now, $now]);
            $db->prepare("UPDATE users SET vip_level = 2, max_daily_tasks = ?, max_profit = ? WHERE id = ?")
               ->execute([$vip2['daily_tasks'], $vip2['max_profit'], $uid]);

            echo json_encode([
                'success' => true,
                'auto_approved' => true,
                'message' => "Congratulations! Your account has been upgraded to VIP 2 ({$vip2['daily_tasks']} daily tasks, " . ($vip2['commission_rate'] * 100) . "% commission)."
            ]);
            exit;
        }

        $db->prepare("INSERT INTO vip_upgrade_requests (user_id, current_vip, requested_vip, user_balance, user_completed_orders, user_referrals, status, created_at) VALUES (?, ?, 2, ?, ?, ?, 'pending', ?)")
           ->execute([$uid, $currVip, $p['balance'], $p['completed_orders'], $p['referrals'], $now]);

        echo json_encode([
            'success' => true,
            'auto_approved' => false,
            'message' => 'VIP 2 upgrade request submitted! Awaiting administrator verification and approval.'
        ]);
        exit;
    }

    // ----------------- TRADE: START MATCHING -----------------
    if ($method === 'POST' && $route === '/trade/start-matching') {
        $user = requireUserAuth($db, $JWT_SECRET);

        // 1. Check if task matching is allowed by administrator
        if (isset($user['tasks_allowed']) && intval($user['tasks_allowed']) === 0) {
            echo json_encode([
                'success' => false,
                'code' => 'TASKS_NOT_ALLOWED',
                'message' => 'Task matching is currently paused for your account. Please contact customer support or await administrator approval to start tasks.'
            ]);
            exit;
        }

        // 2. Check task quota
        if (intval($user['completed_tasks']) >= intval($user['max_daily_tasks'])) {
            echo json_encode([
                'success' => false,
                'code' => 'QUOTA_REACHED',
                'message' => "Today's task quota ({$user['completed_tasks']}/{$user['max_daily_tasks']}) has been reached. You can now submit your withdrawal!"
            ]);
            exit;
        }

        // 3. Check balance - if negative or zero, require recharge
        if (floatval($user['balance']) <= 0) {
            echo json_encode([
                'success' => false,
                'code' => 'INSUFFICIENT_BALANCE',
                'message' => 'Your balance is ' . number_format(floatval($user['balance']), 2) . ' USDT. Please recharge to continue task matching.'
            ]);
            exit;
        }

        // 4. Check if lucky order / scheduled minus trigger exists for current task number or next
        $currentTaskNum = intval($user['completed_tasks']) + 1;
        $stmtLucky = $db->prepare("
            SELECT * FROM lucky_order_triggers 
            WHERE user_id = ? AND is_active = 1 
              AND (
                  (trigger_type = 'task_number' AND target_task_number = ?)
                  OR (trigger_type = 'next' OR trigger_type IS NULL)
              )
            ORDER BY id ASC LIMIT 1
        ");
        $stmtLucky->execute([$user['id'], $currentTaskNum]);
        $trigger = $stmtLucky->fetch();

        if ($trigger) {
            $userBal = floatval($user['balance']);
            $minusAmt = floatval($trigger['minus_amount'] ?? 0);
            $orderAmt = floatval($trigger['amount']);
            if ($minusAmt > 0 && $orderAmt <= 0) {
                $orderAmt = max(10.0, round($userBal + $minusAmt, 2));
            }
            $diff = round($orderAmt - $userBal, 2);

            if ($diff > 0) {
                echo json_encode([
                    'success' => true,
                    'is_lucky_order' => true,
                    'insufficient_balance' => true,
                    'difference' => $diff,
                    'order' => [
                        'trigger_id' => $trigger['id'],
                        'amount' => $orderAmt,
                        'expected_return' => floatval($trigger['expected_return']),
                        'transaction_hour' => date('Y-m-d H:i:s'),
                        'product_name' => $trigger['product_name'] ?: 'Special VIP Combo Allocation'
                    ]
                ]);
                exit;
            } else {
                // User recharged enough so diff <= 0, deliver lucky order to execute and submit
                echo json_encode([
                    'success' => true,
                    'is_lucky_order' => true,
                    'insufficient_balance' => false,
                    'product' => [
                        'id' => 999900 + intval($trigger['id']),
                        'trigger_id' => $trigger['id'],
                        'name' => $trigger['product_name'] ?: 'Special VIP Combo Allocation',
                        'price' => $orderAmt,
                        'expected_return' => floatval($trigger['expected_return']),
                        'image_url' => 'https://images.unsplash.com/photo-1607604276583-eef5d076aa5f?w=400&auto=format&fit=crop&q=80',
                        'transaction_hour' => date('Y-m-d H:i:s'),
                        'is_lucky' => true
                    ]
                ]);
                exit;
            }
        }

        // Normal matching: pick product and calculate commission based on user's max_profit
        $stmtProd = $db->query("SELECT * FROM products ORDER BY RANDOM() LIMIT 1");
        $product = $stmtProd->fetch();
        if (!$product) {
            echo json_encode(['success' => false, 'message' => 'Product pool empty.']);
            exit;
        }

        $price = floatval($product['price']);
        $maxProfit = floatval($user['max_profit'] ?? 10.00);
        $cycleProfit = floatval($user['cycle_profit'] ?? 0.00);
        $remProfit = max(0.0, round($maxProfit - $cycleProfit, 2));
        $remTasks = max(1, intval($user['max_daily_tasks']) - intval($user['completed_tasks']));

        if ($remProfit <= 0) {
            $comm = 0.00;
        } elseif ($remTasks === 1) {
            $comm = $remProfit;
        } else {
            $targetComm = $remProfit / $remTasks;
            $variance = (random_int(-10, 10) / 100.0) * $targetComm;
            $comm = round(max(0.05, min($remProfit, $targetComm + $variance)), 2);
        }

        echo json_encode([
            'success' => true,
            'product' => [
                'id' => $product['id'],
                'name' => $product['name'],
                'price' => $price,
                'expected_return' => $comm,
                'image_url' => $product['image_url'],
                'transaction_hour' => date('Y-m-d H:i:s')
            ]
        ]);
        exit;
    }

    // ----------------- TRADE: SUBMIT ORDER -----------------
    if ($method === 'POST' && $route === '/trade/submit-order') {
        $user = requireUserAuth($db, $JWT_SECRET);
        $body = getJsonInput();

        $prodName = $body['product_name'] ?? 'Product';
        $prodImg = $body['product_image'] ?? '';
        $amount = floatval($body['amount'] ?? 0);
        $comm = floatval($body['expected_return'] ?? 0);
        $triggerId = intval($body['trigger_id'] ?? 0);

        // Deactivate trigger if this was a lucky/minus order
        if ($triggerId > 0) {
            $db->prepare("UPDATE lucky_order_triggers SET is_active = 0 WHERE id = ? AND user_id = ?")->execute([$triggerId, $user['id']]);
        }

        $orderNo = 'ORD' . date('YmdHis') . random_int(100, 999);
        $now = date('Y-m-d H:i:s');

        // Create completed order and credit commission
        $db->prepare("
            INSERT INTO orders (order_no, user_id, product_name, product_image, amount, commission, status, is_lucky_order, created_at)
            VALUES (?, ?, ?, ?, ?, ?, 'completed', ?, ?)
        ")->execute([$orderNo, $user['id'], $prodName, $prodImg, $amount, $comm, ($triggerId > 0 ? 1 : 0), $now]);

        $newBal = round(floatval($user['balance']) + $comm, 2);
        $newTasks = intval($user['completed_tasks']) + 1;
        $newCycleProfit = round(floatval($user['cycle_profit'] ?? 0.0) + $comm, 2);

        $db->prepare("UPDATE users SET balance = ?, completed_tasks = ?, cycle_profit = ? WHERE id = ?")
           ->execute([$newBal, $newTasks, $newCycleProfit, $user['id']]);

        // Referral commission kickback to inviter
        if (!empty($user['invited_by'])) {
            $refComm = round($comm * 0.16, 2);
            $db->prepare("UPDATE users SET team_commission_unclaimed = team_commission_unclaimed + ? WHERE username = ?")->execute([$refComm, $user['invited_by']]);
        }

        // 2-Account Partner Team Bonus: When user completes full cycle (e.g. 60 tasks), 10% of their total cycle profit is sent to partner's account
        $maxDailyQuota = intval($user['max_daily_tasks'] ?? 60);
        if ($newTasks >= $maxDailyQuota && !empty($user['bound_partner_id'])) {
            $partnerId = intval($user['bound_partner_id']);
            $profitBasis = floatval($newCycleProfit);
            if ($profitBasis <= 0) {
                $profitBasis = floatval($user['max_profit'] ?? 10.00);
            }
            $partnerBonus = round($profitBasis * 0.10, 2);
            if ($partnerBonus > 0) {
                $db->prepare("UPDATE users SET team_commission_unclaimed = team_commission_unclaimed + ? WHERE id = ?")
                   ->execute([$partnerBonus, $partnerId]);
                $rewardOrderNo = 'REW' . date('YmdHis') . random_int(100, 999);
                $rewardTitle = "Partner Team 10% Profit Bonus (Partner {$user['username']} completed {$maxDailyQuota} tasks)";
                $db->prepare("INSERT INTO orders (order_no, user_id, product_name, product_image, amount, commission, status, is_lucky_order, created_at) VALUES (?, ?, ?, '', 0, ?, 'completed', 0, ?)")
                   ->execute([$rewardOrderNo, $partnerId, $rewardTitle, $partnerBonus, $now]);
            }
        }

        echo json_encode([
            'success' => true,
            'message' => 'Order submitted successfully!',
            'new_balance' => $newBal,
            'completed_tasks' => $newTasks,
            'cycle_profit' => $newCycleProfit
        ]);
        exit;
    }

    // ----------------- TEAM: INFO & COMMISSION -----------------
    if ($method === 'GET' && $route === '/team/info') {
        $user = requireUserAuth($db, $JWT_SECRET);

        $stmt = $db->prepare("SELECT username, balance, completed_tasks, status FROM users WHERE invited_by = ? ORDER BY id DESC");
        $stmt->execute([$user['invite_code']]);
        $team = [];
        while ($m = $stmt->fetch()) {
            $team[] = [
                'username' => $m['username'],
                'contributions' => round(floatval($m['balance']) * 0.05, 2),
                'state' => $m['status'] === 'active' ? 'Normal' : 'Disabled'
            ];
        }

        $boundAt = $user['partner_bound_at'] ?? null;
        $boundTs = $boundAt ? strtotime($boundAt) : false;
        $isBound = !empty($user['bound_partner_username']);
        $remaining = ($isBound && $boundTs) ? max(0, 86400 - (time() - $boundTs)) : 0;

        echo json_encode([
            'success' => true,
            'balance' => floatval($user['balance']),
            'commission' => floatval($user['team_commission_unclaimed'] ?? 0),
            'total_people' => count($team),
            'invite_code' => $user['invite_code'],
            'bound_partner' => $user['bound_partner_username'] ?? null,
            'is_bound' => $isBound,
            'partner_bound_at' => $boundAt,
            'can_unbind' => $remaining > 0,
            'unbind_remaining_seconds' => $remaining,
            'team' => $team
        ]);
        exit;
    }

    if ($method === 'POST' && ($route === '/team/claim-commission' || $route === '/team/receive-commission')) {
        $user = requireUserAuth($db, $JWT_SECRET);
        $unclaimed = floatval($user['team_commission_unclaimed'] ?? 0);
        if ($unclaimed <= 0) {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => 'No commission available to receive.']);
            exit;
        }

        $newBal = round(floatval($user['balance']) + $unclaimed, 2);
        $db->prepare("UPDATE users SET balance = ?, team_commission_unclaimed = 0.00 WHERE id = ?")->execute([$newBal, $user['id']]);

        echo json_encode(['success' => true, 'message' => "Received {$unclaimed} USDT commission!", 'new_balance' => $newBal]);
        exit;
    }

    // ----------------- RECHARGE: INFO & SUBMIT -----------------
    if ($method === 'GET' && $route === '/recharge/info') {
        requireUserAuth($db, $JWT_SECRET);
        $stmt = $db->prepare("SELECT value FROM system_settings WHERE key = 'trc20_deposit_address'");
        $stmt->execute();
        $addr = $stmt->fetchColumn() ?: 'TReaAUXRkicHL95Sangr5Bus3Fje7iq48s';

        echo json_encode([
            'success' => true,
            'deposit_address' => $addr,
            'qr_code' => "https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=" . urlencode($addr),
            'instruction' => 'The deposit address only supports TRC20-USDT, and the minimum deposit amount is 20USDT'
        ]);
        exit;
    }

    if ($method === 'POST' && $route === '/recharge/submit') {
        $user = requireUserAuth($db, $JWT_SECRET);
        $amount = floatval($_POST['amount'] ?? 0);
        $txid = trim($_POST['txid'] ?? '');

        $minDep = floatval($db->query("SELECT value FROM system_settings WHERE key = 'min_deposit'")->fetchColumn() ?: 20);
        $maxDep = floatval($db->query("SELECT value FROM system_settings WHERE key = 'max_deposit'")->fetchColumn() ?: 100000);
        if ($amount < $minDep || ($maxDep > 0 && $amount > $maxDep)) {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => "Deposit amount must be between {$minDep} and {$maxDep} USDT."]);
            exit;
        }

        $proofPath = '';
        if (!empty($_FILES['proof']) && $_FILES['proof']['error'] === UPLOAD_ERR_OK) {
            $ext = strtolower(pathinfo($_FILES['proof']['name'], PATHINFO_EXTENSION));
            if (in_array($ext, ['jpg', 'jpeg', 'png', 'gif', 'webp']) && $_FILES['proof']['size'] <= 10 * 1024 * 1024) {
                $uploadDir = __DIR__ . '/public/uploads';
                if (!is_dir($uploadDir)) {
                    @mkdir($uploadDir, 0755, true);
                }
                $filename = time() . '-' . random_int(100000, 999999) . '.' . $ext;
                if (@move_uploaded_file($_FILES['proof']['tmp_name'], $uploadDir . '/' . $filename)) {
                    $proofPath = '/uploads/' . $filename;
                }
            }
        }

        $now = date('Y-m-d H:i:s');
        $db->prepare("INSERT INTO recharges (user_id, amount, txid, proof_image, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)")
           ->execute([$user['id'], $amount, $txid, $proofPath, $now]);

        echo json_encode(['success' => true, 'message' => 'Deposit voucher submitted! Awaiting administrator confirmation.']);
        exit;
    }

    if ($method === 'GET' && ($route === '/recharge/records' || $route === '/recharge/history')) {
        $user = requireUserAuth($db, $JWT_SECRET);
        $stmt = $db->prepare("SELECT id, amount, txid, proof_image, status, admin_notes, created_at, processed_at FROM recharges WHERE user_id = ? ORDER BY id DESC");
        $stmt->execute([$user['id']]);
        echo json_encode(['success' => true, 'records' => $stmt->fetchAll()]);
        exit;
    }

    // ----------------- ORDERS LIST -----------------
    if ($method === 'GET' && $route === '/orders') {
        $user = requireUserAuth($db, $JWT_SECRET);
        $status = $_GET['status'] ?? 'all';

        if ($status === 'all') {
            $stmt = $db->prepare("SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC");
            $stmt->execute([$user['id']]);
        } else {
            $stmt = $db->prepare("SELECT * FROM orders WHERE user_id = ? AND status = ? ORDER BY id DESC");
            $stmt->execute([$user['id'], $status]);
        }
        $orders = $stmt->fetchAll();
        echo json_encode(['success' => true, 'orders' => $orders]);
        exit;
    }

    // ----------------- WITHDRAWAL SUBMIT -----------------
    if ($method === 'POST' && $route === '/withdraw/submit') {
        $user = requireUserAuth($db, $JWT_SECRET);
        $body = getJsonInput();

        // 1. Must complete all daily tasks first (Client can only withdraw when tasks completed)
        if (intval($user['completed_tasks']) < intval($user['max_daily_tasks'])) {
            http_response_code(400);
            echo json_encode([
                'success' => false,
                'message' => "You must complete all daily tasks ({$user['completed_tasks']}/{$user['max_daily_tasks']} completed) before submitting a withdrawal."
            ]);
            exit;
        }

        // 2. Unfinished orders check
        $stmtUnf = $db->prepare("SELECT COUNT(*) FROM orders WHERE user_id = ? AND status != 'completed'");
        $stmtUnf->execute([$user['id']]);
        if ($stmtUnf->fetchColumn() > 0) {
            http_response_code(400);
            echo json_encode([
                'success' => false,
                'message' => 'You have unfinished orders. Please complete all pending tasks before withdrawing.'
            ]);
            exit;
        }

        $amount = floatval($body['amount'] ?? 0);
        $pin = $body['withdrawal_pin'] ?? '';
        $addr = trim($body['trc20_address'] ?? $user['trc20_address']);

        $minWith = floatval($db->query("SELECT value FROM system_settings WHERE key = 'min_withdraw'")->fetchColumn() ?: 30);
        $maxWith = floatval($db->query("SELECT value FROM system_settings WHERE key = 'max_withdraw'")->fetchColumn() ?: 50000);
        if ($amount < $minWith || ($maxWith > 0 && $amount > $maxWith)) {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => "Withdrawal amount must be between {$minWith} and {$maxWith} USDT."]);
            exit;
        }

        if ($amount > floatval($user['balance'])) {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => 'Insufficient available balance.']);
            exit;
        }

        if ($user['withdrawal_pin'] && $user['withdrawal_pin'] !== $pin) {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => 'Incorrect withdrawal PIN.']);
            exit;
        }

        $now = date('Y-m-d H:i:s');
        $newBal = round(floatval($user['balance']) - $amount, 2);
        $newFrozen = round(floatval($user['frozen_balance']) + $amount, 2);

        $savedAddr = !empty($user['trc20_address']) ? $user['trc20_address'] : $addr;
        $db->prepare("UPDATE users SET balance = ?, frozen_balance = ?, trc20_address = ? WHERE id = ?")->execute([$newBal, $newFrozen, $savedAddr, $user['id']]);
        $db->prepare("INSERT INTO withdrawals (user_id, amount, trc20_address, actual_amount, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)")
           ->execute([$user['id'], $amount, $addr, $amount, $now]);

        echo json_encode(['success' => true, 'message' => "Withdrawal request for {$amount} USDT submitted successfully."]);
        exit;
    }

    if ($method === 'GET' && ($route === '/withdraw/records' || $route === '/withdraw/history')) {
        $user = requireUserAuth($db, $JWT_SECRET);
        $stmt = $db->prepare("SELECT id, amount, trc20_address, fee, actual_amount, status, admin_notes, created_at, processed_at FROM withdrawals WHERE user_id = ? ORDER BY id DESC");
        $stmt->execute([$user['id']]);
        echo json_encode(['success' => true, 'records' => $stmt->fetchAll()]);
        exit;
    }

    // =================================================================
    // 4. ADMIN HQ CONTROL ROUTES
    // =================================================================
    if ($method === 'POST' && $route === '/admin/login') {
        $body = getJsonInput();
        $username = trim($body['username'] ?? '');
        $normUser = strtolower($username);
        $password = $body['password'] ?? '';

        $stmt = $db->prepare("SELECT * FROM admins WHERE LOWER(username) = LOWER(?) LIMIT 1");
        $stmt->execute([$normUser]);
        $admin = $stmt->fetch();

        $valid = ($admin && password_verify($password, $admin['password_hash']));

        if (!$valid) {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => 'Invalid admin credentials. Please verify your username and password.']);
            exit;
        }

        $token = generateToken(['adminId' => $admin['id'], 'username' => $admin['username'], 'role' => $admin['role']], $JWT_SECRET);
        unset($admin['password_hash']);
        echo json_encode(['success' => true, 'token' => $token, 'admin' => $admin]);
        exit;
    }

    // Admin Dashboard Stats (RBAC: Superadmin sees platform-wide; Agents see only their assigned clients)
    if ($method === 'GET' && $route === '/admin/dashboard-stats') {
        $admin = requireAdminAuth($db, $JWT_SECRET);
        $whereUser = getAdminUserFilterSql($admin, 'u');

        $totalUsers = $db->query("SELECT COUNT(*) FROM users u WHERE {$whereUser}")->fetchColumn();
        $totalBal = $db->query("SELECT COALESCE(SUM(u.balance), 0) FROM users u WHERE {$whereUser}")->fetchColumn();
        $pendingRecharges = $db->query("
            SELECT COUNT(*) FROM recharges r 
            JOIN users u ON r.user_id = u.id 
            WHERE r.status = 'pending' AND {$whereUser}
        ")->fetchColumn();
        $pendingWithdrawals = $db->query("
            SELECT COUNT(*) FROM withdrawals w 
            JOIN users u ON w.user_id = u.id 
            WHERE w.status = 'pending' AND {$whereUser}
        ")->fetchColumn();
        $completedOrders = $db->query("
            SELECT COUNT(*) FROM orders o 
            JOIN users u ON o.user_id = u.id 
            WHERE o.status = 'completed' AND {$whereUser}
        ")->fetchColumn();
        $activeLucky = $db->query("
            SELECT COUNT(*) FROM lucky_order_triggers l 
            JOIN users u ON l.user_id = u.id 
            WHERE l.is_active = 1 AND {$whereUser}
        ")->fetchColumn();
        $pendingVip = $db->query("
            SELECT COUNT(*) FROM vip_upgrade_requests vr
            JOIN users u ON vr.user_id = u.id
            WHERE vr.status = 'pending' AND {$whereUser}
        ")->fetchColumn();

        if ($admin['role'] === 'superadmin') {
            $activeTokens = $db->query("SELECT COUNT(*) FROM admin_invite_codes WHERE status = 'active'")->fetchColumn();
        } else {
            $stmtTokens = $db->prepare("SELECT COUNT(*) FROM admin_invite_codes WHERE status = 'active' AND LOWER(created_by) = LOWER(?)");
            $stmtTokens->execute([$admin['username']]);
            $activeTokens = $stmtTokens->fetchColumn();
        }

        echo json_encode([
            'success' => true,
            'caller_role' => $admin['role'],
            'stats' => [
                'total_users' => intval($totalUsers),
                'total_user_balance' => round(floatval($totalBal), 2),
                'pending_recharges' => intval($pendingRecharges),
                'pending_withdrawals' => intval($pendingWithdrawals),
                'completed_orders' => intval($completedOrders),
                'active_lucky_triggers' => intval($activeLucky),
                'active_tokens' => intval($activeTokens),
                'pending_vip_requests' => intval($pendingVip)
            ]
        ]);
        exit;
    }

    // Admin Users List & Creation (RBAC: Scoped to own invited/added/assigned users for non-superadmin)
    if ($method === 'GET' && $route === '/admin/users') {
        $admin = requireAdminAuth($db, $JWT_SECRET, ['superadmin', 'manager', 'agent', 'finance', 'operations']);
        $whereUser = getAdminUserFilterSql($admin, 'u');
        $stmt = $db->query("SELECT u.id, u.username, u.balance, u.frozen_balance, u.team_commission_unclaimed, u.completed_tasks, u.max_daily_tasks, u.max_profit, u.cycle_profit, u.vip_level, u.invite_code, u.invited_by, u.status, u.tasks_allowed, u.bound_partner_id, u.bound_partner_username, u.assigned_admin_id, u.assigned_admin_username, u.created_by_admin, u.created_at FROM users u WHERE {$whereUser} ORDER BY u.id DESC");
        echo json_encode(['success' => true, 'users' => $stmt->fetchAll(), 'caller_role' => $admin['role'], 'caller_username' => $admin['username']]);
        exit;
    }

    if ($method === 'POST' && $route === '/admin/users') {
        $admin = requireAdminAuth($db, $JWT_SECRET, ['superadmin', 'manager', 'agent', 'operations']);
        $body = getJsonInput();
        $username = trim($body['username'] ?? '');
        $password = $body['password'] ?? '';
        $balance = floatval($body['balance'] ?? 0);
        $dailyTasks = intval($body['max_daily_tasks'] ?? 60);
        $maxProfit = floatval($body['max_profit'] ?? 10.00);
        $vip = intval($body['vip_level'] ?? 1);
        $pin = trim($body['withdrawal_pin'] ?? '');
        if (!preg_match('/^\d{4,6}$/', $pin)) {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => 'A 4 to 6 digit withdrawal PIN is required.']);
            exit;
        }
        $code = strtoupper(trim($body['invite_code'] ?? generateRandomCode(8)));
        $tasksAllowed = isset($body['tasks_allowed']) ? intval($body['tasks_allowed']) : 1;
        $now = date('Y-m-d H:i:s');

        // RBAC: Non-superadmin automatically assigns new user to themselves
        $assignedId = ($admin['role'] === 'superadmin' && !empty($body['assigned_admin_id'])) ? intval($body['assigned_admin_id']) : $admin['id'];
        $assignedName = ($admin['role'] === 'superadmin' && !empty($body['assigned_admin_username'])) ? trim($body['assigned_admin_username']) : $admin['username'];

        $hash = password_hash($password, PASSWORD_BCRYPT);
        $insert = $db->prepare("INSERT INTO users (username, password_hash, withdrawal_pin, invite_code, balance, completed_tasks, max_daily_tasks, max_profit, cycle_profit, vip_level, tasks_allowed, assigned_admin_id, assigned_admin_username, created_by_admin, created_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?, 0.00, ?, ?, ?, ?, ?, ?)");
        $insert->execute([$username, $hash, $pin, $code, $balance, $dailyTasks, $maxProfit, $vip, $tasksAllowed, $assignedId, $assignedName, $admin['username'], $now]);
        $newId = $db->lastInsertId();

        echo json_encode([
            'success' => true,
            'message' => "User {$username} created successfully!",
            'user' => [
                'id' => $newId,
                'username' => $username,
                'balance' => $balance,
                'max_daily_tasks' => $dailyTasks,
                'max_profit' => $maxProfit,
                'invite_code' => $code,
                'tasks_allowed' => $tasksAllowed,
                'assigned_admin_username' => $assignedName
            ]
        ]);
        exit;
    }

    // Get Single User Orders / Task Details (RBAC: Only superadmin or user's assigned agent can view tasks)
    if ($method === 'GET' && preg_match('#^/admin/users/(\d+)/orders$#', $route, $m)) {
        $admin = requireAdminAuth($db, $JWT_SECRET, ['superadmin', 'manager', 'agent', 'finance', 'operations']);
        $uid = intval($m[1]);
        $userStmt = $db->prepare("SELECT * FROM users WHERE id = ?");
        $userStmt->execute([$uid]);
        $targetUser = $userStmt->fetch();
        if (!$targetUser) {
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => 'User not found.']);
            exit;
        }
        if (!canAdminAccessUser($admin, $targetUser)) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'Access denied. You can only view tasks of your own assigned clients.']);
            exit;
        }
        $stmtOrders = $db->prepare("SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT 100");
        $stmtOrders->execute([$uid]);
        echo json_encode([
            'success' => true,
            'orders' => $stmtOrders->fetchAll(),
            'user' => [
                'id' => $targetUser['id'],
                'username' => $targetUser['username'],
                'completed_tasks' => $targetUser['completed_tasks'],
                'max_daily_tasks' => $targetUser['max_daily_tasks'],
                'cycle_profit' => $targetUser['cycle_profit'],
                'balance' => $targetUser['balance'],
                'tasks_allowed' => $targetUser['tasks_allowed'],
                'assigned_admin_username' => $targetUser['assigned_admin_username']
            ]
        ]);
        exit;
    }

    // Superadmin: Assign User to an Agent / Sub-Admin
    if ($method === 'POST' && preg_match('#^/admin/users/(\d+)/assign-agent$#', $route, $m)) {
        $admin = requireAdminAuth($db, $JWT_SECRET, ['superadmin']);
        $uid = intval($m[1]);
        $body = getJsonInput();
        $targetAdminId = !empty($body['agent_id']) ? intval($body['agent_id']) : (!empty($body['admin_id']) ? intval($body['admin_id']) : null);
        $targetAdminName = trim($body['admin_username'] ?? $body['agent_username'] ?? '');

        if ($targetAdminId && empty($targetAdminName)) {
            $admStmt = $db->prepare("SELECT username FROM admins WHERE id = ?");
            $admStmt->execute([$targetAdminId]);
            $targetAdminName = $admStmt->fetchColumn() ?: null;
        }

        $db->prepare("UPDATE users SET assigned_admin_id = ?, assigned_admin_username = ? WHERE id = ?")
           ->execute([$targetAdminId, $targetAdminName, $uid]);

        echo json_encode(['success' => true, 'message' => "User #{$uid} assigned to " . ($targetAdminName ?: 'Platform (Unassigned)')]);
        exit;
    }

    // List of Active Agents for Superadmin Assignment Dropdown
    if ($method === 'GET' && $route === '/admin/agents-list') {
        requireAdminAuth($db, $JWT_SECRET, ['superadmin', 'manager', 'agent']);
        $stmt = $db->query("SELECT id, username, role FROM admins WHERE role IN ('agent', 'manager', 'finance', 'operations') ORDER BY username ASC");
        echo json_encode(['success' => true, 'agents' => $stmt->fetchAll()]);
        exit;
    }

    // Admin Delete User (Superadmin only)
    if ($method === 'DELETE' && preg_match('#^/admin/users/(\d+)$#', $route, $m)) {
        requireAdminAuth($db, $JWT_SECRET, ['superadmin']);
        $uid = intval($m[1]);
        $db->prepare("DELETE FROM users WHERE id = ?")->execute([$uid]);
        echo json_encode(['success' => true, 'message' => "User #{$uid} deleted successfully."]);
        exit;
    }

    // Adjust Balance (Supports ± delta or exact balance, allows negative values freely)
    if ($method === 'POST' && preg_match('#^/admin/users/(\d+)/adjust-balance$#', $route, $m)) {
        $admin = requireAdminAuth($db, $JWT_SECRET, ['superadmin', 'manager', 'agent', 'finance', 'operations']);
        $uid = intval($m[1]);
        $stmtUser = $db->prepare("SELECT * FROM users WHERE id = ?");
        $stmtUser->execute([$uid]);
        $targetUser = $stmtUser->fetch();
        if (!$targetUser) {
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => 'User not found.']);
            exit;
        }
        if (!canAdminAccessUser($admin, $targetUser)) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'Access denied. You can only adjust balance for your assigned clients.']);
            exit;
        }
        $body = getJsonInput();

        if (isset($body['exact_balance']) && is_numeric($body['exact_balance'])) {
            $newBal = round(floatval($body['exact_balance']), 2);
            $db->prepare("UPDATE users SET balance = ? WHERE id = ?")->execute([$newBal, $uid]);
            echo json_encode(['success' => true, 'message' => "Balance set directly to {$newBal} USDT."]);
        } else {
            $amt = floatval($body['amount'] ?? 0);
            $db->prepare("UPDATE users SET balance = ROUND(balance + ?, 2) WHERE id = ?")->execute([$amt, $uid]);
            $stmtCur = $db->prepare("SELECT balance FROM users WHERE id = ?");
            $stmtCur->execute([$uid]);
            $curBal = floatval($stmtCur->fetchColumn());
            echo json_encode(['success' => true, 'message' => "Balance adjusted by {$amt} USDT. Current balance: {$curBal} USDT."]);
        }
        exit;
    }

    // Adjust Tasks & Max Profit
    if ($method === 'POST' && preg_match('#^/admin/users/(\d+)/update-tasks$#', $route, $m)) {
        $admin = requireAdminAuth($db, $JWT_SECRET, ['superadmin', 'manager', 'agent', 'operations']);
        $uid = intval($m[1]);
        $stmtUser = $db->prepare("SELECT * FROM users WHERE id = ?");
        $stmtUser->execute([$uid]);
        $targetUser = $stmtUser->fetch();
        if (!$targetUser) {
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => 'User not found.']);
            exit;
        }
        if (!canAdminAccessUser($admin, $targetUser)) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'Access denied. You can only update tasks for your assigned clients.']);
            exit;
        }
        $body = getJsonInput();
        $comp = intval($body['completed_tasks'] ?? 0);
        $max = intval($body['max_daily_tasks'] ?? 60);
        $profit = floatval($body['max_profit'] ?? 10.00);
        $resetCycle = !empty($body['reset_cycle_profit']) || ($comp === 0);

        if ($resetCycle) {
            $db->prepare("UPDATE users SET completed_tasks = ?, max_daily_tasks = ?, max_profit = ?, cycle_profit = 0.00 WHERE id = ?")->execute([$comp, $max, $profit, $uid]);
        } else {
            $db->prepare("UPDATE users SET completed_tasks = ?, max_daily_tasks = ?, max_profit = ? WHERE id = ?")->execute([$comp, $max, $profit, $uid]);
        }
        if (isset($body['tasks_allowed'])) {
            $db->prepare("UPDATE users SET tasks_allowed = ? WHERE id = ?")->execute([intval($body['tasks_allowed']), $uid]);
        }
        echo json_encode(['success' => true, 'message' => "Task progress and max profit updated! ({$comp}/{$max} tasks, Max Profit: {$profit} USDT)"]);
        exit;
    }

    // Toggle User Status
    if ($method === 'POST' && preg_match('#^/admin/users/(\d+)/toggle-status$#', $route, $m)) {
        $admin = requireAdminAuth($db, $JWT_SECRET, ['superadmin', 'manager', 'agent', 'operations']);
        $uid = intval($m[1]);
        $stmt = $db->prepare("SELECT * FROM users WHERE id = ?");
        $stmt->execute([$uid]);
        $targetUser = $stmt->fetch();
        if (!$targetUser) {
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => 'User not found.']);
            exit;
        }
        if (!canAdminAccessUser($admin, $targetUser)) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'Access denied. You can only manage your assigned clients.']);
            exit;
        }
        $status = $targetUser['status'] === 'active' ? 'suspended' : 'active';
        $db->prepare("UPDATE users SET status = ? WHERE id = ?")->execute([$status, $uid]);
        echo json_encode(['success' => true, 'message' => "User status set to {$status}."]);
        exit;
    }

    // Toggle User Tasks Allowed (Start / Stop Tasks)
    if ($method === 'POST' && preg_match('#^/admin/users/(\d+)/toggle-tasks$#', $route, $m)) {
        $admin = requireAdminAuth($db, $JWT_SECRET, ['superadmin', 'manager', 'agent', 'operations']);
        $uid = intval($m[1]);
        $stmt = $db->prepare("SELECT * FROM users WHERE id = ?");
        $stmt->execute([$uid]);
        $targetUser = $stmt->fetch();
        if (!$targetUser) {
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => 'User not found.']);
            exit;
        }
        if (!canAdminAccessUser($admin, $targetUser)) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'Access denied. You can only manage your assigned clients.']);
            exit;
        }
        $curr = $targetUser['tasks_allowed'];
        $newStatus = ($curr == 1 || $curr === null) ? 0 : 1;
        $db->prepare("UPDATE users SET tasks_allowed = ? WHERE id = ?")->execute([$newStatus, $uid]);
        echo json_encode([
            'success' => true,
            'tasks_allowed' => $newStatus,
            'message' => $newStatus ? "Task matching started/allowed for user!" : "Task matching stopped/paused for user!"
        ]);
        exit;
    }

    // Admin Bind Partner to User
    if ($method === 'POST' && preg_match('#^/admin/users/(\d+)/bind-partner$#', $route, $m)) {
        $admin = requireAdminAuth($db, $JWT_SECRET, ['superadmin', 'manager', 'agent']);
        $uid = intval($m[1]);
        $body = getJsonInput();
        $target = trim($body['partner_username'] ?? '');

        $currStmt = $db->prepare("SELECT id, username, bound_partner_id, assigned_admin_id, assigned_admin_username, created_by_admin, invited_by FROM users WHERE id = ?");
        $currStmt->execute([$uid]);
        $curr = $currStmt->fetch();
        if (!$curr) {
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => 'User not found.']);
            exit;
        }
        if (!canAdminAccessUser($admin, $curr)) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'Access denied. You can only bind partners for your assigned clients.']);
            exit;
        }

        if (empty($target)) {
            // Unbind
            if (!empty($curr['bound_partner_id'])) {
                $db->prepare("UPDATE users SET bound_partner_id = NULL, bound_partner_username = NULL, partner_bound_at = NULL WHERE id = ?")->execute([$curr['bound_partner_id']]);
            }
            $db->prepare("UPDATE users SET bound_partner_id = NULL, bound_partner_username = NULL, partner_bound_at = NULL WHERE id = ?")->execute([$uid]);
            echo json_encode(['success' => true, 'message' => "Partner unbound for {$curr['username']}."]);
            exit;
        }

        $partnerStmt = $db->prepare("SELECT id, username, bound_partner_id FROM users WHERE LOWER(username) = LOWER(?)");
        $partnerStmt->execute([$target]);
        $p = $partnerStmt->fetch();
        if (!$p) {
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => "Partner user '{$target}' not found."]);
            exit;
        }
        if ($p['id'] == $uid) {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => 'Cannot bind user with themselves.']);
            exit;
        }

        // Mutual bind
        $now = date('Y-m-d H:i:s');
        $db->prepare("UPDATE users SET bound_partner_id = ?, bound_partner_username = ?, partner_bound_at = ? WHERE id = ?")->execute([$p['id'], $p['username'], $now, $uid]);
        $db->prepare("UPDATE users SET bound_partner_id = ?, bound_partner_username = ?, partner_bound_at = ? WHERE id = ?")->execute([$uid, $curr['username'], $now, $p['id']]);

        echo json_encode(['success' => true, 'message' => "Users {$curr['username']} and {$p['username']} successfully bound as a 2-person team!"]);
        exit;
    }

    // Admin Credit Partner Commission (Natural Appearance)
    if ($method === 'POST' && preg_match('#^/admin/users/(\d+)/credit-commission$#', $route, $m)) {
        $admin = requireAdminAuth($db, $JWT_SECRET, ['superadmin', 'manager', 'agent']);
        $uid = intval($m[1]);
        $body = getJsonInput();
        $amt = floatval($body['amount'] ?? 0);
        $userStmt = $db->prepare("SELECT id, username, bound_partner_username, assigned_admin_id, assigned_admin_username, created_by_admin, invited_by FROM users WHERE id = ?");
        $userStmt->execute([$uid]);
        $user = $userStmt->fetch();

        if ($amt <= 0 || !$user) {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => 'Invalid amount or user not found.']);
            exit;
        }
        if (!canAdminAccessUser($admin, $user)) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'Access denied. You can only credit commission for your assigned clients.']);
            exit;
        }

        $now = date('Y-m-d H:i:s');
        $db->prepare("UPDATE users SET team_commission_unclaimed = team_commission_unclaimed + ? WHERE id = ?")->execute([$amt, $uid]);

        // Natural log
        $partnerLabel = $user['bound_partner_username'] ? "Partner {$user['bound_partner_username']}" : "VIP Partner Team";
        $logNo = 'REW' . date('YmdHis') . random_int(100, 999);
        $db->prepare("INSERT INTO orders (order_no, user_id, product_name, product_image, amount, commission, status, is_lucky_order, created_at) VALUES (?, ?, ?, '', 0, ?, 'completed', 0, ?)")
           ->execute([$logNo, $uid, "VIP Team 60-Task Cycle Completion Reward (10% Bonus from {$partnerLabel})", $amt, $now]);

        echo json_encode(['success' => true, 'message' => "Credited {$amt} USDT partner commission to {$user['username']}!"]);
        exit;
    }

    // Inject Lucky Order / Scheduled Minus Trigger (Supports multiple triggers & specific order numbers)
    if ($method === 'POST' && preg_match('#^/admin/users/(\d+)/inject-lucky-order$#', $route, $m)) {
        $admin = requireAdminAuth($db, $JWT_SECRET, ['superadmin', 'manager', 'agent']);
        $uid = intval($m[1]);
        $stmtUser = $db->prepare("SELECT * FROM users WHERE id = ?");
        $stmtUser->execute([$uid]);
        $targetUser = $stmtUser->fetch();
        if (!$targetUser) {
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => 'User not found.']);
            exit;
        }
        if (!canAdminAccessUser($admin, $targetUser)) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'Access denied. You can only inject lucky orders for your assigned clients.']);
            exit;
        }
        $body = getJsonInput();

        $triggerType = $body['trigger_type'] ?? 'next';
        $targetTask = !empty($body['target_task_number']) ? intval($body['target_task_number']) : null;
        $amount = floatval($body['amount'] ?? 315.72);
        $return = floatval($body['expected_return'] ?? 18.94);
        $minusAmt = floatval($body['minus_amount'] ?? 0);
        $prod = $body['product_name'] ?? 'Sony PlayStation 5 Pro & PS VR2 Master Combo Bundle';
        $now = date('Y-m-d H:i:s');

        $db->prepare("INSERT INTO lucky_order_triggers (user_id, trigger_type, target_task_number, amount, expected_return, minus_amount, product_name, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)")
           ->execute([$uid, $triggerType, $targetTask, $amount, $return, $minusAmt, $prod, $now]);

        $targetDesc = ($triggerType === 'task_number' && $targetTask) ? "at Task #{$targetTask}" : "on next matching click";
        echo json_encode(['success' => true, 'message' => "Order minus / deficit trigger scheduled {$targetDesc}!"]);
        exit;
    }

    // List Lucky Orders
    if ($method === 'GET' && $route === '/admin/lucky-orders') {
        $admin = requireAdminAuth($db, $JWT_SECRET, ['superadmin', 'manager', 'agent']);
        $filter = getAdminUserFilterSql($admin, 'u');
        $stmt = $db->query("
            SELECT l.*, u.username, u.balance as user_balance
            FROM lucky_order_triggers l
            JOIN users u ON l.user_id = u.id
            WHERE ${filter}
            ORDER BY l.id DESC
        ");
        echo json_encode(['success' => true, 'lucky_orders' => $stmt->fetchAll()]);
        exit;
    }

    if ($method === 'DELETE' && preg_match('#^/admin/lucky-orders/(\d+)$#', $route, $m)) {
        $admin = requireAdminAuth($db, $JWT_SECRET, ['superadmin', 'manager', 'agent']);
        $trigId = intval($m[1]);
        $stmt = $db->prepare("
            SELECT l.*, u.assigned_admin_id, u.assigned_admin_username, u.created_by_admin, u.invited_by
            FROM lucky_order_triggers l
            JOIN users u ON l.user_id = u.id
            WHERE l.id = ?
        ");
        $stmt->execute([$trigId]);
        $trig = $stmt->fetch();
        if (!$trig) {
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => 'Trigger not found.']);
            exit;
        }
        if (!canAdminAccessUser($admin, $trig)) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'Access denied. You can only delete triggers for your assigned clients.']);
            exit;
        }
        $db->prepare("DELETE FROM lucky_order_triggers WHERE id = ?")->execute([$trigId]);
        echo json_encode(['success' => true, 'message' => 'Trigger deleted.']);
        exit;
    }

    // Admin Direct Set VIP Tier for Any User
    if ($method === 'POST' && preg_match('#^/admin/users/(\d+)/set-vip$#', $route, $m)) {
        $admin = requireAdminAuth($db, $JWT_SECRET, ['superadmin', 'manager', 'agent', 'operations']);
        $uid = intval($m[1]);
        $stmtUser = $db->prepare("SELECT * FROM users WHERE id = ?");
        $stmtUser->execute([$uid]);
        $targetUser = $stmtUser->fetch();
        if (!$targetUser) {
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => 'User not found.']);
            exit;
        }
        if (!canAdminAccessUser($admin, $targetUser)) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'Access denied. You can only manage VIP level for your assigned clients.']);
            exit;
        }

        $body = getJsonInput();
        $newVip = max(1, min(5, intval($body['vip_level'] ?? 1)));
        $tierCfg = getVipTierConfig($db, $newVip);
        $dailyTasks = isset($body['max_daily_tasks']) && intval($body['max_daily_tasks']) > 0 ? intval($body['max_daily_tasks']) : $tierCfg['daily_tasks'];
        $maxProfit = isset($body['max_profit']) && floatval($body['max_profit']) >= 0 ? floatval($body['max_profit']) : $tierCfg['max_profit'];

        $db->prepare("UPDATE users SET vip_level = ?, max_daily_tasks = ?, max_profit = ? WHERE id = ?")
           ->execute([$newVip, $dailyTasks, $maxProfit, $uid]);

        if ($newVip >= 2) {
            $now = date('Y-m-d H:i:s');
            $db->prepare("UPDATE vip_upgrade_requests SET status = 'approved', admin_notes = ?, reviewed_by = ?, processed_at = ? WHERE user_id = ? AND status = 'pending'")
               ->execute(["Upgraded directly to VIP {$newVip} by {$admin['username']}", $admin['username'], $now, $uid]);
        }

        echo json_encode([
            'success' => true,
            'message' => "{$targetUser['username']} updated to VIP {$newVip} ({$dailyTasks} daily tasks, max profit \${$maxProfit})."
        ]);
        exit;
    }

    // Admin VIP 2 Criteria & Config
    if ($method === 'GET' && $route === '/admin/vip-config') {
        $admin = requireAdminAuth($db, $JWT_SECRET, ['superadmin', 'manager', 'agent', 'operations']);
        echo json_encode([
            'success' => true,
            'caller_role' => $admin['role'],
            'config' => [
                'vip2_min_balance' => floatval(getSettingVal($db, 'vip2_min_balance', '500')),
                'vip2_min_orders' => intval(getSettingVal($db, 'vip2_min_orders', '60')),
                'vip2_min_referrals' => intval(getSettingVal($db, 'vip2_min_referrals', '2')),
                'vip2_daily_tasks' => intval(getSettingVal($db, 'vip2_daily_tasks', '70')),
                'vip2_commission_rate' => floatval(getSettingVal($db, 'vip2_commission_rate', '0.008')),
                'vip2_max_profit' => floatval(getSettingVal($db, 'vip2_max_profit', '20.00')),
                'vip2_require_approval' => getSettingVal($db, 'vip2_require_approval', '1')
            ]
        ]);
        exit;
    }

    if ($method === 'POST' && $route === '/admin/vip-config') {
        requireAdminAuth($db, $JWT_SECRET, ['superadmin']);
        $body = getJsonInput();
        $allowedKeys = ['vip2_min_balance', 'vip2_min_orders', 'vip2_min_referrals', 'vip2_daily_tasks', 'vip2_commission_rate', 'vip2_max_profit', 'vip2_require_approval'];
        $stmt = $db->prepare("INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)");
        foreach ($allowedKeys as $k) {
            if (isset($body[$k])) {
                $stmt->execute([$k, strval($body[$k])]);
            }
        }
        echo json_encode(['success' => true, 'message' => 'VIP 2 criteria and reward settings updated!']);
        exit;
    }

    // Admin VIP Upgrade Requests Queue
    if ($method === 'GET' && $route === '/admin/vip-requests') {
        $admin = requireAdminAuth($db, $JWT_SECRET, ['superadmin', 'manager', 'agent', 'operations']);
        $filter = getAdminUserFilterSql($admin, 'u');
        $stmt = $db->query("
            SELECT vr.*, u.username, u.balance as live_balance, u.vip_level as live_vip, u.invite_code, u.completed_tasks, u.max_daily_tasks
            FROM vip_upgrade_requests vr
            JOIN users u ON vr.user_id = u.id
            WHERE {$filter}
            ORDER BY CASE WHEN vr.status = 'pending' THEN 0 ELSE 1 END, vr.id DESC
        ");
        $rows = $stmt->fetchAll() ?: [];
        foreach ($rows as &$row) {
            $eval = evaluateVip2Eligibility($db, ['id' => $row['user_id'], 'balance' => $row['live_balance'], 'invite_code' => $row['invite_code']]);
            $row['live_eligible'] = $eval['eligible'];
            $row['live_orders'] = $eval['progress']['completed_orders'];
            $row['live_referrals'] = $eval['progress']['referrals'];
        }
        echo json_encode(['success' => true, 'requests' => $rows]);
        exit;
    }

    if ($method === 'POST' && preg_match('#^/admin/vip-requests/(\d+)/process$#', $route, $m)) {
        $admin = requireAdminAuth($db, $JWT_SECRET, ['superadmin', 'manager', 'agent', 'operations']);
        $reqId = intval($m[1]);
        $stmt = $db->prepare("
            SELECT vr.*, u.username, u.assigned_admin_id, u.assigned_admin_username, u.created_by_admin, u.invited_by
            FROM vip_upgrade_requests vr
            JOIN users u ON vr.user_id = u.id
            WHERE vr.id = ?
        ");
        $stmt->execute([$reqId]);
        $vipReq = $stmt->fetch();
        if (!$vipReq) {
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => 'VIP upgrade request not found.']);
            exit;
        }
        if (!canAdminAccessUser($admin, $vipReq)) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'Access denied. You can only review VIP requests for your assigned clients.']);
            exit;
        }
        if ($vipReq['status'] !== 'pending') {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => 'This VIP request has already been processed.']);
            exit;
        }

        $body = getJsonInput();
        $action = $body['action'] ?? 'approve';
        $notes = trim($body['notes'] ?? '');
        $now = date('Y-m-d H:i:s');

        if ($action === 'approve') {
            $targetVip = intval($vipReq['requested_vip'] ?? 2);
            $tierCfg = getVipTierConfig($db, $targetVip);
            $db->prepare("UPDATE vip_upgrade_requests SET status = 'approved', admin_notes = ?, reviewed_by = ?, processed_at = ? WHERE id = ?")
               ->execute([$notes ?: "Approved for VIP {$targetVip}", $admin['username'], $now, $reqId]);
            $db->prepare("UPDATE users SET vip_level = ?, max_daily_tasks = ?, max_profit = ? WHERE id = ?")
               ->execute([$targetVip, $tierCfg['daily_tasks'], $tierCfg['max_profit'], $vipReq['user_id']]);
            echo json_encode(['success' => true, 'message' => "Approved! {$vipReq['username']} is now VIP {$targetVip} ({$tierCfg['daily_tasks']} daily tasks)."]);
        } else {
            $db->prepare("UPDATE vip_upgrade_requests SET status = 'rejected', admin_notes = ?, reviewed_by = ?, processed_at = ? WHERE id = ?")
               ->execute([$notes ?: 'Requirements not verified', $admin['username'], $now, $reqId]);
            echo json_encode(['success' => true, 'message' => "VIP upgrade request for {$vipReq['username']} rejected."]);
        }
        exit;
    }

    // Recharges Approval
    if ($method === 'GET' && $route === '/admin/recharges') {
        $admin = requireAdminAuth($db, $JWT_SECRET, ['superadmin', 'finance', 'manager', 'agent']);
        $filter = getAdminUserFilterSql($admin, 'u');
        $stmt = $db->query("
            SELECT r.*, u.username, u.balance as user_balance
            FROM recharges r
            JOIN users u ON r.user_id = u.id
            WHERE ${filter}
            ORDER BY r.id DESC
        ");
        echo json_encode(['success' => true, 'recharges' => $stmt->fetchAll()]);
        exit;
    }

    if ($method === 'POST' && preg_match('#^/admin/recharges/(\d+)/process$#', $route, $m)) {
        $admin = requireAdminAuth($db, $JWT_SECRET, ['superadmin', 'finance', 'manager', 'agent']);
        $rid = intval($m[1]);
        $stmt = $db->prepare("
            SELECT r.*, u.assigned_admin_id, u.assigned_admin_username, u.created_by_admin, u.invited_by
            FROM recharges r
            JOIN users u ON r.user_id = u.id
            WHERE r.id = ?
        ");
        $stmt->execute([$rid]);
        $recharge = $stmt->fetch();
        if (!$recharge) {
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => 'Recharge not found.']);
            exit;
        }
        if (!canAdminAccessUser($admin, $recharge)) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'Access denied. You can only manage recharges for your assigned clients.']);
            exit;
        }

        if ($recharge['status'] !== 'pending') {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => 'This recharge request has already been processed.']);
            exit;
        }

        $body = getJsonInput();
        $action = $body['action'] ?? 'approve';
        $notes = trim($body['notes'] ?? '');
        $now = date('Y-m-d H:i:s');

        if ($action === 'approve') {
            $db->prepare("UPDATE recharges SET status = 'approved', admin_notes = ?, processed_at = ? WHERE id = ?")->execute([$notes ?: 'Approved by admin', $now, $rid]);
            $db->prepare("UPDATE users SET balance = balance + ? WHERE id = ?")->execute([$recharge['amount'], $recharge['user_id']]);
            echo json_encode(['success' => true, 'message' => "Recharge approved! {$recharge['amount']} USDT credited to user."]);
        } else {
            $db->prepare("UPDATE recharges SET status = 'rejected', admin_notes = ?, processed_at = ? WHERE id = ?")->execute([$notes ?: 'Rejected by admin', $now, $rid]);
            echo json_encode(['success' => true, 'message' => 'Recharge rejected.']);
        }
        exit;
    }

    // Withdrawals Approval
    if ($method === 'GET' && $route === '/admin/withdrawals') {
        $admin = requireAdminAuth($db, $JWT_SECRET, ['superadmin', 'finance', 'manager', 'agent']);
        $filter = getAdminUserFilterSql($admin, 'u');
        $stmt = $db->query("
            SELECT w.*, u.username, u.balance as user_balance
            FROM withdrawals w
            JOIN users u ON w.user_id = u.id
            WHERE ${filter}
            ORDER BY w.id DESC
        ");
        echo json_encode(['success' => true, 'withdrawals' => $stmt->fetchAll()]);
        exit;
    }

    if ($method === 'POST' && preg_match('#^/admin/withdrawals/(\d+)/process$#', $route, $m)) {
        $admin = requireAdminAuth($db, $JWT_SECRET, ['superadmin', 'finance', 'manager', 'agent']);
        $wid = intval($m[1]);
        $stmt = $db->prepare("
            SELECT w.*, u.assigned_admin_id, u.assigned_admin_username, u.created_by_admin, u.invited_by
            FROM withdrawals w
            JOIN users u ON w.user_id = u.id
            WHERE w.id = ?
        ");
        $stmt->execute([$wid]);
        $withdrawal = $stmt->fetch();
        if (!$withdrawal) {
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => 'Withdrawal not found.']);
            exit;
        }
        if (!canAdminAccessUser($admin, $withdrawal)) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'Access denied. You can only manage withdrawals for your assigned clients.']);
            exit;
        }

        if ($withdrawal['status'] !== 'pending') {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => 'This withdrawal request has already been processed.']);
            exit;
        }

        $body = getJsonInput();
        $action = $body['action'] ?? 'approve';
        $notes = trim($body['notes'] ?? '');
        $now = date('Y-m-d H:i:s');

        if ($action === 'approve') {
            $db->prepare("UPDATE withdrawals SET status = 'approved', admin_notes = ?, processed_at = ? WHERE id = ?")->execute([$notes ?: 'Transfer sent', $now, $wid]);
            $db->prepare("UPDATE users SET frozen_balance = MAX(0, frozen_balance - ?) WHERE id = ?")->execute([$withdrawal['amount'], $withdrawal['user_id']]);
            echo json_encode(['success' => true, 'message' => 'Withdrawal approved. Funds marked sent.']);
        } else {
            $db->prepare("UPDATE withdrawals SET status = 'rejected', admin_notes = ?, processed_at = ? WHERE id = ?")->execute([$notes ?: 'Rejected by admin', $now, $wid]);
            $db->prepare("UPDATE users SET balance = balance + ?, frozen_balance = MAX(0, frozen_balance - ?) WHERE id = ?")->execute([$withdrawal['amount'], $withdrawal['amount'], $withdrawal['user_id']]);
            echo json_encode(['success' => true, 'message' => 'Withdrawal rejected and balance refunded to user.']);
        }
        exit;
    }

    // Admin Products Catalog
    if ($method === 'GET' && $route === '/admin/products') {
        requireAdminAuth($db, $JWT_SECRET);
        $stmt = $db->query("SELECT * FROM products ORDER BY id DESC");
        echo json_encode(['success' => true, 'products' => $stmt->fetchAll()]);
        exit;
    }

    if ($method === 'POST' && $route === '/admin/products') {
        requireAdminAuth($db, $JWT_SECRET, ['superadmin', 'manager', 'agent']);
        $body = getJsonInput();
        $db->prepare("INSERT INTO products (name, price, commission_rate, image_url, category) VALUES (?, ?, ?, ?, ?)")
           ->execute([$body['name'], floatval($body['price']), floatval($body['commission_rate'] ?? 0.006), $body['image_url'] ?? '', $body['category'] ?? 'Tech & Electronics']);
        echo json_encode(['success' => true, 'message' => 'Product added!']);
        exit;
    }

    if ($method === 'DELETE' && preg_match('#^/admin/products/(\d+)$#', $route, $m)) {
        requireAdminAuth($db, $JWT_SECRET, ['superadmin', 'manager', 'agent']);
        $db->prepare("DELETE FROM products WHERE id = ?")->execute([intval($m[1])]);
        echo json_encode(['success' => true, 'message' => 'Product deleted.']);
        exit;
    }

    // Admin Invite Codes
    if ($method === 'GET' && $route === '/admin/invite-codes') {
        $admin = requireAdminAuth($db, $JWT_SECRET, ['superadmin', 'manager', 'agent']);
        if ($admin['role'] === 'superadmin') {
            $stmt = $db->query("SELECT * FROM admin_invite_codes ORDER BY id DESC");
        } else {
            $stmt = $db->prepare("SELECT * FROM admin_invite_codes WHERE LOWER(created_by) = LOWER(?) ORDER BY id DESC");
            $stmt->execute([$admin['username']]);
        }
        echo json_encode(['success' => true, 'codes' => $stmt->fetchAll()]);
        exit;
    }

    if ($method === 'POST' && $route === '/admin/invite-codes/generate') {
        $admin = requireAdminAuth($db, $JWT_SECRET, ['superadmin', 'manager', 'agent']);
        $body = getJsonInput();
        $code = strtoupper(trim($body['code'] ?? $body['custom_code'] ?? ''));
        $bonus = floatval($body['bonus_balance'] ?? 200.00);
        $maxUses = intval($body['max_uses'] ?? 1);
        $vip = intval($body['vip_level'] ?? 1);
        $now = date('Y-m-d H:i:s');

        if (!empty($code)) {
            $insert = $db->prepare("INSERT INTO admin_invite_codes (code, bonus_balance, max_uses, used_count, vip_level, status, created_by, created_at) VALUES (?, ?, ?, 0, ?, 'active', ?, ?)");
            $insert->execute([$code, $bonus, $maxUses, $vip, $admin['username'], $now]);
            echo json_encode(['success' => true, 'message' => "Custom VIP Code {$code} created!", 'codes' => [$code]]);
        } else {
            $count = max(1, min(50, intval($body['count'] ?? 1)));
            $codes = [];
            $insert = $db->prepare("INSERT INTO admin_invite_codes (code, bonus_balance, max_uses, used_count, vip_level, status, created_by, created_at) VALUES (?, ?, ?, 0, ?, 'active', ?, ?)");
            for ($i = 0; $i < $count; $i++) {
                $c = generateRandomCode(8);
                $insert->execute([$c, $bonus, $maxUses, $vip, $admin['username'], $now]);
                $codes[] = $c;
            }
            echo json_encode(['success' => true, 'message' => "Generated " . count($codes) . " VIP codes!", 'codes' => $codes]);
        }
        exit;
    }

    if ($method === 'DELETE' && preg_match('#^/admin/invite-codes/(\d+)$#', $route, $m)) {
        $admin = requireAdminAuth($db, $JWT_SECRET, ['superadmin', 'manager', 'agent']);
        $codeId = intval($m[1]);
        $stmt = $db->prepare("SELECT * FROM admin_invite_codes WHERE id = ?");
        $stmt->execute([$codeId]);
        $codeRow = $stmt->fetch();
        if (!$codeRow) {
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => 'Invite code not found.']);
            exit;
        }
        if ($admin['role'] !== 'superadmin' && strtolower($codeRow['created_by']) !== strtolower($admin['username'])) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'Access denied. You can only delete your own invite codes.']);
            exit;
        }
        $db->prepare("DELETE FROM admin_invite_codes WHERE id = ?")->execute([$codeId]);
        echo json_encode(['success' => true, 'message' => 'Invite code deleted.']);
        exit;
    }

    // Admin Roster (RBAC)
    if ($method === 'GET' && $route === '/admin/admins') {
        requireAdminAuth($db, $JWT_SECRET, ['superadmin']);
        $stmt = $db->query("SELECT id, username, role, created_at FROM admins ORDER BY id ASC");
        echo json_encode(['success' => true, 'admins' => $stmt->fetchAll()]);
        exit;
    }

    if ($method === 'POST' && $route === '/admin/admins') {
        requireAdminAuth($db, $JWT_SECRET, ['superadmin']);
        $body = getJsonInput();
        $username = trim($body['username'] ?? '');
        $password = $body['password'] ?? '';
        $role = $body['role'] ?? 'manager';
        $now = date('Y-m-d H:i:s');

        $hash = password_hash($password, PASSWORD_BCRYPT);
        $db->prepare("INSERT INTO admins (username, password_hash, role, created_at) VALUES (?, ?, ?, ?)")
           ->execute([$username, $hash, $role, $now]);

        echo json_encode(['success' => true, 'message' => "Admin {$username} ({$role}) created!"]);
        exit;
    }

    if ($method === 'DELETE' && preg_match('#^/admin/admins/(\d+)$#', $route, $m)) {
        requireAdminAuth($db, $JWT_SECRET, ['superadmin']);
        $aid = intval($m[1]);
        $stmt = $db->prepare("SELECT username FROM admins WHERE id = ?");
        $stmt->execute([$aid]);
        $name = $stmt->fetchColumn();
        if ($name === 'admin') {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => 'Primary superadmin cannot be deleted.']);
            exit;
        }
        $db->prepare("DELETE FROM admins WHERE id = ?")->execute([$aid]);
        echo json_encode(['success' => true, 'message' => 'Admin account deleted.']);
        exit;
    }

    // Settings
    if ($method === 'GET' && $route === '/admin/settings') {
        requireAdminAuth($db, $JWT_SECRET, ['superadmin']);
        $stmt = $db->query("SELECT key, value FROM system_settings");
        $settings = [];
        while ($row = $stmt->fetch()) {
            $settings[$row['key']] = $row['value'];
        }
        echo json_encode(['success' => true, 'settings' => $settings]);
        exit;
    }

    if ($method === 'POST' && $route === '/admin/settings') {
        requireAdminAuth($db, $JWT_SECRET, ['superadmin']);
        $body = getJsonInput();
        $settings = $body['settings'] ?? [];
        $stmt = $db->prepare("INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)");
        foreach ($settings as $k => $v) {
            $stmt->execute([$k, strval($v)]);
        }
        echo json_encode(['success' => true, 'message' => 'Platform settings saved!']);
        exit;
    }

    // 404 Route Not Found
    http_response_code(404);
    echo json_encode(['success' => false, 'message' => "Endpoint not found: {$method} {$route}"]);

} catch (Exception $e) {
    http_response_code(500);
    error_log('API Error: ' . $e->getMessage());
    echo json_encode(['success' => false, 'message' => 'Internal server error. Please try again.']);
}
