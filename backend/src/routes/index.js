import { Router } from 'express';
import adminRoutes from './admin.routes.js';
import authRoutes from './auth.routes.js';
import categoriesRoutes from './categories.routes.js';
import challengesRoutes from './challenges.routes.js';
import commentsRoutes from './comments.routes.js';
import communityGroupsRoutes from './communityGroups.routes.js';
import conversationsRoutes from './conversations.routes.js';
import groupsRoutes from './groups.routes.js';
import healthRoutes from './health.routes.js';
import messagesRoutes from './messages.routes.js';
import notificationsRoutes from './notifications.routes.js';
import postsRoutes from './posts.routes.js';
import readingListsRoutes from './readingLists.routes.js';
import reportsRoutes from './reports.routes.js';
import reviewsRoutes from './reviews.routes.js';
import searchRoutes from './search.routes.js';
import storageRoutes from './storage.routes.js';
import usersRoutes from './users.routes.js';

const router = Router();

router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.use('/users', usersRoutes);
router.use('/posts', postsRoutes);
router.use('/comments', commentsRoutes);
router.use('/reviews', reviewsRoutes);
router.use('/reading-lists', readingListsRoutes);
router.use('/categories', categoriesRoutes);
router.use('/challenges', challengesRoutes);
router.use('/search', searchRoutes);
router.use('/conversations', conversationsRoutes);
router.use('/messages', messagesRoutes);
router.use('/groups', groupsRoutes);
router.use('/community-groups', communityGroupsRoutes);
router.use('/notifications', notificationsRoutes);
router.use('/storage', storageRoutes);
router.use('/reports', reportsRoutes);
router.use('/admin', adminRoutes);


export default router;
