export async function setupAccount({ notice, closeUserMenu, onSession }) {
  const name = document.querySelector('.user-name');
  const guestActions = document.getElementById('account-guest');
  const member = document.getElementById('account-member');
  const signOut = document.getElementById('account-sign-out');
  let connecting;
  let ready = false;
  let userId;

  function render(session, client) {
    const user = session?.user;
    const previous = userId;
    userId = user?.id;
    const alias = user?.user_metadata?.display_name ?? user?.user_metadata?.name;
    name.textContent = typeof alias === 'string' && alias.trim() ? alias.trim() : user?.email || 'Nask';
    guestActions.hidden = Boolean(user);
    member.hidden = !user;
    if (userId !== previous) onSession(userId, client);
  }

  let initializing = false;
  let initialized = false;
  async function initialize() {
    if (initializing || initialized) return;
    initializing = true;
    try {
    const { hasStoredSession, sessionStorageKey } = await import('/hesap/session.js?v=1');
    async function connectAccount() {
      if (ready || connecting || !hasStoredSession()) return connecting;
      connecting = (async () => {
        const { connect, currentSession } = await import('/hesap/cloud.js?v=3');
        const client = await connect();
        if (!client) return;
        const subscription = client.auth.onAuthStateChange((event, session) => {
          if (event !== 'INITIAL_SESSION' || !ready) render(session, client);
        }).data.subscription;
        try { render(await currentSession(), client); }
        catch (error) { subscription.unsubscribe(); throw error; }
        ready = true;
        signOut.addEventListener('click', async () => {
          if (!userId) return;
          signOut.disabled = true;
          try {
            const { error } = await client.auth.signOut({ scope: 'local' });
            if (error) throw error;
            render(null);
            closeUserMenu();
            notice('Dijital Çakı hesabından çıkış yapıldı.');
          } catch { notice('Çıkış yapılamadı. Tekrar dene.'); }
          finally { signOut.disabled = false; }
        });
      })().catch(() => {
        render(null);
        notice('Dijital Çakı oturumu kontrol edilemedi.');
      }).finally(() => { connecting = undefined; });
      return connecting;
    }

    window.addEventListener('pageshow', connectAccount);
    window.addEventListener('online', connectAccount);
    window.addEventListener('storage', event => {
      if (event.key === sessionStorageKey) connectAccount();
    });
    initialized = true;
    await connectAccount();
    } catch {
      // The reading shelf is usable while the shared account page is unavailable.
      render(null);
    } finally { initializing = false; }
  }
  window.addEventListener('online', initialize);
  await initialize();
}
