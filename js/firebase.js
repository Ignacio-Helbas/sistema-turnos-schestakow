// ==========================================
// CONFIGURACIÓN DE FIREBASE (MODO REAL)
// Módulo canónico único para toda la aplicación
// ==========================================
import { initializeApp, deleteApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
    getAuth,
    connectAuthEmulator,
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    signOut,
    onAuthStateChanged,
    sendPasswordResetEmail,
    signInAnonymously
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
    getFirestore,
    connectFirestoreEmulator,
    collection,
    query,
    where,
    getDocs,
    doc,
    setDoc,
    addDoc,
    updateDoc,
    deleteDoc,
    getDoc,
    orderBy,
    limit,
    startAfter,
    serverTimestamp,
    writeBatch,
    onSnapshot,
    arrayUnion
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
    getFunctions,
    httpsCallable
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-functions.js";
import {
    initializeAppCheck,
    ReCaptchaV3Provider
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app-check.js";

const firebaseConfig = {
    apiKey: "AIzaSyAghXQKrYy6EJGD5IqEdO4c_E-ntozUmz8",
    authDomain: "sistema-turnos-utn.firebaseapp.com",
    projectId: "sistema-turnos-utn",
    storageBucket: "sistema-turnos-utn.firebasestorage.app",
    messagingSenderId: "588893912264",
    appId: "1:588893912264:web:c5d56455f06cf178d979fd"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const functionsInstancia = getFunctions(app);

// ==========================================
// MODO EMULADOR LOCAL (OPT-IN SOLO EN LOCALHOST)
// Activar únicamente con ?emulator=1 en localhost / 127.0.0.1
// ==========================================
const esEntornoLocalhost = typeof window !== "undefined"
    && (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");
const solicitaEmulador = esEntornoLocalhost
    && new URLSearchParams(window.location.search).get("emulator") === "1";

export const MODO_EMULADOR_LOCAL = Boolean(solicitaEmulador);

if (MODO_EMULADOR_LOCAL) {
    connectFirestoreEmulator(db, "127.0.0.1", 8080);
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: false });
    console.info(
        "[Firebase] Modo EMULADOR LOCAL activo (Firestore 127.0.0.1:8080, Auth 127.0.0.1:9099). Ningún dato toca producción."
    );
}

// ==========================================
// FIREBASE APP CHECK (reCAPTCHA v3 Anti-Bot)
// ==========================================
export let appCheck = null;

if (typeof window !== "undefined" && !MODO_EMULADOR_LOCAL) {
    try {
        const siteKey = window.RECAPTCHA_SITE_KEY || "";
        const isLocalhost = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
        
        if (isLocalhost) {
            self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
        }

        if (siteKey) {
            appCheck = initializeAppCheck(app, {
                provider: new ReCaptchaV3Provider(siteKey),
                isTokenAutoRefreshEnabled: true
            });
        }
    } catch (e) {
        console.warn("Aviso App Check:", e.message || e);
    }
}

/**
 * Crea una cuenta en Firebase Authentication utilizando una instancia secundaria
 * de la app, permitiendo al Administrador registrar personal sin perder su propia sesión.
 */
export async function crearCuentaAuthSecundaria(email, password) {
    const secondaryAppName = `secondaryApp_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const secondaryApp = initializeApp(firebaseConfig, secondaryAppName);
    const secondaryAuth = getAuth(secondaryApp);
    if (MODO_EMULADOR_LOCAL) {
        connectAuthEmulator(secondaryAuth, "http://127.0.0.1:9099", { disableWarnings: true });
    }
    try {
        const cred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
        const uid = cred.user.uid;
        await signOut(secondaryAuth);
        return uid;
    } finally {
        try {
            await deleteApp(secondaryApp);
        } catch (_) {}
    }
}

// Exportar helpers de Firestore y Auth para evitar reimportaciones dispersas
export {
    collection,
    query,
    where,
    getDocs,
    doc,
    setDoc,
    addDoc,
    updateDoc,
    deleteDoc,
    getDoc,
    orderBy,
    limit,
    startAfter,
    serverTimestamp,
    writeBatch,
    httpsCallable,
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    signOut,
    onAuthStateChanged,
    sendPasswordResetEmail,
    signInAnonymously,
    onSnapshot,
    arrayUnion
};

// ==========================================
// GESTIÓN DE SESIÓN
// ==========================================
export async function iniciarSesionFirebase(correo, password) {
    const correoFinal = (correo || "").trim();
    const credencial = await signInWithEmailAndPassword(auth, correoFinal, password);
    const user = credencial.user;

    const perfilSnap = await getDoc(doc(db, "usuarios", user.uid));
    if (!perfilSnap.exists()) {
        await signOut(auth);
        throw new Error("USUARIO_NO_REGISTRADO");
    }

    const perfil = perfilSnap.data() || {};
    if (perfil.activo === false) {
        await signOut(auth);
        throw new Error("USUARIO_INACTIVO");
    }

    const rol = perfil.rol;
    if (!rol) {
        await signOut(auth);
        throw new Error("USUARIO_SIN_ROL");
    }

    return {
        uid: user.uid,
        correo: user.email,
        nombre: perfil.nombre || user.displayName || user.email,
        rol: rol,
        permisosAdicionales: Array.isArray(perfil.permisosAdicionales) ? perfil.permisosAdicionales : []
    };
}

export async function cerrarSesionFirebase() {
    await signOut(auth);
}

export function observarSesion(callback) {
    return onAuthStateChanged(auth, async (user) => {
        if (!user || user.isAnonymous) {
            callback(null);
            return;
        }
        try {
            const tokenResult = await user.getIdTokenResult(false);
            let rol = tokenResult.claims.rol;

            const perfilSnap = await getDoc(doc(db, "usuarios", user.uid));
            let perfil = {};
            if (perfilSnap.exists()) {
                perfil = perfilSnap.data();
                if (perfil.activo === false) {
                    await signOut(auth);
                    callback(null);
                    return;
                }
                if (!rol) rol = perfil.rol;
            }

            callback({
                uid: user.uid,
                correo: user.email,
                nombre: perfil.nombre || user.displayName || user.email,
                rol: rol || "Recepción"
            });
        } catch (e) {
            console.error("Error al validar sesión:", e);
            callback(null);
        }
    });
}

export async function asegurarSesionAnonima() {
    if (!auth.currentUser) {
        try {
            await signInAnonymously(auth);
        } catch (e) {
            console.warn("Sesión anónima opcional no activada:", e);
        }
    }
}
