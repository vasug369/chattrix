import mongoose from "mongoose";

const messageSchema = new mongoose.Schema({
    senderId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        index: true,
    },
    receiverId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        index: true,
    },
    message: {
        type: String,
        required: true,
        trim: true,
        maxlength: 2000,
    },
    /**
     * "Reply privately" from a post: which of the recipient's posts this
     * message is about. The title is a snapshot so the context still reads
     * if the post is later edited or deleted.
     */
    replyTo: {
        type: new mongoose.Schema({
            post: { type: mongoose.Schema.Types.ObjectId, ref: "Post", required: true },
            title: { type: String, required: true, maxlength: 200 },
        }, { _id: false }),
        default: undefined,
    },
    /** Set when the recipient opens the conversation — drives read receipts. */
    readAt: {
        type: Date,
        default: null,
    },
}, { timestamps: true });

messageSchema.index({ receiverId: 1, readAt: 1 });

const Message = mongoose.model("Message", messageSchema);
export default Message;
