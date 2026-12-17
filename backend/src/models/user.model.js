import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
            minlength: 2,
            maxlength: 50,
        },
        email: {
            type: String,
            required: true,
            unique: true,
            trim: true,
            lowercase: true,
            index: true,
        },
        password: {
            // `select: false` means a plain User.find() no longer carries the
            // bcrypt hash around. Code that genuinely needs it (login, password
            // reset) must ask for it with .select('+password').
            type: String,
            // Required only for local accounts. A Google account has no
            // password to store, and inventing a random one would be worse
            // than absent: it would look like a usable credential to every
            // future reader of this schema.
            required: function required() {
                return !this.googleId;
            },
            select: false,
        },

        // Google's stable subject claim ("sub"), not the email — the email on a
        // Google account can change, the subject cannot.
        //
        // `sparse` is essential: without it, the unique index would treat every
        // local account's missing googleId as the same null and reject the
        // second one.
        googleId: {
            type: String,
            default: undefined,
            unique: true,
            sparse: true,
            select: false,
        },

        // How this account can authenticate. An account created locally and
        // later linked to Google carries both.
        authProviders: {
            type: [String],
            enum: ['local', 'google'],
            default: ['local'],
        },
        bio: {
            type: String,
            trim: true,
            maxlength: 160,
            default: "",
        },
        pic: {
            // Empty rather than the old iconarchive.com URL, which pointed at a
            // download *page* (not an image) and so rendered as a broken image
            // for every user who never set a picture. The UI draws a generated
            // initial avatar when this is empty.
            type: String,
            default: ""
        },

        // Cloudinary's identifier for the stored avatar, kept so the previous
        // file can be deleted when a new one replaces it. Without it every
        // change would orphan an image against a finite free quota.
        //
        // Empty for accounts whose picture came from Google rather than an
        // upload — that URL is not ours to delete.
        picPublicId: {
            type: String,
            default: "",
            select: false,
        },

        followers: [{
            type: mongoose.Schema.Types.ObjectId,
            ref: "User"
        }],

        following: [{
            type: mongoose.Schema.Types.ObjectId,
            ref: "User"
        }],

        // Accounts this user has blocked. Enforced on the server wherever one
        // user can reach another (see services/blockService.js). Never sent to
        // clients: who you block is private, and the blocked person is not told.
        blocked: {
            type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
            default: [],
            select: false,
            index: true,
        },

        // Follow state between this user and each account they blocked, taken
        // at block time, so unblocking puts the follows back as they were.
        blockedFollows: {
            type: [{
                _id: false,
                user: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
                iFollowed: Boolean,
                theyFollowed: Boolean,
            }],
            default: [],
            select: false,
        },

        // OTP fields hold a bcrypt hash, never the six digits themselves — a
        // leaked database read otherwise hands over working reset codes.
        verifyOtp: { type: String, default: "", select: false },
        verifyOtpExpiry: { type: Date, default: null, select: false },
        isAccountVerified: { type: Boolean, default: false },

        resetOtp: { type: String, default: "", select: false },
        resetOtpExpiry: { type: Date, default: null, select: false },

        otpAttempts: { type: Number, default: 0, select: false },

        // Bumped on password reset so refresh tokens issued before the reset
        // stop validating (enforced in authMiddleware).
        tokenVersion: { type: Number, default: 0 },

        // Admins reach /api/admin. Set only with scripts/set-role.js, never
        // through the API.
        role: { type: String, enum: ['user', 'admin'], default: 'user' },

        // Suspended until this time; a permanent ban uses a far-future date.
        // While suspended, sign-in is refused and every session is revoked.
        suspendedUntil: { type: Date, default: null },
        suspensionReason: { type: String, trim: true, maxlength: 500, default: "" },

        // What the person agreed to at sign-up, and when: the minimum age they
        // confirmed and the exact versions of the Terms and Privacy Policy.
        // Recorded on the server so consent can be shown, not just assumed.
        consent: {
            type: new mongoose.Schema({
                minAge: { type: Number, required: true },
                ageConfirmedAt: { type: Date, required: true },
                termsVersion: { type: String, required: true },
                termsAcceptedAt: { type: Date, required: true },
                privacyVersion: { type: String, required: true },
                privacyAcceptedAt: { type: Date, required: true },
            }, { _id: false }),
            default: undefined,
        },

        // Account deletion has a 30-day grace period. While these are set the
        // account is hidden from everyone else and can only cancel the
        // deletion, export its data or sign out; after `deletionScheduledFor`
        // everything is erased for good (see purgeDueAccounts).
        deletionRequestedAt: { type: Date, default: null },
        deletionScheduledFor: { type: Date, default: null, index: true },

        // One-time code for confirming deletion on accounts with no password
        // (Google sign-in). Hashed, like the other codes.
        deleteOtp: { type: String, default: "", select: false },
        deleteOtpExpiry: { type: Date, default: null, select: false },
    },
    { timestamps: true }
);

/**
 * Last line of defence against leaking secrets: even if a query forgets to
 * exclude these, serialising the document drops them.
 */
userSchema.set("toJSON", {
    transform(_doc, ret) {
        delete ret.password;
        delete ret.verifyOtp;
        delete ret.verifyOtpExpiry;
        delete ret.resetOtp;
        delete ret.resetOtpExpiry;
        delete ret.deleteOtp;
        delete ret.deleteOtpExpiry;
        delete ret.otpAttempts;
        delete ret.googleId;
        delete ret.picPublicId;
        delete ret.blocked;
        delete ret.blockedFollows;
        delete ret.__v;
        return ret;
    },
});

/** A permanent ban is stored as this date. */
export const PERMANENT_SUSPENSION = new Date("9999-12-31T00:00:00.000Z");

/** True while the account is suspended. */
export const isSuspended = (user) => Boolean(user?.suspendedUntil && user.suspendedUntil > new Date());

/** True while the account is in its deletion grace period. */
export const isPendingDeletion = (user) => Boolean(user?.deletionScheduledFor);

const User = mongoose.model('User', userSchema);

export default User;
