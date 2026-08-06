/**
 * Secure RBAC — hashed passwords, B2B approval, staff OTP, master password.
 * No hardcoded demo credentials.
 */

import {
  ensureBizSeed,
  findUserByEmail,
  saveUser,
  listUsers,
  listPendingUsers,
  listPendingLogins,
  savePendingLogin,
  getPendingLogin,
  deletePendingLogin,
  getBizSetting,
  setBizSetting,
  saveCustomer,
  saveB2bProfile,
  getB2bProfileByUserId,
  uid,
} from "./biz-db.js";
import { notifyAdminStaffLogin, getEmailNotifyConfig, saveEmailNotifyConfig } from "./notify-email.js";

const SESSION_KEY = "ma_auth_session";
const PENDING_STAFF_KEY = "ma_pending_staff_login";

/** @typedef {'admin'|'staff'|'b2b'|'b2c'} Role */

const ROLE_META = {
  admin: {
    label: "Main Admin",
    portal: "ops",
    nav: ["planner", "library", "master", "ops", "configure", "design", "portal"],
  },
  staff: {
    label: "Staff",
    portal: "ops",
    nav: ["planner", "library", "master", "ops", "configure", "design"],
  },
  b2b: {
    label: "B2B dealer",
    portal: "portal",
    nav: ["portal", "configure", "design"],
  },
  b2c: {
    label: "B2C customer",
    portal: "portal",
    nav: ["portal", "configure", "design"],
  },
};

export function roleMeta(role) {
  return ROLE_META[role] || ROLE_META.b2c;
}

async function sha256(text) {
  const data = new TextEncoder().encode(String(text));
  const buf = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomOtp() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function randomToken() {
  return crypto.randomUUID().replace(/-/g, "");
}

export async function hashPassword(password, salt) {
  return sha256(`${salt}:${password}`);
}

export async function initAuth() {
  await ensureBizSeed();
  await hardenLegacyDemoAccounts();
  const session = getSession();
  if (session?.token) {
    const valid = await getBizSetting(`session:${session.token}`, null);
    if (!valid) {
      clearSession();
      return null;
    }
  }
  return getSession();
}

/** Strip known demo accounts left from earlier builds */
async function hardenLegacyDemoAccounts() {
  const demos = new Set([
    "admin@mafurniture.in",
    "staff@mafurniture.in",
    "dealer@example.com",
    "customer@example.com",
  ]);
  const users = await listUsers();
  for (const u of users) {
    if (!demos.has(String(u.email || "").toLowerCase())) continue;
    // Revoke demo accounts — force proper bootstrap / registration
    await saveUser({
      ...u,
      passwordHash: "",
      salt: "",
      status: "revoked",
      updatedAt: new Date().toISOString(),
    });
  }
}

export function getSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function clearSession() {
  localStorage.removeItem(SESSION_KEY);
  sessionStorage.removeItem(SESSION_KEY);
  sessionStorage.removeItem(PENDING_STAFF_KEY);
}

async function createSession(user, { persist = false } = {}) {
  const token = randomToken();
  const session = {
    token,
    userId: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    customerId: user.customerId || null,
    customerType: user.customerType || null,
    loggedInAt: new Date().toISOString(),
  };
  // Staff sessions are sessionStorage-only and expire on logout / tab close
  const store = user.role === "staff" || !persist ? sessionStorage : localStorage;
  // Always clear the other store
  localStorage.removeItem(SESSION_KEY);
  sessionStorage.removeItem(SESSION_KEY);
  store.setItem(SESSION_KEY, JSON.stringify(session));
  await setBizSetting(`session:${token}`, {
    userId: user.id,
    role: user.role,
    createdAt: session.loggedInAt,
  });
  await setBizSetting("lastLoginEmail", user.email);
  return session;
}

export async function hasMainAdmin() {
  const users = await listUsers();
  return users.some((u) => u.role === "admin" && u.status === "approved" && u.passwordHash);
}

export async function isMasterPasswordSet() {
  return Boolean(await getBizSetting("masterPasswordHash", ""));
}

/**
 * First-time Main Admin bootstrap (protected by master password).
 */
export async function bootstrapMainAdmin({ email, name, password, masterPassword }) {
  if (await hasMainAdmin()) {
    throw new Error("Main Admin already exists. Sign in with admin credentials.");
  }
  if (!masterPassword || String(masterPassword).length < 8) {
    throw new Error("Master password must be at least 8 characters.");
  }
  if (!password || String(password).length < 8) {
    throw new Error("Admin login password must be at least 8 characters.");
  }
  const masterSalt = randomToken().slice(0, 16);
  const masterPasswordHash = await hashPassword(masterPassword, masterSalt);
  await setBizSetting("masterPasswordSalt", masterSalt);
  await setBizSetting("masterPasswordHash", masterPasswordHash);

  const salt = randomToken().slice(0, 16);
  const passwordHash = await hashPassword(password, salt);
  const admin = await saveUser({
    id: "user_admin",
    email: String(email).trim().toLowerCase(),
    name: String(name || "Main Admin").trim(),
    role: "admin",
    status: "approved",
    salt,
    passwordHash,
    customerType: null,
    customerId: null,
    approvedAt: new Date().toISOString(),
  });
  const cfg = await getEmailNotifyConfig();
  await saveEmailNotifyConfig({ ...cfg, adminEmail: admin.email });
  return createSession(admin, { persist: true });
}

export async function verifyMasterPassword(masterPassword) {
  const hash = await getBizSetting("masterPasswordHash", "");
  const salt = await getBizSetting("masterPasswordSalt", "");
  if (!hash || !salt) throw new Error("Master password is not set. Complete Main Admin setup first.");
  const attempt = await hashPassword(masterPassword, salt);
  if (attempt !== hash) throw new Error("Invalid master password.");
  return true;
}

export async function registerB2bDealer({ email, password, name, company, phone, gstin }) {
  const existing = await findUserByEmail(email);
  if (existing && existing.status !== "revoked") {
    throw new Error("An account with this email already exists.");
  }
  if (!password || String(password).length < 8) {
    throw new Error("Password must be at least 8 characters.");
  }
  const customer = await saveCustomer({
    type: "b2b",
    name: name || company,
    phone,
    email,
    company,
    gstin,
    notes: "Registered via B2B signup — awaiting admin approval",
  });
  const salt = randomToken().slice(0, 16);
  const passwordHash = await hashPassword(password, salt);
  const user = await saveUser({
    id: existing?.id || uid("user"),
    email: String(email).trim().toLowerCase(),
    name: String(name || company).trim(),
    role: "b2b",
    status: "pending",
    salt,
    passwordHash,
    customerType: "b2b",
    customerId: customer.id,
    company: String(company || "").trim(),
  });
  // Default dealer profile (admin customizes after approval — e.g. Redwood Furniture)
  await saveB2bProfile({
    userId: user.id,
    customerId: customer.id,
    company: company || name,
    discountPct: 0,
    creditLimit: 0,
    catalogProductSkus: [],
    canViewPrices: true,
    canPlaceOrders: false,
    canViewOffers: true,
    canUseDesignStudio: true,
    notes: "Awaiting tailored access setup by Main Admin",
  });
  return { status: "pending", message: "Registration submitted. A Main Admin must approve before you can sign in." };
}

export async function registerB2cCustomer({ email, password, name, phone }) {
  const existing = await findUserByEmail(email);
  if (existing && existing.status !== "revoked") {
    throw new Error("An account with this email already exists.");
  }
  if (!password || String(password).length < 8) {
    throw new Error("Password must be at least 8 characters.");
  }
  const customer = await saveCustomer({
    type: "b2c",
    name,
    phone,
    email,
    company: "",
    gstin: "",
    notes: "Self-registered B2C customer",
  });
  const salt = randomToken().slice(0, 16);
  const passwordHash = await hashPassword(password, salt);
  const user = await saveUser({
    id: existing?.id || uid("user"),
    email: String(email).trim().toLowerCase(),
    name: String(name).trim(),
    role: "b2c",
    status: "approved",
    salt,
    passwordHash,
    customerType: "b2c",
    customerId: customer.id,
  });
  return user;
}

export async function registerStaffRequest({ email, password, name }, masterPassword) {
  // Staff accounts can only be created by Main Admin with master password
  await verifyMasterPassword(masterPassword);
  const existing = await findUserByEmail(email);
  if (existing && existing.status !== "revoked") {
    throw new Error("Staff email already registered.");
  }
  const salt = randomToken().slice(0, 16);
  const passwordHash = await hashPassword(password, salt);
  return saveUser({
    id: existing?.id || uid("user"),
    email: String(email).trim().toLowerCase(),
    name: String(name).trim(),
    role: "staff",
    status: "approved",
    salt,
    passwordHash,
    customerType: null,
    customerId: null,
    approvedAt: new Date().toISOString(),
  });
}

/**
 * @returns {Promise<{session?: object, needsOtp?: boolean, pendingId?: string, message?: string}>}
 */
export async function login(email, password, flow = "staff") {
  const user = await findUserByEmail(email);
  if (!user || !user.passwordHash || !user.salt) {
    throw new Error("Invalid email or password.");
  }
  const attempt = await hashPassword(password, user.salt);
  if (attempt !== user.passwordHash) {
    throw new Error("Invalid email or password.");
  }
  if (user.status === "revoked") {
    throw new Error("This account has been revoked.");
  }
  if (user.status === "pending") {
    throw new Error("Account pending Main Admin approval. You cannot sign in yet.");
  }
  if (user.status !== "approved") {
    throw new Error("Account is not approved for login.");
  }

  const role = user.role;
  if (flow === "b2b" && role !== "b2b") {
    throw new Error("Use the B2B dealer portal for wholesale accounts.");
  }
  if (flow === "b2c" && role !== "b2c") {
    throw new Error("Use the B2C home portal for retail customers.");
  }
  if (flow === "staff" && role !== "admin" && role !== "staff") {
    throw new Error("Staff / Admin portal is for shop accounts only.");
  }
  // Hard separation: B2B cannot use B2C flow and vice versa (already gated)
  if (role === "b2b" && flow !== "b2b") {
    throw new Error("B2B dealers must use the B2B dealer login.");
  }
  if (role === "b2c" && flow !== "b2c") {
    throw new Error("B2C customers must use the B2C home login.");
  }

  // Main Admin — master password gate on every login
  if (role === "admin") {
    return { needsMaster: true, userId: user.id, email: user.email };
  }

  // Staff — email OTP / approval link to Main Admin
  if (role === "staff") {
    const otp = randomOtp();
    const otpHash = await sha256(otp);
    const approvalToken = randomToken();
    const pending = await savePendingLogin({
      id: uid("plog"),
      userId: user.id,
      email: user.email,
      name: user.name,
      role: "staff",
      otpHash,
      approvalToken,
      status: "awaiting_admin",
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    });
    // Keep plain OTP only for email dispatch (cleared after send attempt storage)
    await setBizSetting(`staff_otp_mail:${pending.id}`, { otp, expiresAt: pending.expiresAt });

    const approveUrl = `${window.location.origin}${window.location.pathname}?staffApprove=${pending.id}&token=${approvalToken}`;
    const cfg = await getEmailNotifyConfig();
    const mail = await notifyAdminStaffLogin({
      adminEmail: cfg.adminEmail,
      staffName: user.name,
      staffEmail: user.email,
      otp,
      approveUrl,
      expiresAt: pending.expiresAt,
    });
    await setBizSetting(`staff_otp_mail:${pending.id}`, null);

    sessionStorage.setItem(
      PENDING_STAFF_KEY,
      JSON.stringify({ pendingId: pending.id, email: user.email })
    );
    return {
      needsOtp: true,
      pendingId: pending.id,
      message: mail.sent
        ? `Approval request emailed to Main Admin (${mail.method}). Wait for approval, then click Continue.`
        : `Admin notification not fully sent (${mail.detail || mail.method}). Admin can still approve in Ops → Security.`,
    };
  }

  // B2B / B2C approved credential login
  const session = await createSession(user, { persist: role === "b2c" || role === "b2b" });
  if (role === "b2b") {
    const profile = await getB2bProfileByUserId(user.id);
    session.b2bProfile = profile;
    // refresh stored session with profile
    const raw = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
    if (raw) {
      const store = localStorage.getItem(SESSION_KEY) ? localStorage : sessionStorage;
      store.setItem(SESSION_KEY, JSON.stringify(session));
    }
  }
  return { session };
}

/** Complete Main Admin login after master password */
export async function completeAdminLogin(email, password, masterPassword) {
  await verifyMasterPassword(masterPassword);
  const user = await findUserByEmail(email);
  if (!user || user.role !== "admin") throw new Error("Admin account not found.");
  const attempt = await hashPassword(password, user.salt);
  if (attempt !== user.passwordHash) throw new Error("Invalid email or password.");
  return createSession(user, { persist: true });
}

/** B2C OTP login — request */
export async function requestB2cOtp(email) {
  const user = await findUserByEmail(email);
  if (!user || user.role !== "b2c") throw new Error("No B2C account for this email.");
  if (user.status !== "approved") throw new Error("Account is not approved.");
  const otp = randomOtp();
  const otpHash = await sha256(otp);
  const pending = await savePendingLogin({
    id: uid("plog"),
    userId: user.id,
    email: user.email,
    name: user.name,
    role: "b2c",
    otpHash,
    status: "otp_sent",
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    // Delivery channel placeholder — production: SMS/email provider
    delivery: "app_channel",
  });
  // Store OTP only in a short-lived encrypted-at-rest style setting keyed by pending id
  // Visible once via secure retrieval for channel simulation
  await setBizSetting(`otp_plain:${pending.id}`, {
    otp,
    expiresAt: pending.expiresAt,
  });
  return {
    pendingId: pending.id,
    message: "OTP generated. In production this is sent by SMS/email. Retrieve it from your verified channel.",
    // For local/dev without SMS: caller may use peekB2cOtp with same browser only once
  };
}

/** One-time peek for local OTP channel (clears after read) */
export async function peekB2cOtp(pendingId) {
  const key = `otp_plain:${pendingId}`;
  const row = await getBizSetting(key, null);
  await setBizSetting(key, null);
  if (!row?.otp) throw new Error("OTP unavailable or already consumed.");
  if (new Date(row.expiresAt).getTime() < Date.now()) throw new Error("OTP expired.");
  return row.otp;
}

export async function verifyOtpLogin(pendingId, otp) {
  const pending = await getPendingLogin(pendingId);
  if (!pending) throw new Error("Login request not found.");
  if (pending.status === "consumed") throw new Error("Already used.");
  if (new Date(pending.expiresAt).getTime() < Date.now()) {
    throw new Error("Request expired. Sign in again.");
  }

  // Staff: after admin email-approve, status is approved — no OTP needed from staff
  if (pending.role === "staff" && pending.status === "approved") {
    const users = await listUsers();
    const user = users.find((u) => u.id === pending.userId);
    if (!user) throw new Error("User not found.");
    pending.status = "consumed";
    await savePendingLogin(pending);
    return createSession(user, { persist: false });
  }

  if (pending.status === "awaiting_admin") {
    throw new Error("Main Admin has not approved this staff login yet.");
  }
  if (pending.status !== "otp_ready" && pending.status !== "otp_sent" && pending.status !== "approved") {
    throw new Error("Login is not ready.");
  }
  const otpHash = await sha256(String(otp).trim());
  if (otpHash !== pending.otpHash) throw new Error("Invalid OTP.");

  const users = await listUsers();
  const user = users.find((u) => u.id === pending.userId);
  if (!user) throw new Error("User not found.");

  pending.status = "consumed";
  await savePendingLogin(pending);
  await deletePendingLogin(pending.id).catch(() => {});

  const persist = user.role === "b2c" || user.role === "b2b";
  return createSession(user, { persist });
}

/** Staff clicks Continue after admin email approval */
export async function completeStaffLoginIfApproved(pendingId) {
  const pending = await getPendingLogin(pendingId);
  if (!pending) throw new Error("Login request not found.");
  if (pending.status !== "approved" && pending.status !== "otp_ready") {
    throw new Error("Still waiting for Main Admin approval.");
  }
  const users = await listUsers();
  const user = users.find((u) => u.id === pending.userId);
  if (!user) throw new Error("User not found.");
  pending.status = "consumed";
  await savePendingLogin(pending);
  return createSession(user, { persist: false });
}

/**
 * Main Admin approves staff login (Security UI) — OTP from email or master password.
 */
export async function approveStaffLogin(pendingId, masterPassword, emailOtp = "") {
  const pending = await getPendingLogin(pendingId);
  if (!pending || pending.role !== "staff") throw new Error("Staff login request not found.");
  if (new Date(pending.expiresAt).getTime() < Date.now()) throw new Error("Request expired.");

  if (emailOtp) {
    const otpHash = await sha256(String(emailOtp).trim());
    if (otpHash !== pending.otpHash) throw new Error("Invalid email OTP.");
  } else {
    await verifyMasterPassword(masterPassword);
  }

  pending.status = "approved";
  pending.approvedAt = new Date().toISOString();
  await savePendingLogin(pending);
  return { pendingId, email: pending.email, name: pending.name, status: "approved" };
}

/** One-click email approval link */
export async function approveStaffLoginByToken(pendingId, token) {
  const pending = await getPendingLogin(pendingId);
  if (!pending || pending.role !== "staff") throw new Error("Staff login request not found.");
  if (new Date(pending.expiresAt).getTime() < Date.now()) throw new Error("Approval link expired.");
  if (!token || token !== pending.approvalToken) throw new Error("Invalid approval token.");
  pending.status = "approved";
  pending.approvedAt = new Date().toISOString();
  pending.approvedVia = "email_link";
  await savePendingLogin(pending);
  return { pendingId, email: pending.email, name: pending.name };
}

export async function approveB2bUser(userId, masterPassword) {
  await verifyMasterPassword(masterPassword);
  const users = await listUsers();
  const user = users.find((u) => u.id === userId);
  if (!user || user.role !== "b2b") throw new Error("B2B user not found.");
  user.status = "approved";
  user.approvedAt = new Date().toISOString();
  await saveUser(user);
  let profile = await getB2bProfileByUserId(user.id);
  if (!profile) {
    profile = await saveB2bProfile({
      userId: user.id,
      customerId: user.customerId,
      company: user.company || user.name,
      discountPct: 12,
      creditLimit: 200000,
      canPlaceOrders: true,
    });
  }
  return { user, profile };
}

export async function rejectB2bUser(userId, masterPassword) {
  await verifyMasterPassword(masterPassword);
  const users = await listUsers();
  const user = users.find((u) => u.id === userId);
  if (!user || user.role !== "b2b") throw new Error("B2B user not found.");
  user.status = "rejected";
  await saveUser(user);
  return user;
}

export async function logout() {
  const session = getSession();
  if (session?.token) {
    await setBizSetting(`session:${session.token}`, null);
  }
  clearSession();
}

export function canAccessView(session, view) {
  if (!session) return false;
  if (session.role === "b2c") {
    return view === "portal" || view === "design";
  }
  if (session.role === "b2b") {
    if (view === "design") {
      return session.b2bProfile?.canUseDesignStudio !== false;
    }
    return view === "portal";
  }
  return roleMeta(session.role).nav.includes(view);
}

export function isStaffRole(role) {
  return role === "admin" || role === "staff";
}

export async function getAdminQueues() {
  const [pendingUsers, pendingLogins] = await Promise.all([listPendingUsers(), listPendingLogins()]);
  return {
    b2bPending: pendingUsers.filter((u) => u.role === "b2b" && u.status === "pending"),
    staffLogins: pendingLogins.filter(
      (p) => p.role === "staff" && (p.status === "awaiting_admin" || p.status === "otp_ready")
    ),
  };
}

export function getPendingStaffLoginHint() {
  try {
    const raw = sessionStorage.getItem(PENDING_STAFF_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
