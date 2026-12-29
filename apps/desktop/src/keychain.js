// Passwords and tokens, sealed by this computer's keychain, so nothing else
// that reads the disk can use them.

import { safeStorage } from 'electron'

// (On Linux without a keychain, Electron would only disguise them.)
export const keychainUsable = () => safeStorage.isEncryptionAvailable() && !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend?.() === 'basic_text')
export const seal = (words) => safeStorage.encryptString(words).toString('base64')
export const unseal = (sealed) => { try { return safeStorage.decryptString(Buffer.from(sealed, 'base64')) } catch { return null } }
