import { auth, signInWithEmailAndPassword } from '../firebase.js';
import { useEmulators, commerceConfig } from '../commerce-config.js';
const form = document.querySelector('#loginForm'), notice = document.querySelector('#loginNotice');
document.querySelector('#ownerShopLink').href = commerceConfig.publicSiteBaseUrl || '../community-shop/';
document.querySelector('#showPassword').addEventListener('click', event => {
  const input = form.elements.namedItem('password'), show = input.type === 'password';
  input.type = show ? 'text' : 'password'; event.currentTarget.textContent = show ? '隱藏' : '顯示'; event.currentTarget.setAttribute('aria-pressed', String(show));
});
form.addEventListener('submit', async event => {
  event.preventDefault(); const button = form.querySelector('[type="submit"]'); button.disabled = true; button.textContent = '登入中…'; notice.textContent = '';
  try {
    await signInWithEmailAndPassword(auth, form.elements.namedItem('email').value.trim(), form.elements.namedItem('password').value);
    location.href = `admin-workspace.html${useEmulators ? '?emulator=1' : ''}`;
  } catch (error) {
    notice.textContent = ['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/invalid-email'].includes(error.code) ? '帳號或密碼不正確，請再確認一次。' : error.code === 'auth/too-many-requests' ? '嘗試次數較多，請稍候再登入。' : '暫時無法登入，請確認網路後再試一次。';
    button.disabled = false; button.textContent = '登入店家後台'; notice.focus();
  }
});
