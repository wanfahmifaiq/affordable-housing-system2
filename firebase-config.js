// Firebase configuration for Affordable Housing System (AHS)
// 1. Go to https://console.firebase.google.com/ and create a project (e.g., ahs-upm).
// 2. Add a Web App and copy your firebaseConfig values below.
// 3. Enable Authentication -> Email/Password.
// 4. Create Cloud Firestore Database and publish firestore.rules.
// 5. Enable Storage and publish storage.rules.
// Never commit service-account private keys here.

export const firebaseConfig = {
  apiKey: "PASTE_YOUR_API_KEY",
  authDomain: "PASTE_YOUR_PROJECT_ID.firebaseapp.com",
  projectId: "PASTE_YOUR_PROJECT_ID",
  storageBucket: "PASTE_YOUR_PROJECT_ID.firebasestorage.app",
  messagingSenderId: "PASTE_YOUR_MESSAGING_SENDER_ID",
  appId: "PASTE_YOUR_APP_ID"
};

export const firebaseReady =
  Boolean(firebaseConfig.apiKey && firebaseConfig.projectId) &&
  firebaseConfig.apiKey !== "PASTE_YOUR_API_KEY" &&
  firebaseConfig.projectId !== "PASTE_YOUR_PROJECT_ID";
