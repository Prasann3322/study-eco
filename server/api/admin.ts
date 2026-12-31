import express from "express";
import { initializeApp, getApps, getApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

const router = express.Router();

// Initialize admin app if it hasn't been initialized yet
const adminApp = getApps().length === 0 
  ? initializeApp({ projectId: "gen-lang-client-0502159130" }) 
  : getApp();

router.post("/delete-user", async (req, res) => {
  const requester = res.locals.firebaseUser;

const superAdminEmail = process.env.SUPER_ADMIN_EMAIL
  ?.trim()
  .toLowerCase();

if (
  !superAdminEmail ||
  requester?.email_verified !== true ||
  requester.email?.toLowerCase() !== superAdminEmail
) {
  return res.status(403).json({
    error: "You do not have permission to delete accounts."
  });
}
  const { uid } = req.body;
  if (!uid) {
    return res.status(400).json({ error: "Missing uid parameter." });
  }

  try {
    const authAdmin = getAuth(adminApp);
    await authAdmin.deleteUser(uid);
    console.log(`[ADMIN-API] Successfully deleted Auth user account with UID: ${uid}`);
    return res.json({ success: true, message: `Successfully deleted user account ${uid}` });
  } catch (error: any) {
    const errorMessage = error.message || String(error);
    const isApiDisabled = errorMessage.includes("identitytoolkit.googleapis.com") || 
                          errorMessage.includes("Identity Toolkit API") ||
                          error.code === 'auth/internal-error';

    if (isApiDisabled) {
      console.log(`[ADMIN-API] Notice: Identity Toolkit API is disabled or unconfigured in GCP project. Gracefully handling via client-side Auth account recycling.`);
    } else {
      console.warn(`[ADMIN-API] Error deleting Auth user ${uid}:`, errorMessage);
    }

    if (error.code === 'auth/user-not-found') {
      return res.json({ success: true, message: "User did not exist in Firebase Auth." });
    }
    // Return status 200 with false and a warning message to prevent API call crashes in the workspace
    return res.json({ 
      success: false, 
      warning: "Identity Toolkit API is disabled or inaccessible in this container environment. The auth account will be cleaned up and recycled client-side upon registration.",
      error: isApiDisabled ? "Identity Toolkit API is disabled." : errorMessage
    });
  }
});

export default router;
