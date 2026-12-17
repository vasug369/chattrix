import express from "express";
import {
    blockUser,
    cancelMyDeletion,
    deleteMe,
    sendDeleteCode,
    followUser,
    getAllUsers,
    getMe,
    getUser,
    isFollowing,
    listBlocked,
    removeMyAvatar,
    searchUsers,
    unblockUser,
    unfollowUser,
    updateMe,
    updateMyAvatar,
} from '../controllers/userController.js';
import { avatarUpload } from '../config/cloudinaryConfig.js';
import { writeLimiter } from '../middlewares/rateLimiters.js';
import { validate } from '../middlewares/validate.js';
import {
    deleteAccountSchema,
    followParamSchema,
    listUsersSchema,
    searchUsersSchema,
    unfollowParamSchema,
    updateProfileSchema,
    userIdParamSchema,
} from '../validation/user.schema.js';

const userRouter = express.Router();

// Literal segments first so they aren't swallowed by '/:id'.
userRouter.get('/getAllUsers', validate(listUsersSchema), getAllUsers);
userRouter.get('/search', validate(searchUsersSchema), searchUsers);
userRouter.get('/me', getMe);
userRouter.patch('/me', writeLimiter, validate(updateProfileSchema), updateMe);
// Avatar upload is multipart, so it gets its own endpoint rather than being
// folded into PATCH /me — mixing a file stream into a JSON body would mean
// parsing every profile edit as multipart.
userRouter.post('/me/avatar', writeLimiter, avatarUpload.single('pic'), updateMyAvatar);
userRouter.delete('/me/avatar', writeLimiter, removeMyAvatar);
// Deletion: DELETE /me re-authenticates and schedules it (30-day grace).
userRouter.delete('/me', writeLimiter, validate(deleteAccountSchema), deleteMe);
userRouter.post('/me/deletion/code', writeLimiter, sendDeleteCode);
userRouter.post('/me/deletion/cancel', writeLimiter, cancelMyDeletion);
userRouter.get('/me/blocked', listBlocked);

userRouter.get('/is-following/:id', validate(userIdParamSchema), isFollowing);
userRouter.get('/:id', validate(userIdParamSchema), getUser);

userRouter.put('/:followUserId/follow', writeLimiter, validate(followParamSchema), followUser);
userRouter.put('/:unfollowUserId/unfollow', writeLimiter, validate(unfollowParamSchema), unfollowUser);
userRouter.put('/:id/block', writeLimiter, validate(userIdParamSchema), blockUser);
userRouter.put('/:id/unblock', writeLimiter, validate(userIdParamSchema), unblockUser);

export default userRouter;
