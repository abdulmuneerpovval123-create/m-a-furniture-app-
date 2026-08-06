/**
 * Admin email notifications — staff OTP / approval links.
 * Configure Web3Forms access key (or EmailJS) under Ops → Security.
 */

import { getBizSetting, setBizSetting } from "./biz-db.js";

const EMAIL_CFG_KEY = "adminEmailNotify_v1";

export async function getEmailNotifyConfig() {
  return (
    (await getBizSetting(EMAIL_CFG_KEY, null)) || {
      adminEmail: "",
      provider: "web3forms", // web3forms | emailjs | mailto
      web3formsAccessKey: "",
      emailjsServiceId: "",
      emailjsTemplateId: "",
      emailjsPublicKey: "",
    }
  );
}

export async function saveEmailNotifyConfig(cfg) {
  const prev = await getEmailNotifyConfig();
  const next = { ...prev, ...cfg };
  await setBizSetting(EMAIL_CFG_KEY, next);
  return next;
}

/**
 * Send staff login approval email to Main Admin.
 * @returns {{ sent: boolean, method: string, detail?: string }}
 */
export async function notifyAdminStaffLogin({
  adminEmail,
  staffName,
  staffEmail,
  otp,
  approveUrl,
  expiresAt,
}) {
  const cfg = await getEmailNotifyConfig();
  const to = String(adminEmail || cfg.adminEmail || "").trim();
  if (!to) {
    return { sent: false, method: "none", detail: "Set Main Admin notification email in Security." };
  }

  const subject = `Staff login approval — ${staffName || staffEmail}`;
  const body = [
    `Staff member requesting login:`,
    `Name: ${staffName}`,
    `Email: ${staffEmail}`,
    ``,
    `One-time approval code (OTP): ${otp}`,
    ``,
    `Or approve instantly:`,
    approveUrl,
    ``,
    `Expires: ${expiresAt}`,
    ``,
    `If you did not expect this, ignore the message.`,
  ].join("\n");

  // Prefer Web3Forms when access key is set (works from static sites)
  if (cfg.provider === "web3forms" && cfg.web3formsAccessKey) {
    try {
      const res = await fetch("https://api.web3forms.com/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          access_key: cfg.web3formsAccessKey,
          subject,
          from_name: "M A FURNITURE Auth",
          email: to,
          message: body,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success !== false) {
        return { sent: true, method: "web3forms" };
      }
      return { sent: false, method: "web3forms", detail: data.message || "Web3Forms failed" };
    } catch (err) {
      return { sent: false, method: "web3forms", detail: err.message };
    }
  }

  // EmailJS CDN global
  if (cfg.provider === "emailjs" && cfg.emailjsServiceId && window.emailjs) {
    try {
      await window.emailjs.send(cfg.emailjsServiceId, cfg.emailjsTemplateId, {
        to_email: to,
        subject,
        message: body,
        otp,
        approve_url: approveUrl,
        staff_name: staffName,
        staff_email: staffEmail,
      });
      return { sent: true, method: "emailjs" };
    } catch (err) {
      return { sent: false, method: "emailjs", detail: err.message };
    }
  }

  // Fallback: open mail client for admin workstation
  const mailto = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  try {
    window.open(mailto, "_blank");
  } catch {
    /* ignore */
  }
  return {
    sent: true,
    method: "mailto",
    detail: "Opened mail draft — configure Web3Forms for automatic delivery.",
  };
}
