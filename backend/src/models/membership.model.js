import mongoose from "mongoose";

/**
 * One person's place in one community.
 *
 * role    owner     - one per community; edits settings, appoints moderators,
 *                     deletes the community.
 *         moderator - approves requests, removes members and posts.
 *         member    - reads and posts.
 * status  active  - a member.
 *         pending - a join request waiting for a moderator.
 */
export const ROLES = ["owner", "moderator", "member"];

const membershipSchema = new mongoose.Schema(
    {
        community: { type: mongoose.Schema.Types.ObjectId, ref: "Community", required: true },
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
        role: { type: String, enum: ROLES, default: "member" },
        status: { type: String, enum: ["active", "pending"], default: "active" },
    },
    { timestamps: true }
);

membershipSchema.index({ community: 1, user: 1 }, { unique: true });
membershipSchema.index({ community: 1, status: 1, createdAt: 1 });

const Membership = mongoose.model("Membership", membershipSchema);
export default Membership;
