import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { demoKey, storeVerifiedWorkspace, workspaceKey } from '../app/dashboard/workspace-storage';

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
}

describe('workspace credentials', () => {
  beforeEach(() => {
    vi.stubGlobal('window', { localStorage: storage(), sessionStorage: storage() });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('keeps the active company key while opening a demo and reconnecting a company', () => {
    storeVerifiedWorkspace('company-A', false);
    storeVerifiedWorkspace('demo-B', true);
    expect(window.localStorage.getItem(workspaceKey)).toBe('company-A');
    expect(window.sessionStorage.getItem(demoKey)).toBe('demo-B');
    storeVerifiedWorkspace('company-C', false);
    expect(window.localStorage.getItem(workspaceKey)).toBe('company-C');
    expect(window.sessionStorage.getItem(demoKey)).toBe('demo-B');
  });

  it('moves a server-confirmed older demo from persistent storage into the current tab', () => {
    window.localStorage.setItem(workspaceKey, 'older-demo');
    storeVerifiedWorkspace('older-demo', true);
    expect(window.localStorage.getItem(workspaceKey)).toBeNull();
    expect(window.sessionStorage.getItem(demoKey)).toBe('older-demo');
  });
});
