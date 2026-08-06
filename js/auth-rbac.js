/**
 * Role-based access — admin / staff / b2b / b2c.
 * Local session (biz-db users). Distinct portals per customer type.
 */

import { ensureBizSeed, findUserByEmail, getBizSetting, setBizSetting } from "./biz-db.js";

const SESSION_KEY = "ma_auth_session";

/** @typedef {'admin'|'staff'|'b2b'|'b2c'} Role */

const ROLE_META = {
  admin: {
    label: "Admin",
    portal: "ops",
    nav: ["planner", "library", "master", "ops", "design", "portal"],
  },
  staff: {
    label: "Staff",
    portal: "ops",
    nav: ["planner", "library", "master", "ops", "design"],
  },
  b2b: {
    label: "B2B dealer",
    portal: "portal",
    nav: ["portal", "design"],
  },
  b2c: {
    label: "B2C customer",
    portal: "portal",
    nav: ["portal", "design"],
  },
};

export function roleMeta(role) {
  return ROLE_META[role] || ROLE_META.b2c;
}

export async function initAuth() {
  await ensureBizSeed();
  return getSession();
}

export function getSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function clearSession() {
  localStorage.removeItem(SESSION_KEY);
}

/**
 * @param {string} email
 * @param {string} password
 * @param {'staff'|'b2b'|'b2c'} [flow] — optional gate that role must match flow family
 */
export async function login(email, password, flow = "staff") {
  const user = await findUserByEmail(email);
  if (!user || user.password !== password) {
    throw new Error("Invalid email or password.");
  }

  const role = user.role;
  if (flow === "b2b" && role !== "b2b") {
    throw new Error("Use the B2B dealer login for wholesale accounts.");
  }
  if (flow === "b2c" && role !== "b2c") {
    throw new Error("Use the home customer (B2C) login for retail accounts.");
  }
  if (flow === "staff" && role !== "admin" && role !== "staff") {
    throw new Error("Staff login is for shop admin/staff only.");
  }

  const session = {
    userId: user.id,
    email: user.email,
    name: user.name,
    role,
    customerId: user.customerId || null,
    customerType: user.customerType || null,
    loggedInAt: new Date().toISOString(),
  };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  await setBizSetting("lastLoginEmail", user.email);
  return session;
}

export async function logout() {
  clearSession();
}

export function canAccessView(session, view) {
  if (!session) return false;
  const nav = roleMeta(session.role).nav;
  return nav.includes(view);
}

export function isStaffRole(role) {
  return role === "admin" || role === "staff";
}

export function demoAccounts() {
  return [
    { flow: "staff", email: "admin@mafurniture.in", password: "admin123", note: "Full access" },
    { flow: "staff", email: "staff@mafurniture.in", password: "staff123", note: "Ops + planner" },
    { flow: "b2b", email: "dealer@example.com", password: "dealer123", note: "Wholesale portal" },
    { flow: "b2c", email: "customer@example.com", password: "home123", note: "Home customer" },
  ];
}

export async function lastLoginHint() {
  return getBizSetting("lastLoginEmail", "");
}
