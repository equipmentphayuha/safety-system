// firebase-config.js
// ระบบตรวจสอบความปลอดภัย - โรงพยาบาลพยุหะคีรี (Phayuha Hospital Safety)

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { 
  initializeFirestore, collection, addDoc, getDocs, doc, setDoc, getDoc, updateDoc, deleteDoc,
  query, orderBy, onSnapshot, serverTimestamp, deleteField
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { 
  getStorage, ref, uploadBytes, getDownloadURL 
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-storage.js";
import { 
  getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, 
  onAuthStateChanged, signOut, sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";

// *** Firebase Config - safety-system-76b42 ***
const firebaseConfig = {
  apiKey: "AIzaSyD8jN6pkCyEkiUDyMCc73Nz_jj-kkJG2IY",
  authDomain: "safety-system-76b42.firebaseapp.com",
  projectId: "safety-system-76b42",
  storageBucket: "safety-system-76b42.firebasestorage.app",
  messagingSenderId: "816638612669",
  appId: "1:816638612669:web:e12ee92bce7cb27e1b93d4",
  measurementId: "G-RSYLFMDTEP"
};

// ฟังก์ชันตรวจสอบว่ามีการตั้งค่า Firebase จริงหรือยัง
export function isFirebaseReady() {
  return firebaseConfig.apiKey && 
         !firebaseConfig.apiKey.includes("YOUR_API_KEY") &&
         firebaseConfig.projectId &&
         firebaseConfig.projectId.length > 0;
}

let app = null;
let db = null;
let storage = null;
let auth = null;

try {
  if (isFirebaseReady()) {
    app = initializeApp(firebaseConfig);
    db = initializeFirestore(app, { experimentalForceLongPolling: true });
    storage = getStorage(app);
    auth = getAuth(app);
    console.log("🔥 Connected to Firebase Services successfully");
  } else {
    console.warn("ℹ️ Running in Local / Demo mode. To connect to Cloud, update firebaseConfig in firebase-config.js");
  }
} catch (e) {
  console.warn("⚠️ Firebase init warning:", e.message);
}

/**
 * สร้างบัญชี Firebase Auth ให้ผู้อื่น โดยไม่ทำให้ Admin ที่ล็อกอินอยู่หลุดจากระบบ
 * (createUserWithEmailAndPassword บน instance หลักจะสลับผู้ใช้ปัจจุบันเป็นบัญชีใหม่ทันที
 *  จึงต้องใช้ Firebase App ตัวที่สองแยกต่างหาก)
 */
async function createAuthAccountIsolated(email, password) {
  if (!isFirebaseReady()) throw new Error("ยังไม่ได้เชื่อมต่อ Firebase");
  const secondaryApp = initializeApp(firebaseConfig, "pyh-secondary-" + Date.now());
  const secondaryAuth = getAuth(secondaryApp);
  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
    return cred.user.uid;
  } finally {
    try { await signOut(secondaryAuth); } catch (e) { }
  }
}

export { 
  app,
  deleteField,
  sendPasswordResetEmail,
  createAuthAccountIsolated,
  db, 
  storage, 
  auth,
  collection, 
  addDoc, 
  getDocs, 
  doc, 
  setDoc,
  getDoc,
  updateDoc, 
  deleteDoc,
  query, 
  orderBy, 
  onSnapshot, 
  serverTimestamp,
  ref, 
  uploadBytes, 
  getDownloadURL,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signOut
};
