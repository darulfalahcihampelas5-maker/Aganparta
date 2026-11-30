import { signInWithPopup, GoogleAuthProvider, onAuthStateChanged, User } from 'firebase/auth';
import { auth } from './firebase';

export const GOOGLE_DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const GOOGLE_FORMS_BODY_SCOPE = 'https://www.googleapis.com/auth/forms.body';
export const GOOGLE_FORMS_RESPONSES_SCOPE = 'https://www.googleapis.com/auth/forms.responses.readonly';

const provider = new GoogleAuthProvider();
// Request Workspace scopes
provider.addScope(GOOGLE_DRIVE_FILE_SCOPE);
provider.addScope(GOOGLE_FORMS_BODY_SCOPE);
provider.addScope(GOOGLE_FORMS_RESPONSES_SCOPE);
provider.setCustomParameters({
  prompt: 'consent',
  access_type: 'offline'
});

// Flag to indicate if we are in the middle of a sign-in flow.
let isSigningIn = false;
// Store access token in memory as well so it persists smoothly during runtime.
let inMemoryAccessToken: string | null = null;
let inMemoryGrantedScopes: string[] = [];

function cacheToken(token: string, scopes?: string[]) {
  inMemoryAccessToken = token;
  if (scopes && scopes.length > 0) {
    inMemoryGrantedScopes = scopes;
  }
  try {
    sessionStorage.setItem('driveAccessToken', token);
    if (scopes && scopes.length > 0) {
      sessionStorage.setItem('googleWorkspaceScopes', JSON.stringify(scopes));
    }
  } catch {
    // Ignore storage quota issues
  }
}

function readCachedToken(): string | null {
  if (inMemoryAccessToken) return inMemoryAccessToken;
  try {
    const stored = sessionStorage.getItem('driveAccessToken');
    if (stored) {
      inMemoryAccessToken = stored;
      return stored;
    }
  } catch {
    // Ignore
  }
  return null;
}

// Initialize auth state listener. Call this on app load.
export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (user) {
      const cachedAccessToken = readCachedToken();
      if (cachedAccessToken) {
        if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
      } else if (!isSigningIn) {
        if (onAuthFailure) onAuthFailure();
      }
    } else {
      inMemoryAccessToken = null;
      inMemoryGrantedScopes = [];
      try {
        sessionStorage.removeItem('driveAccessToken');
        sessionStorage.removeItem('googleWorkspaceScopes');
      } catch {
        // Ignore
      }
      if (onAuthFailure) onAuthFailure();
    }
  });
};

// Must be called from a button click or user interaction
export const googleSignIn = async (): Promise<{ user: User; accessToken: string } | null> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Failed to get access token from Firebase Auth');
    }

    cacheToken(credential.accessToken, [
      GOOGLE_DRIVE_FILE_SCOPE,
      GOOGLE_FORMS_BODY_SCOPE,
      GOOGLE_FORMS_RESPONSES_SCOPE,
    ]);
    return { user: result.user, accessToken: credential.accessToken };
  } catch (error: any) {
    console.warn('Sign in error:', error);
    throw error;
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = async (): Promise<string | null> => {
  return readCachedToken();
};

export const verifyTokenHasScopes = async (token: string, requiredScopes: string[]): Promise<boolean> => {
  if (!token) return false;
  try {
    const res = await fetch(`https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(token)}`);
    if (!res.ok) return false;
    const info = await res.json();
    const scopes = String(info?.scope || '').split(/\s+/).filter(Boolean);
    inMemoryGrantedScopes = scopes;
    return requiredScopes.every((s) => scopes.includes(s));
  } catch {
    return false;
  }
};

export const verifyTokenHasScope = async (token: string, requiredScope: string): Promise<boolean> => {
  return verifyTokenHasScopes(token, [requiredScope]);
};

export const ensureGoogleWorkspaceToken = async (
  requiredScopes: string | string[] = GOOGLE_FORMS_BODY_SCOPE
): Promise<{ user?: User; accessToken: string }> => {
  const scopesList = Array.isArray(requiredScopes) ? requiredScopes : [requiredScopes];
  const existingToken = readCachedToken();
  if (existingToken) {
    const valid = await verifyTokenHasScopes(existingToken, scopesList);
    if (valid) {
      return { accessToken: existingToken };
    }
  }
  const signedIn = await googleSignIn();
  if (!signedIn?.accessToken) {
    throw new Error('Gagal mendapatkan otorisasi akun Google.');
  }
  return signedIn;
};

export const logout = async () => {
  await auth.signOut();
  inMemoryAccessToken = null;
  inMemoryGrantedScopes = [];
  sessionStorage.clear();
  localStorage.clear();
  window.location.href = '/';
};
