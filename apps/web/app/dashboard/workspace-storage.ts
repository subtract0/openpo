// The persistent slot can contain a demo credential saved by an older release.
export const workspaceKey = 'openpo_admin_token';
export const demoKey = 'openpo_demo_admin';

export function storeVerifiedWorkspace(token: string, isDemo: boolean) {
  if (isDemo) {
    window.sessionStorage.setItem(demoKey, token);
    if (window.localStorage.getItem(workspaceKey) === token) {
      window.localStorage.removeItem(workspaceKey);
    }
  } else {
    window.localStorage.setItem(workspaceKey, token);
  }
}
