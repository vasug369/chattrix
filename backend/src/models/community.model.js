import mongoose from "mongoose";

/**
 * A community: a named group with its own posts and members.
 *
 * visibility  public  - anyone signed in can find it, read its posts and see
 *                       its members.
 *             private - anyone can find its name and description, but only
 *                       members see posts and members.
 * joinPolicy  open     - joining is immediate (public communities only).
 *             approval - joining sends a request that a moderator approves.
 *             Private communities always use approval.
 */
const communitySchema = new mongoose.Schema(
    {
        name: { type: String, required: true, trim: true, minlength: 3, maxlength: 50 },
        slug: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 60 },
        description: { type: String, trim: true, maxlength: 300, default: "" },
        visibility: { type: String, enum: ["public", "private"], default: "public" },
        joinPolicy: { type: String, enum: ["open", "approval"], default: "open" },
        createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        // Active members only; kept in step by the membership service.
        memberCount: { type: Number, default: 0, min: 0 },
    },
    { timestamps: true }
);

communitySchema.index({ name: "text", description: "text" });
communitySchema.index({ memberCount: -1, createdAt: -1 });

const Community = mongoose.model("Community", communitySchema);
export default Community;
