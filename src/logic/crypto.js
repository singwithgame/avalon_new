// src/logic/crypto.js
// Web Crypto API를 사용한 하이브리드 암호화 유틸리티 (RSA-OAEP + AES-GCM)

function arrayBufferToBase64(buffer) {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToArrayBuffer(base64) {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes.buffer;
}

// 1. RSA 키 쌍 생성
export async function generateKeyPair() {
  return await crypto.subtle.generateKey(
    {
      name: 'RSA-OAEP',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['encrypt', 'decrypt']
  );
}

// 2. 공개키를 Base64 문자열로 내보내기 (Firebase 저장용)
export async function exportPublicKey(publicKey) {
  const exported = await crypto.subtle.exportKey('spki', publicKey);
  return arrayBufferToBase64(exported);
}

// 3. Base64 문자열에서 공개키 객체로 가져오기
export async function importPublicKey(pemString) {
  const binaryDer = base64ToArrayBuffer(pemString);
  return await crypto.subtle.importKey(
    'spki',
    binaryDer,
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    true,
    ['encrypt']
  );
}

// 3-1. 개인키를 Base64 문자열로 내보내기
export async function exportPrivateKey(privateKey) {
  const exported = await crypto.subtle.exportKey('pkcs8', privateKey);
  return arrayBufferToBase64(exported);
}

// 3-2. Base64 문자열에서 개인키 객체로 가져오기
export async function importPrivateKey(pemString) {
  const binaryDer = base64ToArrayBuffer(pemString);
  return await crypto.subtle.importKey(
    'pkcs8',
    binaryDer,
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    true,
    ['decrypt']
  );
}

// 4. 하이브리드 암호화 (AES-GCM으로 데이터 암호화 후, AES 키를 RSA로 암호화)
export async function encryptData(publicKeyPem, dataObj) {
  try {
    const publicKey = await importPublicKey(publicKeyPem);

    const aesKey = await crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      true,
      ['encrypt', 'decrypt']
    );

    const dataStr = JSON.stringify(dataObj);
    const encodedData = new TextEncoder().encode(dataStr);

    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encryptedData = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      aesKey,
      encodedData
    );

    const rawAesKey = await crypto.subtle.exportKey('raw', aesKey);
    const encryptedAesKey = await crypto.subtle.encrypt(
      { name: 'RSA-OAEP' },
      publicKey,
      rawAesKey
    );

    return {
      encryptedAesKey: arrayBufferToBase64(encryptedAesKey),
      encryptedData: arrayBufferToBase64(encryptedData),
      iv: arrayBufferToBase64(iv)
    };
  } catch (error) {
    console.error("Encryption failed:", error);
    return null;
  }
}

// 5. 하이브리드 복호화
export async function decryptData(privateKey, encryptedPayload) {
  if (!encryptedPayload || !encryptedPayload.encryptedAesKey) return null;

  try {
    const encryptedAesKeyBuffer = base64ToArrayBuffer(encryptedPayload.encryptedAesKey);
    const encryptedDataBuffer = base64ToArrayBuffer(encryptedPayload.encryptedData);
    const ivBuffer = base64ToArrayBuffer(encryptedPayload.iv);

    const rawAesKey = await crypto.subtle.decrypt(
      { name: 'RSA-OAEP' },
      privateKey,
      encryptedAesKeyBuffer
    );

    const aesKey = await crypto.subtle.importKey(
      'raw',
      rawAesKey,
      { name: 'AES-GCM' },
      true,
      ['decrypt']
    );

    const decryptedDataBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: ivBuffer },
      aesKey,
      encryptedDataBuffer
    );

    const decodedStr = new TextDecoder().decode(decryptedDataBuffer);
    return JSON.parse(decodedStr);
  } catch (error) {
    console.error("Decryption failed:", error);
    return null;
  }
}
