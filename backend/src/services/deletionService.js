import bcrypt from 'bcryptjs';
import env from '../config/env.js';
import { queueMail } from '../config/mailer.js';
import User from '../models/user.model.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/AppError.js';
import { compareOtp, generateOtp, hashOtp, isExpired, otpExpiry } from '../utils/otp.js';
import { revokeAllSessionsService } from './sessionService.js';
import { deleteUserService } from './userService.js';

/**
 * Account deletion lifecycle
 *
 * 1. Request: the person re-authenticates (password, or a one-time email code
 *    for accounts that sign in with Google only).
 * 2. Grace period (GRACE_DAYS): every session is revoked at once, and the
 *    account disappears for everyone else (search, feeds, profiles, inboxes,
 *    communities). Signing back in only allows cancelling the deletion,
 *    exporting data, or signing out.
 * 3. Purge: once the date passes, purgeDueAccounts() erases the account and
 *    everything tied to it (see deleteUserService for the exact list).
 */
export const GRACE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const formatDate = (d) =>
  d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

const scheduledEmail = (name, when) => ({
  subject: 'Your Chattrix account is scheduled for deletion',
  text:
    `Hi ${name},\n\nYour Chattrix account will be permanently deleted on ${formatDate(when)}. ` +
    `Until then it is hidden from everyone, and you've been signed out everywhere.\n\n` +
    `Changed your mind? Sign in before that date and choose "Keep my account".\n\n` +
    `If you didn't ask for this, sign in now to cancel it and change your password.`,
});

const codeEmail = (name, otp) => ({
  subject: 'Confirm deleting your Chattrix account',
  text:
    `Hi ${name},\n\nYour code to confirm deleting your Chattrix account is ${otp}. ` +
    `It expires in ${env.OTP_TTL_MINUTES} minutes.\n\nIf you didn't ask for this, ignore this email; nothing will happen.`,
});

/** How this account must prove it's really them before deletion. */
export const deletionMethod = (user) => (user.password ? 'password' : 'code');

/** For accounts without a password: email a one-time confirmation code. */
export const sendDeletionCode = async (userId) => {
  // googleId is loaded so saving a Google-only account passes the
  // "password required unless googleId" validator.
  const user = await User.findById(userId).select('+password +googleId');
  if (!user) throw notFound('User not found');
  if (deletionMethod(user) === 'password') {
    throw badRequest('Confirm with your password instead', { code: 'REAUTH_METHOD', method: 'password' });
  }
  const otp = generateOtp();
  user.deleteOtp = await hashOtp(otp);
  user.deleteOtpExpiry = otpExpiry();
  await user.save();
  queueMail({ to: user.email, ...codeEmail(user.name, otp) });
  return { sentTo: user.email };
};

/** Re-authenticate, then start the grace period and sign out everywhere. */
export const scheduleDeletion = async (userId, { password, code } = {}) => {
  const user = await User.findById(userId).select('+password +googleId +deleteOtp +deleteOtpExpiry');
  if (!user) throw notFound('User not found');
  if (user.deletionScheduledFor) throw conflict('This account is already scheduled for deletion');

  const method = deletionMethod(user);
  if (method === 'password') {
    if (!password) throw badRequest('Enter your password to confirm', { code: 'REAUTH_REQUIRED', method });
    // 403, not 401: the session is fine, and the client treats 401 as signed out.
    if (!(await bcrypt.compare(password, user.password))) throw forbidden('That password is incorrect');
  } else {
    if (!code) throw badRequest('Enter the code we emailed you', { code: 'REAUTH_REQUIRED', method });
    if (!user.deleteOtp || isExpired(user.deleteOtpExpiry) || !(await compareOtp(code, user.deleteOtp))) {
      throw forbidden('That code is incorrect or has expired');
    }
  }

  const now = new Date();
  const scheduledFor = new Date(now.getTime() + GRACE_DAYS * DAY_MS);
  user.deletionRequestedAt = now;
  user.deletionScheduledFor = scheduledFor;
  user.deleteOtp = '';
  user.deleteOtpExpiry = null;
  // Retires every token already issued, on top of revoking the session rows.
  user.tokenVersion = (user.tokenVersion ?? 0) + 1;
  await user.save();
  await revokeAllSessionsService(user._id);

  queueMail({ to: user.email, ...scheduledEmail(user.name, scheduledFor) });
  return { scheduledFor, graceDays: GRACE_DAYS };
};

/** Keep the account: undo a scheduled deletion during the grace period. */
export const cancelDeletion = async (userId) => {
  const user = await User.findById(userId).select('deletionScheduledFor');
  if (!user) throw notFound('User not found');
  if (!user.deletionScheduledFor) throw badRequest('This account is not scheduled for deletion');
  await User.updateOne({ _id: userId }, { $set: { deletionRequestedAt: null, deletionScheduledFor: null } });
  return user;
};

/** Erase every account whose grace period has ended. Safe to run repeatedly. */
export const purgeDueAccounts = async (now = new Date()) => {
  const due = await User.find({ deletionScheduledFor: { $ne: null, $lte: now } }).select('_id').lean();
  for (const { _id } of due) {
    try {
      await deleteUserService(_id);
    } catch (err) {
      console.error(`[deletion] could not purge ${_id}:`, err.message);
    }
  }
  return due.length;
};

/** Run the purge now and then hourly. Returns a stop function. */
export const startDeletionPurger = (intervalMs = 60 * 60 * 1000) => {
  const run = () => purgeDueAccounts().catch((err) => console.error('[deletion] purge failed:', err.message));
  run();
  const timer = setInterval(run, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
};
