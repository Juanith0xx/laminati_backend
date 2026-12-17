import { Router } from "express";
import { getAuthTokenFromRequest } from "../utils/authCookie.js";
import rateLimit from "express-rate-limit";

import {
  rateLimitKeyGenerator,
} from "../utils/rateLimit.utils.js";

import {
  register,
  registerCompany,
  login,
  loginMobile,
  logout,
  me,
  updateMe,
  updateAvatar,
  deleteAvatar,
  changePassword,
  realtimeToken,
  session,
  extendSession,
} from "../controllers/auth.controller.js";

import {
  authenticate,
} from "../middlewares/auth.middleware.js";

import {
  avatarUploadMiddleware,
} from "../middlewares/upload.middleware.js";

import {
  recordAuthEventSafely,
} from "../services/authAudit.service.js";

const router = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  keyGenerator: rateLimitKeyGenerator,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message:
      "Demasiados intentos de inicio de sesión. Inténtalo nuevamente más tarde.",
  },
  handler: async (req, res, _next, options) => {
    await recordAuthEventSafely({
      email: req.body?.email || null,
      eventType: "LOGIN_FAILED",
      success: false,
      req,
      failureReason: "RATE_LIMITED",
    });

    return res
      .status(options.statusCode || 429)
      .json(options.message);
  },
});

const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  keyGenerator: rateLimitKeyGenerator,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message:
      "Se alcanzó el límite temporal de registros. Inténtalo nuevamente más tarde.",
  },
});

router.post(
  "/register",
  registerLimiter,
  register
);

router.post(
  "/register-company",
  registerLimiter,
  registerCompany
);

router.post(
  "/login",
  loginLimiter,
  login
);

// Se comparte el mismo limitador; no se duplica el cupo de intentos.
router.post(
  "/mobile/login",
  loginLimiter,
  loginMobile
);

router.post(
  "/logout",
  logout
);

router.get(
  "/me",
  authenticate,
  me
);

router.get(
  "/viewer",
  (req, res, next) => {
    res.set("Cache-Control", "no-store");

    if (!getAuthTokenFromRequest(req)) {
      return res.json({ success: true, user: null });
    }

    return authenticate(req, res, next);
  },
  me
);

router.patch(
  "/me",
  authenticate,
  updateMe
);


router.patch(
  "/me/avatar",
  authenticate,
  avatarUploadMiddleware,
  updateAvatar
);

router.delete(
  "/me/avatar",
  authenticate,
  deleteAvatar
);

const passwordChangeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  keyGenerator: rateLimitKeyGenerator,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message:
      "Demasiados intentos de cambio de contraseña. Inténtalo nuevamente más tarde.",
  },
});

router.post(
  "/change-password",
  passwordChangeLimiter,
  authenticate,
  changePassword
);

router.post(
  "/realtime-token",
  authenticate,
  realtimeToken
);

router.get(
  "/session",
  authenticate,
  session
);

router.post(
  "/extend-session",
  authenticate,
  extendSession
);

export default router;