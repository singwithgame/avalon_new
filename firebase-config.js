// firebase-config.js

import { initializeApp } from "firebase/app";
import { getDatabase } from "firebase/database";
import { getAuth, signInAnonymously } from "firebase/auth";

// 내 프로젝트 고유 설정값 (포크 시 본인 프로젝트의 값으로 교체하세요)
const firebaseConfig = {
  apiKey: "AIzaSyBlKEJTStPNGlABAX-BVPgURoN-5qsTn_k",
  authDomain: "resistance-avalon-6542b.firebaseapp.com",
  projectId: "resistance-avalon-6542b",
  storageBucket: "resistance-avalon-6542b.firebasestorage.app",
  messagingSenderId: "398696164856",
  appId: "1:398696164856:web:2ac9bcad7603186b1e7a0d",
  measurementId: "G-6NEESF297E",
  databaseURL: "https://resistance-avalon-6542b-default-rtdb.asia-southeast1.firebasedatabase.app"
};

const app = initializeApp(firebaseConfig);

export const db = getDatabase(app);
export const auth = getAuth(app);

let authInitPromise = null;

/**
 * Firebase 익명 인증을 시도합니다.
 * 콘솔에서 익명 인증이 활성화되어 있으면 auth.uid를 반환하고,
 * 미활성화 상태여도 앱이 중단되지 않도록 null로 안전하게 폴백합니다.
 */
export async function ensureAnonymousAuth() {
  if (auth.currentUser) return auth.currentUser.uid;
  if (!authInitPromise) {
    authInitPromise = signInAnonymously(auth)
      .then((cred) => cred?.user?.uid || null)
      .catch((err) => {
        console.warn("Firebase 익명 인증 미활성화 또는 실패 (기존 모드로 계속 진행):", err?.code || err?.message);
        return null;
      });
  }
  return authInitPromise;
}
